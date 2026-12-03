-- 2026-12-03：把 app_users.extra 的手工/GM 变更登记为「待下发到游戏云存档」的一次性指令
--
-- 背景：运营管理平台档案编辑与 GM 工单只写平台 PG 的 app_users.extra，
--       而玩家真实存档在微信云开发 profiles，两者之间没有回写通道。
--       实测 2026-12-03：平台 gold=15380，游戏实际上报 gold=1547，长期分叉；
--       GM 工单在错误基线 15380 上加减，玩家游戏内数值完全不变。
--
-- 方案：复用 app_user_extra_overrides 作为一次性下发指令队列：
--       - source='manual'：平台档案维护手工编辑（capture 触发器自动登记）
--       - source='gm'    ：GM 工单写回（gm_sync_app_user_extra 显式登记）
--       - consumed_at IS NULL = 待下发；游戏云成功写入 profiles 后由 RPC 删除该行。
--
-- 语义变更（重要）：此前该表是「持续阻止客户端 profile_report 覆盖」的锁；
--       现在改为「一次性下发 + 下发后解锁」。下发完成后字段恢复正常自动同步，
--       玩家后续局内资源变化照常上报平台，不会 permanently 冻结在运营设定值。
--
-- 存量兼容：迁移前已有的行 source 默认 'manual'、consumed_at 默认 NULL，
--       会自动成为待下发指令（当前 gold=15380 因此会下发到游戏云）。

ALTER TABLE public.app_user_extra_overrides
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_app_user_extra_overrides_pending
  ON public.app_user_extra_overrides (tenant_id, player_id)
  WHERE consumed_at IS NULL;

COMMENT ON COLUMN public.app_user_extra_overrides.source IS
  '变更来源：manual=平台档案维护手工编辑，gm=GM 工单写回';
COMMENT ON COLUMN public.app_user_extra_overrides.consumed_at IS
  '预留下发时间戳；为 NULL 表示等待游戏云拉取并写回微信云 profiles';

-- 手工编辑捕获：登记为待下发指令；同一字段被再次编辑时重置为待下发。
CREATE OR REPLACE FUNCTION public.capture_app_user_extra_manual_override()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  k text;
BEGIN
  IF TG_OP <> 'UPDATE' OR NEW.tenant_id <> 5 THEN RETURN NEW; END IF;
  -- 内部 profile_report 同步会设置该事务级标记，不应算作手工编辑。
  IF COALESCE(current_setting('kotc.profile_sync', true), '') = '1' THEN RETURN NEW; END IF;
  IF NEW.extra IS DISTINCT FROM OLD.extra THEN
    FOR k IN SELECT unnest(ARRAY['gold','diamond','stardust','trophies','total_games']) LOOP
      IF (OLD.extra -> k) IS DISTINCT FROM (NEW.extra -> k) THEN
        INSERT INTO public.app_user_extra_overrides
          (tenant_id, player_id, field_key, manual_value, source, consumed_at, created_at, updated_at)
        VALUES
          (NEW.tenant_id, NEW.player_id, k, COALESCE(NEW.extra -> k, 'null'::jsonb), 'manual', NULL, now(), now())
        ON CONFLICT (tenant_id, player_id, field_key) DO UPDATE
          SET manual_value = EXCLUDED.manual_value,
              source = 'manual',
              consumed_at = NULL,
              updated_at = now();
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

-- GM 写回：除豁免手工锁捕获外，显式登记为 source='gm' 的待下发指令。
CREATE OR REPLACE FUNCTION public.gm_sync_app_user_extra(
  p_tenant_id bigint,
  p_player_id text,
  p_extra jsonb
) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  patch jsonb := '{}'::jsonb;
  k text;
  changed boolean;
BEGIN
  IF p_tenant_id IS DISTINCT FROM 5 OR p_player_id IS NULL OR p_extra IS NULL THEN
    RETURN false;
  END IF;

  FOR k IN SELECT unnest(ARRAY[
    'gold','diamond','stardust','trophies','total_games'
  ]) LOOP
    IF p_extra ? k THEN
      patch := patch || jsonb_build_object(k, p_extra -> k);
    END IF;
  END LOOP;
  IF patch = '{}'::jsonb THEN RETURN false; END IF;

  -- 只在本 RPC 的事务内豁免手工锁捕获；登记指令由本函数显式完成。
  PERFORM set_config('kotc.profile_sync', '1', true);

  UPDATE public.app_users AS u
     SET extra = COALESCE(u.extra, '{}'::jsonb) || patch,
         updated_at = now()
   WHERE u.tenant_id = p_tenant_id
     AND u.player_id = p_player_id
     AND COALESCE(u.extra, '{}'::jsonb) IS DISTINCT FROM (COALESCE(u.extra, '{}'::jsonb) || patch);

  changed := FOUND;

  IF changed THEN
    FOR k IN SELECT unnest(ARRAY[
      'gold','diamond','stardust','trophies','total_games'
    ]) LOOP
      IF patch ? k THEN
        INSERT INTO public.app_user_extra_overrides
          (tenant_id, player_id, field_key, manual_value, source, consumed_at, created_at, updated_at)
        VALUES
          (p_tenant_id, p_player_id, k, patch -> k, 'gm', NULL, now(), now())
        ON CONFLICT (tenant_id, player_id, field_key) DO UPDATE
          SET manual_value = EXCLUDED.manual_value,
              source = 'gm',
              consumed_at = NULL,
              updated_at = now();
      END IF;
    END LOOP;
  END IF;

  RETURN changed;
END;
$$;

COMMENT ON FUNCTION public.gm_sync_app_user_extra(bigint, text, jsonb) IS
  'GM 工单同步资源到 app_users.extra：豁免手工锁捕获，并把变更字段登记为待下发到游戏云的指令';

-- 游戏云写回 profiles 成功后消费指令：删除锁行，字段恢复正常自动同步。
CREATE OR REPLACE FUNCTION public.consume_app_user_extra_override(
  p_tenant_id bigint,
  p_player_id text,
  p_field_keys text[]
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  IF p_tenant_id IS DISTINCT FROM 5 OR p_player_id IS NULL OR p_field_keys IS NULL THEN
    RETURN 0;
  END IF;
  DELETE FROM public.app_user_extra_overrides
   WHERE tenant_id = p_tenant_id
     AND player_id = p_player_id
     AND field_key = ANY(p_field_keys);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

COMMENT ON FUNCTION public.consume_app_user_extra_override(bigint, text, text[]) IS
  '游戏云已把平台运营/GM 变更写回微信云 profiles 后消费指令并解锁，恢复字段自动同步';

-- 2026-12-03：档案维护手工编辑字段加锁（仅 tenant 5）
-- 目的：运营在平台手工改过的字段，不被客户端 profile_report 自动同步覆盖；
--      未手工改过的字段仍继续自动同步。
CREATE TABLE IF NOT EXISTS public.app_user_extra_overrides (
  tenant_id   bigint      NOT NULL,
  player_id   text        NOT NULL,
  field_key   text        NOT NULL,
  manual_value jsonb      NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, player_id, field_key)
);

-- 捕获平台档案维护的手工编辑：除内部同步事务外，extra 字段变化即记录手工锁。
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
          (tenant_id, player_id, field_key, manual_value, created_at, updated_at)
        VALUES
          (NEW.tenant_id, NEW.player_id, k, COALESCE(NEW.extra -> k, 'null'::jsonb), now(), now())
        ON CONFLICT (tenant_id, player_id, field_key) DO UPDATE
          SET manual_value = EXCLUDED.manual_value,
              updated_at = now();
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.app_users'::regclass
      AND tgname = 'capture_app_user_extra_manual_override'
  ) THEN
    CREATE TRIGGER capture_app_user_extra_manual_override
    BEFORE UPDATE ON public.app_users
    FOR EACH ROW EXECUTE FUNCTION public.capture_app_user_extra_manual_override();
  END IF;
END $$;

-- 改造 profile_report 同步函数：标记内部同步事务，并跳过已手工锁定的字段。
CREATE OR REPLACE FUNCTION public.upsert_app_user_from_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  nick text;
  av text;
  patch jsonb := '{}'::jsonb;
  k text;
BEGIN
  IF TG_OP <> 'INSERT' OR NEW.tenant_id <> 5 OR NEW.extra IS NULL THEN RETURN NEW; END IF;
  PERFORM set_config('kotc.profile_sync', '1', true);

  -- 原昵称/头像自动建档逻辑保持不变
  IF NEW.extra ? 'nickname' THEN
    nick := NULLIF(btrim(NEW.extra->>'nickname'), '');
    av := NULLIF(btrim(COALESCE(NEW.extra->>'avatar_url','')), '');
    IF nick IS NOT NULL THEN
      INSERT INTO public.app_users (tenant_id, player_id, nickname, avatar_url, updated_at)
      VALUES (NEW.tenant_id, NEW.player_id, left(nick,64), CASE WHEN av IS NULL THEN '' ELSE left(av,256) END, now())
      ON CONFLICT (tenant_id, player_id) DO UPDATE SET
        nickname = EXCLUDED.nickname,
        avatar_url = CASE WHEN EXCLUDED.avatar_url <> '' THEN EXCLUDED.avatar_url ELSE public.app_users.avatar_url END,
        updated_at = now()
      WHERE public.app_users.nickname IS DISTINCT FROM EXCLUDED.nickname;
    END IF;
  END IF;

  -- v3.10.8：只同步 5 个现行字段；已手工编辑的字段跳过，保留运营值。
  IF NEW.event = 'profile_report' THEN
    FOR k IN SELECT unnest(ARRAY[
      'gold','diamond','stardust',
      'trophies','total_games'
    ]) LOOP
      IF NEW.extra ? k
         AND NOT EXISTS (
           SELECT 1 FROM public.app_user_extra_overrides AS o
           WHERE o.tenant_id = NEW.tenant_id
             AND o.player_id = NEW.player_id
             AND o.field_key = k
         ) THEN
        patch := patch || jsonb_build_object(k, NEW.extra -> k);
      END IF;
    END LOOP;

    IF patch <> '{}'::jsonb THEN
      UPDATE public.app_users AS u
         SET extra = COALESCE(u.extra, '{}'::jsonb) || patch,
             updated_at = now()
       WHERE u.tenant_id = NEW.tenant_id
         AND u.player_id = NEW.player_id
         AND COALESCE(u.extra, '{}'::jsonb) IS DISTINCT FROM (COALESCE(u.extra, '{}'::jsonb) || patch);
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 运维解锁入口：解除某字段的手工锁，使其恢复自动同步。
CREATE OR REPLACE FUNCTION public.unlock_app_user_extra_field(
  p_tenant_id bigint,
  p_player_id text,
  p_field_key text
) RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.app_user_extra_overrides
   WHERE tenant_id = p_tenant_id
     AND player_id = p_player_id
     AND field_key = p_field_key;
$$;

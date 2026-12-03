-- 2026-12-03：GM 工单写回 app_users.extra 不应被登记为「运营手工编辑」
-- 背景：capture_app_user_extra_manual_override() 会把任何非 kotc.profile_sync=1 的 extra 变化
--       登记到 app_user_extra_overrides；GM 通过 PostgREST PATCH 写回时没有该标记，
--       导致该字段之后永久跳过客户端 profile_report 自动同步。
-- 方案：提供专用 RPC，在事务内标记 profile_sync 后只合并 5 个现行字段，触发器因此豁免。
CREATE OR REPLACE FUNCTION public.gm_sync_app_user_extra(
  p_tenant_id bigint,
  p_player_id text,
  p_extra jsonb
) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  patch jsonb := '{}'::jsonb;
  k text;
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

  -- 只在本 RPC 的事务内豁免手工锁捕获；平台后台的手工编辑仍照常加锁。
  PERFORM set_config('kotc.profile_sync', '1', true);

  UPDATE public.app_users AS u
     SET extra = COALESCE(u.extra, '{}'::jsonb) || patch,
         updated_at = now()
   WHERE u.tenant_id = p_tenant_id
     AND u.player_id = p_player_id
     AND COALESCE(u.extra, '{}'::jsonb) IS DISTINCT FROM (COALESCE(u.extra, '{}'::jsonb) || patch);

  RETURN FOUND;
END;
$$;

COMMENT ON FUNCTION public.gm_sync_app_user_extra(bigint, text, jsonb) IS
  'GM 工单同步玩家资源到 app_users.extra：设置 profile_sync 标记豁免手工锁，仅合并 5 个现行字段';

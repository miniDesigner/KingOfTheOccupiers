-- 2026-12-03：彻底移除旧「最高关卡」字段（仅 tenant 5）
-- 1) 触发器白名单不再写入 max_unlocked_level
-- 2) 清理已有正式档案与 profile_report 历史事件中的该字段
CREATE OR REPLACE FUNCTION public.upsert_app_user_from_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  nick text;
  av text;
  patch jsonb := '{}'::jsonb;
  k text;
BEGIN
  IF TG_OP <> 'INSERT' OR NEW.tenant_id <> 5 OR NEW.extra IS NULL THEN RETURN NEW; END IF;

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

  -- v3.10.8：只同步现行 5 个自定义字段；旧“最高关卡”已彻底废弃
  IF NEW.event = 'profile_report' THEN
    FOR k IN SELECT unnest(ARRAY[
      'gold','diamond','stardust',
      'trophies','total_games'
    ]) LOOP
      IF NEW.extra ? k THEN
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

-- 清理存量正式档案与历史事件字段
UPDATE public.app_users
   SET extra = extra - 'max_unlocked_level',
       updated_at = now()
 WHERE tenant_id = 5
   AND extra ? 'max_unlocked_level';

UPDATE public.events_raw
   SET extra = extra - 'max_unlocked_level'
 WHERE tenant_id = 5
   AND extra ? 'max_unlocked_level';

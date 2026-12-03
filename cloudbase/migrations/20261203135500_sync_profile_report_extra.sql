-- v3.10.8 自定义档案字段：profile_report 的字段值并入 app_users.extra（仅 tenant 5）
-- 说明：只更新已存在的正式档案，派生玩家仍走平台「建档」按钮创建正式档案。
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

  -- v3.10.8：把已配置字段白名单从 profile_report.extra 合并进正式档案 extra
  IF NEW.event = 'profile_report' THEN
    FOR k IN SELECT unnest(ARRAY[
      'gold','diamond','stardust',
      'max_unlocked_level','trophies','total_games'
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

-- 一次性回填：已有正式档案取该玩家最近一条 profile_report 的字段值
UPDATE public.app_users AS u
   SET extra = COALESCE(u.extra, '{}'::jsonb) || latest.patch,
       updated_at = now()
  FROM (
    SELECT DISTINCT ON (e.tenant_id, e.player_id)
           e.tenant_id,
           e.player_id,
           jsonb_strip_nulls(jsonb_build_object(
             'gold', e.extra -> 'gold',
             'diamond', e.extra -> 'diamond',
             'stardust', e.extra -> 'stardust',
             'max_unlocked_level', e.extra -> 'max_unlocked_level',
             'trophies', e.extra -> 'trophies',
             'total_games', e.extra -> 'total_games'
           )) AS patch
      FROM public.events_raw AS e
     WHERE e.tenant_id = 5
       AND e.event = 'profile_report'
     ORDER BY e.tenant_id, e.player_id, e.created_at DESC
  ) AS latest
 WHERE u.tenant_id = latest.tenant_id
   AND u.player_id = latest.player_id
   AND latest.patch <> '{}'::jsonb
   AND COALESCE(u.extra, '{}'::jsonb) IS DISTINCT FROM (COALESCE(u.extra, '{}'::jsonb) || latest.patch);

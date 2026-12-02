-- 方案 A：埋点带 nickname 时自动 upsert app_users 玩家档案（仅 tenant 5 占地之王）
CREATE OR REPLACE FUNCTION public.upsert_app_user_from_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE nick text; av text;
BEGIN
  IF TG_OP <> 'INSERT' OR NEW.tenant_id <> 5 THEN RETURN NEW; END IF;
  IF NEW.extra IS NULL OR NOT (NEW.extra ? 'nickname') THEN RETURN NEW; END IF;
  nick := NULLIF(btrim(NEW.extra->>'nickname'), '');
  av := NULLIF(btrim(COALESCE(NEW.extra->>'avatar_url','')), '');
  IF nick IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.app_users (tenant_id, player_id, nickname, avatar_url, updated_at)
  VALUES (NEW.tenant_id, NEW.player_id, left(nick,64), CASE WHEN av IS NULL THEN '' ELSE left(av,256) END, now())
  ON CONFLICT (tenant_id, player_id) DO UPDATE SET
    nickname = EXCLUDED.nickname,
    avatar_url = CASE WHEN EXCLUDED.avatar_url <> '' THEN EXCLUDED.avatar_url ELSE public.app_users.avatar_url END,
    updated_at = now()
  WHERE public.app_users.nickname IS DISTINCT FROM EXCLUDED.nickname;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_upsert_app_user_nickname AFTER INSERT ON public.events_raw FOR EACH ROW EXECUTE FUNCTION public.upsert_app_user_from_event();

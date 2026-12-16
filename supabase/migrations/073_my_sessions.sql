-- 073: let a signed-in user see and end their own sessions.
--
-- Settings → Login & security → Sessions lists the devices signed in to
-- the account. Supabase keeps that in `auth.sessions`, which the app
-- roles cannot read, so two SECURITY DEFINER functions expose only the
-- caller's own rows:
--
--   list_my_sessions()        the caller's live sessions, newest first
--   revoke_my_session(uuid)   ends one of the caller's other sessions
--
-- Both key on auth.uid(); neither takes a user id, so one user can never
-- read or end another user's session. Deleting a session row also removes
-- its refresh tokens (FK cascade), so that device cannot renew and is
-- signed out when its current access token expires (an hour at most).

CREATE OR REPLACE FUNCTION public.list_my_sessions()
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  last_active_at timestamptz,
  user_agent text,
  ip text,
  is_current boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    s.id,
    s.created_at,
    GREATEST(s.created_at, s.updated_at, s.refreshed_at AT TIME ZONE 'UTC'),
    s.user_agent,
    host(s.ip),
    s.id::text = COALESCE(auth.jwt() ->> 'session_id', '')
  FROM auth.sessions s
  WHERE s.user_id = auth.uid()
    AND (s.not_after IS NULL OR s.not_after > now())
  ORDER BY 6 DESC, 3 DESC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.revoke_my_session(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  -- This device signs out through the normal sign-out, which also clears
  -- its cookies; refusing here avoids a half-signed-out tab.
  IF p_session_id::text = COALESCE(auth.jwt() ->> 'session_id', '') THEN
    RETURN false;
  END IF;
  DELETE FROM auth.sessions
  WHERE id = p_session_id
    AND user_id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.list_my_sessions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_my_session(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_sessions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_my_session(uuid) TO authenticated;

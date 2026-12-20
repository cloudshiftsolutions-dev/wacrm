-- ============================================================
-- 077_signals_lead_events.sql — lead.updated and lead.erased
--
-- Closer Signals sends two events after `lead.qualified`:
--
--   lead.updated  The signal was rescored and its outcome changed
--                 (for example `hot` to `warm`). Closer keeps the
--                 latest outcome and score on `contact_signals`, so a
--                 report can show what the signal is worth today.
--
--   lead.erased   The person in the post asked to be erased, or the
--                 post was deleted at its source. Closer removes what
--                 it holds only because of that signal.
--
-- What erasing removes
--   * A contact the signal created, that nobody has worked with yet
--     (no conversation, deal, note or email), is deleted.
--   * A contact the signal created, that the team has since worked
--     with, is kept: the relationship is the account's own now, under
--     its own retention. The post's link and text are removed from it.
--   * A contact that already existed is not changed. Nothing on it
--     came from the signal.
--   The signal id itself stays on deals and in `contact_signals`. It
--   is an opaque id, not personal data, and revenue already counted
--   against it must stay countable.
--
--   Every erased signal leaves a row in `erased_signals`, so a late
--   or repeated `lead.qualified` for it cannot bring the contact back.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE contact_signals
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS score numeric(4, 3),
  ADD COLUMN IF NOT EXISTS rescored_at timestamptz;

ALTER TABLE contact_signals DROP CONSTRAINT IF EXISTS contact_signals_score_range;
ALTER TABLE contact_signals
  ADD CONSTRAINT contact_signals_score_range
  CHECK (score IS NULL OR (score >= 0 AND score <= 1));

ALTER TABLE contact_signals DROP CONSTRAINT IF EXISTS contact_signals_outcome_length;
ALTER TABLE contact_signals
  ADD CONSTRAINT contact_signals_outcome_length
  CHECK (outcome IS NULL OR char_length(outcome) <= 40);

CREATE TABLE IF NOT EXISTS erased_signals (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  signal_id  text NOT NULL,
  erased_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, signal_id)
);

ALTER TABLE erased_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE erased_signals FROM anon, authenticated;
GRANT ALL ON TABLE erased_signals TO service_role;

-- ------------------------------------------------------------
-- signals_receive_lead — now also keeps the outcome and score, and
-- refuses a signal that was erased.
--
-- The two new parameters default to NULL, so a call with the 076
-- argument list still resolves to this function.
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb);

CREATE OR REPLACE FUNCTION public.signals_receive_lead(
  p_account_id uuid,
  p_user_id uuid,
  p_signal_id text,
  p_name text,
  p_email text,
  p_phone text,
  p_company text,
  p_referral jsonb,
  p_outcome text DEFAULT NULL,
  p_score numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seen contact_signals%ROWTYPE;
  v_contact_id uuid;
  v_phone text := COALESCE(btrim(p_phone), '');
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_email text := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_name text := NULLIF(btrim(COALESCE(p_name, '')), '');
  v_company text := NULLIF(btrim(COALESCE(p_company, '')), '');
  v_outcome text := NULLIF(left(btrim(COALESCE(p_outcome, '')), 40), '');
  v_score numeric := CASE WHEN p_score BETWEEN 0 AND 1 THEN round(p_score, 3) END;
BEGIN
  IF p_signal_id IS NULL OR btrim(p_signal_id) = '' THEN
    RAISE EXCEPTION 'signal id is required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('signal:' || p_account_id::text || ':' || p_signal_id, 0)
  );

  IF EXISTS (
    SELECT 1 FROM erased_signals
    WHERE account_id = p_account_id AND signal_id = p_signal_id
  ) THEN
    RETURN jsonb_build_object('erased', true);
  END IF;

  SELECT * INTO v_seen
  FROM contact_signals
  WHERE account_id = p_account_id AND signal_id = p_signal_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'contact_id', v_seen.contact_id,
      'kind', v_seen.kind,
      'created', false,
      'replayed', true
    );
  END IF;

  IF v_digits <> '' THEN
    SELECT c.id INTO v_contact_id
    FROM contacts c
    WHERE c.account_id = p_account_id AND c.phone_normalized = v_digits
    ORDER BY c.created_at, c.id
    LIMIT 1;
  END IF;

  IF v_contact_id IS NULL AND v_email IS NOT NULL THEN
    SELECT c.id INTO v_contact_id
    FROM contacts c
    WHERE c.account_id = p_account_id AND lower(c.email) = v_email
    ORDER BY c.created_at, c.id
    LIMIT 1;
  END IF;

  IF v_contact_id IS NOT NULL THEN
    INSERT INTO contact_signals (account_id, signal_id, contact_id, kind, outcome, score)
    VALUES (p_account_id, p_signal_id, v_contact_id, 'influenced', v_outcome, v_score);

    WITH linked AS (
      INSERT INTO deal_signals (deal_id, signal_id, account_id, kind)
      SELECT d.id, p_signal_id, p_account_id, 'influenced'
      FROM deals d
      WHERE d.account_id = p_account_id
        AND d.contact_id = v_contact_id
        AND d.status = 'open'
      ON CONFLICT (deal_id, signal_id) DO NOTHING
      RETURNING deal_id
    )
    UPDATE deals SET updated_at = now()
    WHERE id IN (SELECT deal_id FROM linked);

    RETURN jsonb_build_object(
      'contact_id', v_contact_id,
      'kind', 'influenced',
      'created', false,
      'replayed', false
    );
  END IF;

  PERFORM set_config('closer.signals_write', 'on', true);

  INSERT INTO contacts (
    account_id, user_id, phone, name, email, company,
    source_signal_id, source_channel, referral_source, referral_received_at
  )
  VALUES (
    p_account_id, p_user_id, v_phone, v_name, v_email, v_company,
    p_signal_id, 'closer_signals', p_referral,
    CASE WHEN p_referral IS NULL THEN NULL ELSE now() END
  )
  RETURNING id INTO v_contact_id;

  PERFORM set_config('closer.signals_write', 'off', true);

  INSERT INTO contact_signals (account_id, signal_id, contact_id, kind, outcome, score)
  VALUES (p_account_id, p_signal_id, v_contact_id, 'sourced', v_outcome, v_score);

  RETURN jsonb_build_object(
    'contact_id', v_contact_id,
    'kind', 'sourced',
    'created', true,
    'replayed', false
  );
END;
$$;

ALTER FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb, text, numeric)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb, text, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb, text, numeric)
  TO service_role;

-- ------------------------------------------------------------
-- signals_update_lead — `lead.updated`
--
-- Keeps the newest rescore only: an update older than the one already
-- stored is a no-op, so events that arrive out of order cannot roll
-- the outcome back. Returns `found` false for a signal this account
-- never filed (or one that was erased with its contact).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.signals_update_lead(
  p_account_id uuid,
  p_signal_id text,
  p_outcome text,
  p_score numeric,
  p_rescored_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id uuid;
  v_applied boolean := false;
  v_outcome text := NULLIF(left(btrim(COALESCE(p_outcome, '')), 40), '');
  v_score numeric := CASE WHEN p_score BETWEEN 0 AND 1 THEN round(p_score, 3) END;
BEGIN
  IF p_signal_id IS NULL OR btrim(p_signal_id) = '' OR p_rescored_at IS NULL THEN
    RAISE EXCEPTION 'signal id and rescore time are required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('signal:' || p_account_id::text || ':' || p_signal_id, 0)
  );

  SELECT contact_id INTO v_contact_id
  FROM contact_signals
  WHERE account_id = p_account_id AND signal_id = p_signal_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'contact_id', NULL, 'applied', false);
  END IF;

  UPDATE contact_signals
  SET outcome = COALESCE(v_outcome, outcome),
      score = COALESCE(v_score, score),
      rescored_at = p_rescored_at
  WHERE account_id = p_account_id
    AND signal_id = p_signal_id
    AND (rescored_at IS NULL OR rescored_at < p_rescored_at);
  v_applied := FOUND;

  RETURN jsonb_build_object('found', true, 'contact_id', v_contact_id, 'applied', v_applied);
END;
$$;

ALTER FUNCTION public.signals_update_lead(uuid, text, text, numeric, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_update_lead(uuid, text, text, numeric, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_update_lead(uuid, text, text, numeric, timestamptz)
  TO service_role;

-- ------------------------------------------------------------
-- signals_erase_lead — `lead.erased`
--
-- Returns the contact it acted on (NULL when none) and what it did:
--   deleted   the signal created the contact and nobody had worked
--             with it; the contact is gone
--   redacted  the signal created the contact and the team has worked
--             with it; the post's link and text were removed
--   kept      the contact existed before the signal; nothing changed
--   unknown   this account never filed the signal
-- A repeat answers the same way it did the first time, except that a
-- deleted contact is then `unknown`: there is nothing left to point to.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.signals_erase_lead(
  p_account_id uuid,
  p_signal_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row contact_signals%ROWTYPE;
  v_worked boolean;
BEGIN
  IF p_signal_id IS NULL OR btrim(p_signal_id) = '' THEN
    RAISE EXCEPTION 'signal id is required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('signal:' || p_account_id::text || ':' || p_signal_id, 0)
  );

  INSERT INTO erased_signals (account_id, signal_id)
  VALUES (p_account_id, p_signal_id)
  ON CONFLICT (account_id, signal_id) DO NOTHING;

  SELECT * INTO v_row
  FROM contact_signals
  WHERE account_id = p_account_id AND signal_id = p_signal_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('contact_id', NULL, 'action', 'unknown');
  END IF;

  IF v_row.kind <> 'sourced' THEN
    RETURN jsonb_build_object('contact_id', v_row.contact_id, 'action', 'kept');
  END IF;

  SELECT EXISTS (SELECT 1 FROM conversations WHERE contact_id = v_row.contact_id)
      OR EXISTS (SELECT 1 FROM deals WHERE contact_id = v_row.contact_id)
      OR EXISTS (SELECT 1 FROM contact_notes WHERE contact_id = v_row.contact_id)
      OR EXISTS (SELECT 1 FROM emails WHERE contact_id = v_row.contact_id)
  INTO v_worked;

  IF NOT v_worked THEN
    DELETE FROM contacts
    WHERE id = v_row.contact_id AND account_id = p_account_id;
    RETURN jsonb_build_object('contact_id', v_row.contact_id, 'action', 'deleted');
  END IF;

  UPDATE contacts
  SET referral_source = NULL,
      referral_received_at = NULL
  WHERE id = v_row.contact_id
    AND account_id = p_account_id
    AND referral_source ->> 'signal_id' = p_signal_id;

  RETURN jsonb_build_object('contact_id', v_row.contact_id, 'action', 'redacted');
END;
$$;

ALTER FUNCTION public.signals_erase_lead(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_erase_lead(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_erase_lead(uuid, text) TO service_role;

-- ------------------------------------------------------------
-- redeem_invitation — the same as in 076, with `erased_signals` in
-- the list of tables that count as data. An account that holds an
-- erasure record must not be deleted by joining another account.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM document_folders WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM document_links WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM email_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM emails WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM signals_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_signals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deal_signals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deleted_deal_signals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM erased_signals WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;

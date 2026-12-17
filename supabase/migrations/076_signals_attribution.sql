-- ============================================================
-- 076_signals_attribution.sql — Closer Signals attribution
--
-- Closer Signals is a separate service. It finds public posts that
-- show buying intent, qualifies them, and sends the qualified ones
-- here with a signal id. "Revenue influenced" can only be counted if
-- that id travels from the contact into the deal, so this migration
-- adds the columns that carry it and the rules that copy it.
--
-- Why the rules are triggers and not application code
--   Deals are written from many places: the dashboard (straight from
--   the browser through RLS), automations, the AI "create deal" tool,
--   and the service role. A rule in one route would be skipped by the
--   others, and a lost signal id is lost revenue attribution. A
--   trigger runs on every insert, whoever makes it.
--
-- The rules
--   1. First touch, never overwritten. `source_signal_id` is set when
--      a record is created from a signal. No later write changes it.
--   2. A new deal copies `source_signal_id` from its contact, and gets
--      a `sourced` row in `deal_signals`.
--   3. A signal about a contact that already exists does not change
--      that contact's source. It is recorded in `contact_signals` as
--      `influenced`, lands on the contact's open deals, and follows
--      the contact onto later deals.
--   4. A member cannot set or change a source from the browser. Only
--      the server functions below can, through a transaction-local
--      flag. Without this, any agent could rewrite revenue numbers
--      with one UPDATE.
--   5. A deleted deal leaves a row in `deleted_deal_signals`, so the
--      signals service can remove the outcome it stored.
--
-- The integration is optional. An account with no `signals_config`
-- row has no inbound route, and every trigger here is a no-op for a
-- contact that has no signal.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- ------------------------------------------------------------
-- Columns
-- ------------------------------------------------------------
-- `source_channel` lets a report group by channel without a join.
-- It is text with a CHECK rather than an enum so a second channel is
-- one constraint change, not an enum migration.
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS source_signal_id TEXT,
  ADD COLUMN IF NOT EXISTS source_channel TEXT;

ALTER TABLE deals
  ADD COLUMN IF NOT EXISTS source_signal_id TEXT,
  ADD COLUMN IF NOT EXISTS source_channel TEXT;

ALTER TABLE contacts DROP CONSTRAINT IF EXISTS contacts_source_channel_check;
ALTER TABLE contacts
  ADD CONSTRAINT contacts_source_channel_check
  CHECK (source_channel IS NULL OR source_channel IN ('closer_signals'));

ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_source_channel_check;
ALTER TABLE deals
  ADD CONSTRAINT deals_source_channel_check
  CHECK (source_channel IS NULL OR source_channel IN ('closer_signals'));

CREATE INDEX IF NOT EXISTS idx_contacts_account_source_signal
  ON contacts (account_id, source_signal_id)
  WHERE source_signal_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deals_account_source_signal
  ON deals (account_id, source_signal_id)
  WHERE source_signal_id IS NOT NULL;

-- The "deals updated since" query walks (updated_at, id) per account.
CREATE INDEX IF NOT EXISTS idx_deals_account_updated
  ON deals (account_id, updated_at, id);

-- ------------------------------------------------------------
-- deal_signals — every signal that touched a deal
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS deal_signals (
  deal_id    uuid NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  signal_id  text NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('sourced', 'influenced')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (deal_id, signal_id)
);

CREATE INDEX IF NOT EXISTS idx_deal_signals_account_signal
  ON deal_signals (account_id, signal_id);

-- ------------------------------------------------------------
-- contact_signals — every signal that touched a contact
--
-- One row per (account, signal). It is also the idempotency record:
-- a repeat of the same `lead.qualified` answers from this row and
-- writes nothing.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contact_signals (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  signal_id  text NOT NULL,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('sourced', 'influenced')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, signal_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_signals_contact
  ON contact_signals (contact_id);

-- ------------------------------------------------------------
-- deleted_deal_signals — what a deleted deal leaves behind
--
-- `account_id` has no foreign key on purpose. The row is written by a
-- BEFORE DELETE trigger on deals, and deleting an account cascades to
-- its deals: a key back to the account being deleted would make that
-- delete fail.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS deleted_deal_signals (
  deal_id          uuid PRIMARY KEY,
  account_id       uuid NOT NULL,
  source_signal_id text,
  signal_ids       text[] NOT NULL DEFAULT '{}',
  deleted_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deleted_deal_signals_account_deleted
  ON deleted_deal_signals (account_id, deleted_at, deal_id);

-- ------------------------------------------------------------
-- signals_config — one account's connection to Closer Signals
--
--   id            the connection id in the inbound webhook URL
--   webhook_secret AES-256-GCM-encrypted HMAC key. Signals signs each
--                 request with it, and we verify, so we need the
--                 plaintext at request time (same reasoning as
--                 `webhook_endpoints.secret`).
--   private_key   AES-256-GCM-encrypted PKCS#8 PEM. Signs the short
--                 token a member carries when they open Signals.
--   public_key    SPKI PEM, registered in Signals. Not a secret.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS signals_config (
  account_id     uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  id             uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  webhook_secret text NOT NULL,
  private_key    text NOT NULL,
  public_key     text NOT NULL,
  created_by     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  rotated_at     timestamptz
);

-- ------------------------------------------------------------
-- RLS and grants
--
-- Members may read which signals touched their deals and contacts.
-- Nobody writes these tables from the browser: there is no write
-- policy, and the write grants are revoked as well, so a missing
-- policy is not the only thing in the way.
--
-- `signals_config` and `deleted_deal_signals` are server-only. RLS is
-- on with no policy, and every grant is revoked.
-- ------------------------------------------------------------
ALTER TABLE deal_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE deleted_deal_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE signals_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deal_signals_select ON deal_signals;
CREATE POLICY deal_signals_select ON deal_signals FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS contact_signals_select ON contact_signals;
CREATE POLICY contact_signals_select ON contact_signals FOR SELECT
  USING (is_account_member(account_id));

REVOKE ALL ON TABLE deal_signals FROM anon, authenticated;
REVOKE ALL ON TABLE contact_signals FROM anon, authenticated;
REVOKE ALL ON TABLE deleted_deal_signals FROM anon, authenticated;
REVOKE ALL ON TABLE signals_config FROM anon, authenticated;
GRANT SELECT ON TABLE deal_signals TO authenticated;
GRANT SELECT ON TABLE contact_signals TO authenticated;
GRANT ALL ON TABLE deal_signals, contact_signals, deleted_deal_signals, signals_config
  TO service_role;

-- ------------------------------------------------------------
-- Rule 1 and 4 on contacts: the source is set once, by the server.
--
-- `closer.signals_write` is a transaction-local setting that only the
-- SECURITY DEFINER functions in this file turn on. PostgREST exposes
-- the `public` schema only, so a browser cannot call `set_config`.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_contact_signal_source()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_server boolean := COALESCE(current_setting('closer.signals_write', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_server THEN
      NEW.source_signal_id := NULL;
      NEW.source_channel := NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.source_signal_id IS NOT NULL OR NOT v_server THEN
    NEW.source_signal_id := OLD.source_signal_id;
    NEW.source_channel := OLD.source_channel;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contacts_protect_signal_source ON contacts;
CREATE TRIGGER contacts_protect_signal_source
  BEFORE INSERT OR UPDATE ON contacts
  FOR EACH ROW EXECUTE FUNCTION public.protect_contact_signal_source();

-- ------------------------------------------------------------
-- Rules 1, 2 and 4 on deals.
--
-- On insert the source is always derived from the deal's contact,
-- whatever the caller sent. On update it never changes.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_deal_signal_source()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.source_signal_id := OLD.source_signal_id;
    NEW.source_channel := OLD.source_channel;
    RETURN NEW;
  END IF;

  NEW.source_signal_id := NULL;
  NEW.source_channel := NULL;

  IF NEW.contact_id IS NOT NULL THEN
    SELECT c.source_signal_id, c.source_channel
      INTO NEW.source_signal_id, NEW.source_channel
    FROM contacts c
    WHERE c.id = NEW.contact_id
      AND c.account_id = NEW.account_id;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_deal_signal_source() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_deal_signal_source() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_set_signal_source ON deals;
CREATE TRIGGER deals_set_signal_source
  BEFORE INSERT OR UPDATE ON deals
  FOR EACH ROW EXECUTE FUNCTION public.set_deal_signal_source();

-- Rules 2 and 3: the new deal's `deal_signals` rows. The source is
-- `sourced`; every other signal the contact carries is `influenced`.
CREATE OR REPLACE FUNCTION public.link_new_deal_signals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.source_signal_id IS NOT NULL THEN
    INSERT INTO deal_signals (deal_id, signal_id, account_id, kind)
    VALUES (NEW.id, NEW.source_signal_id, NEW.account_id, 'sourced')
    ON CONFLICT (deal_id, signal_id) DO NOTHING;
  END IF;

  IF NEW.contact_id IS NOT NULL THEN
    INSERT INTO deal_signals (deal_id, signal_id, account_id, kind)
    SELECT NEW.id, cs.signal_id, NEW.account_id, 'influenced'
    FROM contact_signals cs
    WHERE cs.contact_id = NEW.contact_id
      AND cs.account_id = NEW.account_id
    ON CONFLICT (deal_id, signal_id) DO NOTHING;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.link_new_deal_signals() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.link_new_deal_signals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_link_signals ON deals;
CREATE TRIGGER deals_link_signals
  AFTER INSERT ON deals
  FOR EACH ROW EXECUTE FUNCTION public.link_new_deal_signals();

-- Rule 5: keep what a deleted deal carried. Skipped when the account
-- itself is going away — there is nobody left to tell.
CREATE OR REPLACE FUNCTION public.record_deleted_deal_signals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_signal_ids text[];
BEGIN
  SELECT COALESCE(array_agg(ds.signal_id ORDER BY (ds.kind = 'sourced') DESC, ds.created_at, ds.signal_id), '{}')
    INTO v_signal_ids
  FROM deal_signals ds
  WHERE ds.deal_id = OLD.id;

  IF (OLD.source_signal_id IS NOT NULL OR cardinality(v_signal_ids) > 0)
     AND EXISTS (SELECT 1 FROM accounts a WHERE a.id = OLD.account_id) THEN
    INSERT INTO deleted_deal_signals (deal_id, account_id, source_signal_id, signal_ids)
    VALUES (OLD.id, OLD.account_id, OLD.source_signal_id, v_signal_ids)
    ON CONFLICT (deal_id) DO NOTHING;
  END IF;

  RETURN OLD;
END;
$$;

ALTER FUNCTION public.record_deleted_deal_signals() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_deleted_deal_signals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS deals_record_deleted_signals ON deals;
CREATE TRIGGER deals_record_deleted_signals
  BEFORE DELETE ON deals
  FOR EACH ROW EXECUTE FUNCTION public.record_deleted_deal_signals();

-- ------------------------------------------------------------
-- signals_receive_lead — file one `lead.qualified`
--
-- One transaction, serialised per (account, signal) by an advisory
-- lock, so two deliveries of the same signal cannot both create a
-- contact.
--
-- A contact needs a phone number here and a public post rarely has
-- one. A lead with no phone is stored with an empty phone: the
-- unique index on (account_id, phone_normalized) already skips empty
-- values, so these contacts never collide. They cannot be messaged on
-- WhatsApp until somebody adds a number.
--
-- Matching an existing contact is exact only: the normalised phone
-- when one is given, else the email, case-insensitive. No name
-- matching — a wrong link attributes revenue to the wrong person.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.signals_receive_lead(
  p_account_id uuid,
  p_user_id uuid,
  p_signal_id text,
  p_name text,
  p_email text,
  p_phone text,
  p_company text,
  p_referral jsonb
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
BEGIN
  IF p_signal_id IS NULL OR btrim(p_signal_id) = '' THEN
    RAISE EXCEPTION 'signal id is required' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('signal:' || p_account_id::text || ':' || p_signal_id, 0)
  );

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
    INSERT INTO contact_signals (account_id, signal_id, contact_id, kind)
    VALUES (p_account_id, p_signal_id, v_contact_id, 'influenced');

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

  INSERT INTO contact_signals (account_id, signal_id, contact_id, kind)
  VALUES (p_account_id, p_signal_id, v_contact_id, 'sourced');

  RETURN jsonb_build_object(
    'contact_id', v_contact_id,
    'kind', 'sourced',
    'created', true,
    'replayed', false
  );
END;
$$;

ALTER FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_receive_lead(uuid, uuid, text, text, text, text, text, jsonb)
  TO service_role;

-- ------------------------------------------------------------
-- signals_attach_deal — "Attach to deal" from the signal inbox
--
-- Idempotent on (deal, signal). A signal that is already the deal's
-- source stays `sourced`. Returns the kind the link now has, or NULL
-- when the deal is not in this account.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.signals_attach_deal(
  p_account_id uuid,
  p_deal_id uuid,
  p_signal_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_kind text;
  v_new boolean := false;
BEGIN
  IF p_signal_id IS NULL OR btrim(p_signal_id) = '' THEN
    RAISE EXCEPTION 'signal id is required' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM deals WHERE id = p_deal_id AND account_id = p_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  WITH linked AS (
    INSERT INTO deal_signals (deal_id, signal_id, account_id, kind)
    VALUES (p_deal_id, p_signal_id, p_account_id, 'influenced')
    ON CONFLICT (deal_id, signal_id) DO NOTHING
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM linked) INTO v_new;

  -- The pull is ordered by `updated_at`, so a new link has to move it
  -- or the signals service never sees the link.
  IF v_new THEN
    UPDATE deals SET updated_at = now() WHERE id = p_deal_id;
  END IF;

  SELECT kind INTO v_kind
  FROM deal_signals
  WHERE deal_id = p_deal_id AND signal_id = p_signal_id;

  RETURN v_kind;
END;
$$;

ALTER FUNCTION public.signals_attach_deal(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_attach_deal(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_attach_deal(uuid, uuid, text) TO service_role;

-- ------------------------------------------------------------
-- signals_deals_updated_since — what the signals service pulls
--
-- Live deals that carry a signal, plus the rows deleted deals left,
-- as one list ordered by (updated_at, id) ascending. `p_since` is
-- inclusive. To page, pass the last row's (updated_at, id) back as
-- the cursor. The caller asks for one row more than it returns, to
-- know whether another page exists.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.signals_deals_updated_since(
  p_account_id uuid,
  p_since timestamptz,
  p_cursor_at timestamptz,
  p_cursor_id uuid,
  p_limit integer
)
RETURNS TABLE (
  id uuid,
  stage text,
  status text,
  amount numeric,
  currency text,
  closed_at timestamptz,
  updated_at timestamptz,
  deleted boolean,
  source_signal_id text,
  signal_ids text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH live AS (
    SELECT
      d.id,
      s.name AS stage,
      d.status,
      d.value AS amount,
      d.currency,
      d.closed_at,
      d.updated_at,
      false AS deleted,
      d.source_signal_id,
      COALESCE(
        (SELECT array_agg(ds.signal_id ORDER BY (ds.kind = 'sourced') DESC, ds.created_at, ds.signal_id)
         FROM deal_signals ds WHERE ds.deal_id = d.id),
        '{}'
      ) AS signal_ids
    FROM deals d
    LEFT JOIN pipeline_stages s ON s.id = d.stage_id
    WHERE d.account_id = p_account_id
      AND (
        d.source_signal_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM deal_signals ds WHERE ds.deal_id = d.id)
      )
  ),
  gone AS (
    SELECT
      t.deal_id AS id,
      NULL::text AS stage,
      NULL::text AS status,
      NULL::numeric AS amount,
      NULL::text AS currency,
      NULL::timestamptz AS closed_at,
      t.deleted_at AS updated_at,
      true AS deleted,
      t.source_signal_id,
      t.signal_ids
    FROM deleted_deal_signals t
    WHERE t.account_id = p_account_id
  ),
  every AS (
    SELECT * FROM live
    UNION ALL
    SELECT * FROM gone
  )
  SELECT e.*
  FROM every e
  WHERE e.updated_at >= p_since
    AND (
      p_cursor_at IS NULL
      OR e.updated_at > p_cursor_at
      OR (e.updated_at = p_cursor_at AND e.id > p_cursor_id)
    )
  ORDER BY e.updated_at, e.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 500));
$$;

ALTER FUNCTION public.signals_deals_updated_since(uuid, timestamptz, timestamptz, uuid, integer)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.signals_deals_updated_since(uuid, timestamptz, timestamptz, uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signals_deals_updated_since(uuid, timestamptz, timestamptz, uuid, integer)
  TO service_role;

-- ------------------------------------------------------------
-- An account that is deleted takes its leftover rows with it.
-- `deleted_deal_signals.account_id` has no foreign key (see above),
-- so nothing cascades; this trigger is the cascade.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_deleted_deal_signals()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM deleted_deal_signals WHERE account_id = OLD.id;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.purge_deleted_deal_signals() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purge_deleted_deal_signals() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS accounts_purge_deleted_deal_signals ON accounts;
CREATE TRIGGER accounts_purge_deleted_deal_signals
  AFTER DELETE ON accounts
  FOR EACH ROW EXECUTE FUNCTION public.purge_deleted_deal_signals();

-- ------------------------------------------------------------
-- redeem_invitation (from 074): a Signals connection, or any signal
-- on a contact or deal, counts as data, so an account holding one is
-- not deleted when its only member joins another account.
-- Same body as 074 plus the four tables above.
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

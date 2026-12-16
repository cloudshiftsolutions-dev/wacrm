-- ============================================================
-- 072_documents.sql — document management
--
-- Files a team keeps on a contact, a deal or a chat. The bytes live
-- in an S3-compatible bucket (MinIO); these tables hold the metadata
-- and the links. One file can be linked to several records, and
-- removing a link never deletes the file.
--
-- Object keys are always `accounts/<account_id>/<document_id>/<name>`.
-- The CHECK on `documents.storage_key` pins every row to its own
-- account's prefix, so a member who writes to the table directly
-- still cannot point a row at another account's object.
--
-- RLS: any member reads; agent+ writes (same split as contacts).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

-- ------------------------------------------------------------
-- Folders
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_folders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS document_folders_account_name_key
  ON document_folders (account_id, lower(btrim(name)));

ALTER TABLE document_folders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS document_folders_select ON document_folders;
CREATE POLICY document_folders_select ON document_folders FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS document_folders_insert ON document_folders;
CREATE POLICY document_folders_insert ON document_folders FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS document_folders_update ON document_folders;
CREATE POLICY document_folders_update ON document_folders FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS document_folders_delete ON document_folders;
CREATE POLICY document_folders_delete ON document_folders FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- ------------------------------------------------------------
-- Documents
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id         uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  folder_id          uuid REFERENCES document_folders(id) ON DELETE SET NULL,
  name               text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
  mime_type          text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes         bigint NOT NULL CHECK (size_bytes >= 0),
  kind               text NOT NULL DEFAULT 'other'
                       CHECK (kind IN ('pdf', 'image', 'spreadsheet', 'document', 'audio', 'video', 'other')),
  storage_key        text NOT NULL UNIQUE,
  -- 'pending' until the browser's direct upload is confirmed against
  -- the bucket; only 'ready' rows are listed or downloadable.
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready')),
  -- Where the file was added from. Informational; links are the truth.
  source             text NOT NULL DEFAULT 'library'
                       CHECK (source IN ('library', 'contact', 'deal', 'inbox')),
  source_message_id  uuid REFERENCES messages(id) ON DELETE SET NULL,
  uploaded_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_storage_key_in_account
    CHECK (storage_key LIKE 'accounts/' || account_id::text || '/%')
);

CREATE INDEX IF NOT EXISTS documents_account_created_idx
  ON documents (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS documents_folder_id_idx
  ON documents (folder_id);
-- A chat attachment is saved to documents at most once per account.
CREATE UNIQUE INDEX IF NOT EXISTS documents_account_source_message_key
  ON documents (account_id, source_message_id)
  WHERE source_message_id IS NOT NULL;

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS documents_select ON documents;
CREATE POLICY documents_select ON documents FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS documents_insert ON documents;
CREATE POLICY documents_insert ON documents FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS documents_update ON documents;
CREATE POLICY documents_update ON documents FOR UPDATE
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS documents_delete ON documents;
CREATE POLICY documents_delete ON documents FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- account_id and storage_key never change after insert; the folder
-- must belong to the same account.
CREATE OR REPLACE FUNCTION public.enforce_document_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.account_id IS DISTINCT FROM OLD.account_id
       OR NEW.storage_key IS DISTINCT FROM OLD.storage_key THEN
      RAISE EXCEPTION 'documents.account_id and documents.storage_key are immutable'
        USING ERRCODE = '23514';
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NEW.folder_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM document_folders f
    WHERE f.id = NEW.folder_id AND f.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'folder % does not belong to account %', NEW.folder_id, NEW.account_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_document_integrity() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_document_integrity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS documents_enforce_integrity ON documents;
CREATE TRIGGER documents_enforce_integrity
  BEFORE INSERT OR UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_integrity();

-- ------------------------------------------------------------
-- Links — a document on a contact or on a deal
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id  uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  account_id   uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id   uuid REFERENCES contacts(id) ON DELETE CASCADE,
  deal_id      uuid REFERENCES deals(id) ON DELETE CASCADE,
  created_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_links_one_target CHECK (num_nonnulls(contact_id, deal_id) = 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS document_links_document_contact_key
  ON document_links (document_id, contact_id) WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS document_links_document_deal_key
  ON document_links (document_id, deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS document_links_contact_id_idx
  ON document_links (contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS document_links_deal_id_idx
  ON document_links (deal_id) WHERE deal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS document_links_account_id_idx
  ON document_links (account_id);

ALTER TABLE document_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS document_links_select ON document_links;
CREATE POLICY document_links_select ON document_links FOR SELECT
  USING (is_account_member(account_id));

DROP POLICY IF EXISTS document_links_insert ON document_links;
CREATE POLICY document_links_insert ON document_links FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS document_links_delete ON document_links;
CREATE POLICY document_links_delete ON document_links FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- The document and its target must both sit in the link's account.
CREATE OR REPLACE FUNCTION public.enforce_document_link_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM documents d
    WHERE d.id = NEW.document_id AND d.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'document % does not belong to account %', NEW.document_id, NEW.account_id
      USING ERRCODE = '23514';
  END IF;
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM contacts c
    WHERE c.id = NEW.contact_id AND c.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'contact % does not belong to account %', NEW.contact_id, NEW.account_id
      USING ERRCODE = '23514';
  END IF;
  IF NEW.deal_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM deals dl
    WHERE dl.id = NEW.deal_id AND dl.account_id = NEW.account_id
  ) THEN
    RAISE EXCEPTION 'deal % does not belong to account %', NEW.deal_id, NEW.account_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_document_link_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_document_link_account() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS document_links_enforce_account ON document_links;
CREATE TRIGGER document_links_enforce_account
  BEFORE INSERT OR UPDATE ON document_links
  FOR EACH ROW EXECUTE FUNCTION public.enforce_document_link_account();

-- ------------------------------------------------------------
-- Library summary for the Documents page side panel.
-- SECURITY INVOKER: RLS scopes every count to the caller's account.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.document_library_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ready AS (
    SELECT id, kind, size_bytes, source FROM documents WHERE status = 'ready'
  ),
  linked AS (
    SELECT l.document_id,
           bool_or(l.contact_id IS NOT NULL) AS on_contact,
           bool_or(l.deal_id IS NOT NULL)    AS on_deal
    FROM document_links l
    JOIN ready r ON r.id = l.document_id
    GROUP BY l.document_id
  )
  SELECT jsonb_build_object(
    'total_files', (SELECT count(*) FROM ready),
    'total_bytes', (SELECT coalesce(sum(size_bytes), 0) FROM ready),
    'by_kind', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'files', files, 'bytes', bytes)
                                ORDER BY bytes DESC), '[]'::jsonb)
      FROM (SELECT kind, count(*) AS files, sum(size_bytes) AS bytes FROM ready GROUP BY kind) k
    ),
    'on_contacts', (SELECT count(*) FROM linked WHERE on_contact),
    'on_deals',    (SELECT count(*) FROM linked WHERE on_deal),
    'from_chats',  (SELECT count(*) FROM ready WHERE source = 'inbox'),
    'unlinked',    (SELECT count(*) FROM ready r
                    WHERE NOT EXISTS (SELECT 1 FROM linked l WHERE l.document_id = r.id))
  );
$$;

REVOKE ALL ON FUNCTION public.document_library_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.document_library_stats() TO authenticated, service_role;

-- Explicit grants (see 064): default privileges cover tables created
-- by `postgres`, but be explicit so an out-of-band run still works.
GRANT SELECT, INSERT, UPDATE, DELETE ON document_folders, documents TO authenticated;
GRANT SELECT, INSERT, DELETE ON document_links TO authenticated;
GRANT ALL ON document_folders, documents, document_links TO service_role;

-- ------------------------------------------------------------
-- redeem_invitation (from 047) deletes the caller's old, empty
-- account when they join another one. Documents count as data: an
-- account holding files must not be deleted this way, both for the
-- rows and because its objects in the bucket would be left behind.
-- Same body as 047 plus the three document tables.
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

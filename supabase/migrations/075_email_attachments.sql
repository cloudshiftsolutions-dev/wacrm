-- ============================================================
-- 075_email_attachments.sql — files on sent emails
--
-- An attachment is a document: the composer uploads the file into
-- the documents library first, then the email is sent with it. These
-- rows record which documents went out with which email, with a copy
-- of the name, type and size as sent, so the email still shows what
-- was attached after the document is renamed or deleted.
--
-- `emails.attachment_count` lets the list show a paperclip and filter
-- "with attachments" without joining.
--
-- No account_id here on purpose: a row belongs to its email, and the
-- email's account decides who may read it. Rows are written only by
-- the server.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE emails
  ADD COLUMN IF NOT EXISTS attachment_count integer NOT NULL DEFAULT 0
    CHECK (attachment_count >= 0);

CREATE INDEX IF NOT EXISTS emails_account_with_attachments_idx
  ON emails (account_id, created_at DESC) WHERE attachment_count > 0;

CREATE TABLE IF NOT EXISTS email_attachments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_id     uuid NOT NULL REFERENCES emails(id) ON DELETE CASCADE,
  document_id  uuid REFERENCES documents(id) ON DELETE SET NULL,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255),
  mime_type    text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes   bigint NOT NULL CHECK (size_bytes >= 0),
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS email_attachments_email_id_idx
  ON email_attachments (email_id, position);
CREATE INDEX IF NOT EXISTS email_attachments_document_id_idx
  ON email_attachments (document_id) WHERE document_id IS NOT NULL;

ALTER TABLE email_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_attachments_select ON email_attachments;
CREATE POLICY email_attachments_select ON email_attachments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM emails e
      WHERE e.id = email_attachments.email_id
        AND is_account_member(e.account_id)
    )
  );

REVOKE ALL ON email_attachments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON email_attachments TO authenticated;
GRANT ALL ON email_attachments TO service_role;

-- The document must sit in the same account as the email.
CREATE OR REPLACE FUNCTION public.enforce_email_attachment_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.document_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM emails e
    JOIN documents d ON d.account_id = e.account_id
    WHERE e.id = NEW.email_id AND d.id = NEW.document_id
  ) THEN
    RAISE EXCEPTION 'document % is not in the account of email %', NEW.document_id, NEW.email_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_email_attachment_account() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_email_attachment_account() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS email_attachments_enforce_account ON email_attachments;
CREATE TRIGGER email_attachments_enforce_account
  BEFORE INSERT OR UPDATE ON email_attachments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_email_attachment_account();

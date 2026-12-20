-- Assertions for migration 076 (Closer Signals attribution), run by
-- `.github/workflows/migrations.yml` against the freshly migrated
-- database. Everything happens in one transaction that is rolled back.
--
-- These are the tests that protect revenue numbers. Every path that
-- sets or copies `source_signal_id` is exercised here against real
-- Postgres, because the rules are triggers and a mocked client cannot
-- run a trigger.
BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('a1000000-0000-4000-8000-000000000001', 'signals-a@ci.test'),
  ('b1000000-0000-4000-8000-000000000002', 'signals-b@ci.test');

-- ------------------------------------------------------------
-- Setup, and the whole server-side story as the service role sees it.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_user_a uuid := 'a1000000-0000-4000-8000-000000000001';
  v_user_b uuid := 'b1000000-0000-4000-8000-000000000002';
  v_a uuid;
  v_b uuid;
  v_pipeline uuid := 'a2000000-0000-4000-8000-00000000000a';
  v_stage uuid := 'a3000000-0000-4000-8000-00000000000a';
  v_pipeline_b uuid := 'b2000000-0000-4000-8000-00000000000b';
  v_stage_b uuid := 'b3000000-0000-4000-8000-00000000000b';
  v_started timestamptz := now();
  v_lead jsonb;
  v_again jsonb;
  v_contact uuid;
  v_contact_row contacts%ROWTYPE;
  v_deal uuid;
  v_deal_row deals%ROWTYPE;
  v_kinds text;
  v_pulled record;
  v_known uuid;
  v_open uuid;
  v_won uuid;
  v_later uuid;
  v_kind text;
  v_count integer;
  v_b_deal uuid;
  v_b_contact uuid;
  v_page_one uuid[];
  v_page_two uuid[];
  v_last record;
BEGIN
  SELECT account_id INTO v_a FROM profiles WHERE user_id = v_user_a;
  SELECT account_id INTO v_b FROM profiles WHERE user_id = v_user_b;
  IF v_a IS NULL OR v_b IS NULL THEN
    RAISE EXCEPTION 'signup trigger did not create the two accounts';
  END IF;
  PERFORM set_config('ci.signals_account_a', v_a::text, true);
  PERFORM set_config('ci.signals_account_b', v_b::text, true);

  INSERT INTO pipelines (id, user_id, account_id, name)
  VALUES (v_pipeline, v_user_a, v_a, 'Sales'), (v_pipeline_b, v_user_b, v_b, 'Sales B');
  INSERT INTO pipeline_stages (id, pipeline_id, name)
  VALUES (v_stage, v_pipeline, 'Proposal'), (v_stage_b, v_pipeline_b, 'New');

  -- 1. A qualified lead creates a contact that carries the signal.
  v_lead := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_won', 'Priya Raman', 'Priya.Raman@Northwind.example',
    NULL, 'Northwind Traders', '{"source":"closer_signals","url":"https://example.test/post"}'
  );
  v_contact := (v_lead->>'contact_id')::uuid;
  SELECT * INTO v_contact_row FROM contacts WHERE id = v_contact;
  IF (v_lead->>'created')::boolean IS NOT TRUE OR v_lead->>'kind' <> 'sourced' THEN
    RAISE EXCEPTION 'a new lead was not reported as a created, sourced contact: %', v_lead;
  END IF;
  IF v_contact_row.source_signal_id IS DISTINCT FROM 'sig_ci_won'
     OR v_contact_row.source_channel IS DISTINCT FROM 'closer_signals' THEN
    RAISE EXCEPTION 'the contact did not get the signal as its source';
  END IF;
  IF v_contact_row.phone <> '' OR v_contact_row.email <> 'priya.raman@northwind.example'
     OR v_contact_row.company <> 'Northwind Traders' OR v_contact_row.name <> 'Priya Raman' THEN
    RAISE EXCEPTION 'the contact was not filed with the lead''s details';
  END IF;

  -- 2. The same signal again answers with the same contact and writes nothing.
  v_again := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_won', 'Somebody Else', 'other@northwind.example', NULL, NULL, NULL
  );
  IF (v_again->>'contact_id')::uuid <> v_contact OR (v_again->>'replayed')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'a repeated signal did not answer with the first contact: %', v_again;
  END IF;
  SELECT count(*) INTO v_count FROM contacts WHERE account_id = v_a AND source_signal_id = 'sig_ci_won';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a repeated signal created % contacts', v_count;
  END IF;

  -- 3. Two leads with no phone and no email do not collide.
  PERFORM signals_receive_lead(v_a, v_user_a, 'sig_ci_bare_1', 'Bare One', NULL, NULL, NULL, NULL);
  PERFORM signals_receive_lead(v_a, v_user_a, 'sig_ci_bare_2', 'Bare Two', NULL, NULL, NULL, NULL);
  SELECT count(*) INTO v_count FROM contacts
  WHERE account_id = v_a AND source_signal_id IN ('sig_ci_bare_1', 'sig_ci_bare_2');
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'leads without a phone number did not each get a contact';
  END IF;

  -- 4. A deal created from that contact takes the signal as its source,
  --    whatever the insert itself says.
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, currency, status, source_signal_id)
  VALUES (v_user_a, v_a, v_pipeline, v_stage, v_contact, 'Northwind rollout', 12000, 'INR', 'open', 'ignored')
  RETURNING id INTO v_deal;
  SELECT * INTO v_deal_row FROM deals WHERE id = v_deal;
  IF v_deal_row.source_signal_id IS DISTINCT FROM 'sig_ci_won'
     OR v_deal_row.source_channel IS DISTINCT FROM 'closer_signals' THEN
    RAISE EXCEPTION 'the new deal did not copy the source from its contact';
  END IF;
  SELECT string_agg(signal_id || ':' || kind, ',' ORDER BY signal_id) INTO v_kinds
  FROM deal_signals WHERE deal_id = v_deal;
  IF v_kinds IS DISTINCT FROM 'sig_ci_won:sourced' THEN
    RAISE EXCEPTION 'the new deal has the wrong signal links: %', v_kinds;
  END IF;

  -- 5. Won, edited, reopened, moved to another contact: the source stays.
  UPDATE deals SET status = 'won' WHERE id = v_deal;
  UPDATE deals SET title = 'Renamed', value = 12000, source_signal_id = 'overwritten', source_channel = NULL WHERE id = v_deal;
  UPDATE deals SET source_signal_id = NULL WHERE id = v_deal;
  SELECT * INTO v_deal_row FROM deals WHERE id = v_deal;
  IF v_deal_row.source_signal_id IS DISTINCT FROM 'sig_ci_won'
     OR v_deal_row.source_channel IS DISTINCT FROM 'closer_signals' THEN
    RAISE EXCEPTION 'the deal lost or changed its source after it was won and edited';
  END IF;
  IF v_deal_row.status <> 'won' OR v_deal_row.closed_at IS NULL THEN
    RAISE EXCEPTION 'the deal was not marked won';
  END IF;

  -- 6. The pull returns the won deal with its amount and its source.
  SELECT * INTO v_pulled
  FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p
  WHERE p.id = v_deal;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'the won deal is missing from "deals updated since"';
  END IF;
  IF v_pulled.status <> 'won' OR v_pulled.stage <> 'Proposal' OR v_pulled.amount <> 12000
     OR v_pulled.currency <> 'INR' OR v_pulled.closed_at IS NULL OR v_pulled.deleted
     OR v_pulled.source_signal_id <> 'sig_ci_won' OR v_pulled.signal_ids <> ARRAY['sig_ci_won'] THEN
    RAISE EXCEPTION 'the pulled deal is wrong: %', row_to_json(v_pulled);
  END IF;

  -- 7. A contact that already has a source keeps it.
  PERFORM set_config('closer.signals_write', 'on', true);
  UPDATE contacts SET source_signal_id = 'sig_ci_other' WHERE id = v_contact;
  PERFORM set_config('closer.signals_write', 'off', true);
  IF (SELECT source_signal_id FROM contacts WHERE id = v_contact) <> 'sig_ci_won' THEN
    RAISE EXCEPTION 'a contact''s source was overwritten';
  END IF;

  -- 8. A signal about somebody already here: source kept, signal influenced.
  INSERT INTO contacts (user_id, account_id, phone, name, email)
  VALUES (v_user_a, v_a, '+91 98765 43210', 'Known Person', 'Known@Client.example')
  RETURNING id INTO v_known;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_a, v_a, v_pipeline, v_stage, v_known, 'Open deal', 100, 'open') RETURNING id INTO v_open;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_a, v_a, v_pipeline, v_stage, v_known, 'Old win', 200, 'won') RETURNING id INTO v_won;

  v_lead := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_known', 'Known P.', 'known@client.EXAMPLE', NULL, 'Never Stored', NULL
  );
  IF (v_lead->>'contact_id')::uuid <> v_known OR v_lead->>'kind' <> 'influenced'
     OR (v_lead->>'created')::boolean THEN
    RAISE EXCEPTION 'a lead for an existing email was not linked as influenced: %', v_lead;
  END IF;
  SELECT * INTO v_contact_row FROM contacts WHERE id = v_known;
  IF v_contact_row.source_signal_id IS NOT NULL OR v_contact_row.source_channel IS NOT NULL
     OR v_contact_row.company IS NOT NULL OR v_contact_row.name <> 'Known Person' THEN
    RAISE EXCEPTION 'an existing contact was changed by a signal';
  END IF;
  IF (SELECT kind FROM deal_signals WHERE deal_id = v_open AND signal_id = 'sig_ci_known') IS DISTINCT FROM 'influenced' THEN
    RAISE EXCEPTION 'the existing contact''s open deal was not marked influenced';
  END IF;
  IF EXISTS (SELECT 1 FROM deal_signals WHERE deal_id = v_won) THEN
    RAISE EXCEPTION 'a deal that was already won was marked influenced';
  END IF;
  IF (SELECT source_signal_id FROM deals WHERE id = v_open) IS NOT NULL THEN
    RAISE EXCEPTION 'an influenced deal was given a source';
  END IF;

  -- The same person again, matched by phone this time.
  v_lead := signals_receive_lead(v_a, v_user_a, 'sig_ci_phone', 'K', NULL, '919876543210', NULL, NULL);
  IF (v_lead->>'contact_id')::uuid <> v_known OR v_lead->>'kind' <> 'influenced' THEN
    RAISE EXCEPTION 'a lead for an existing phone number was not linked: %', v_lead;
  END IF;

  -- A later deal with that contact is influenced, and has no source.
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_a, v_a, v_pipeline, v_stage, v_known, 'Later deal', 300, 'open') RETURNING id INTO v_later;
  SELECT string_agg(signal_id || ':' || kind, ',' ORDER BY signal_id) INTO v_kinds
  FROM deal_signals WHERE deal_id = v_later;
  IF v_kinds IS DISTINCT FROM 'sig_ci_known:influenced,sig_ci_phone:influenced'
     OR (SELECT source_signal_id FROM deals WHERE id = v_later) IS NOT NULL THEN
    RAISE EXCEPTION 'a later deal did not inherit the contact''s influence correctly: %', v_kinds;
  END IF;

  -- 9. Attach to deal: once per pair, never demotes the source, never
  --    reaches another account's deal.
  v_kind := signals_attach_deal(v_a, v_deal, 'sig_ci_extra');
  IF v_kind IS DISTINCT FROM 'influenced' THEN
    RAISE EXCEPTION 'attach did not link the signal as influenced: %', v_kind;
  END IF;
  PERFORM signals_attach_deal(v_a, v_deal, 'sig_ci_extra');
  SELECT count(*) INTO v_count FROM deal_signals WHERE deal_id = v_deal AND signal_id = 'sig_ci_extra';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'attach is not idempotent on (deal, signal)';
  END IF;
  IF signals_attach_deal(v_a, v_deal, 'sig_ci_won') IS DISTINCT FROM 'sourced' THEN
    RAISE EXCEPTION 'attach demoted the deal''s source to influenced';
  END IF;
  IF signals_attach_deal(v_b, v_deal, 'sig_ci_cross') IS NOT NULL
     OR EXISTS (SELECT 1 FROM deal_signals WHERE signal_id = 'sig_ci_cross') THEN
    RAISE EXCEPTION 'attach reached a deal in another account';
  END IF;
  IF signals_attach_deal(v_a, gen_random_uuid(), 'sig_ci_none') IS NOT NULL THEN
    RAISE EXCEPTION 'attach answered for a deal that does not exist';
  END IF;
  SELECT * INTO v_pulled FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p WHERE p.id = v_deal;
  IF v_pulled.signal_ids <> ARRAY['sig_ci_won', 'sig_ci_extra'] THEN
    RAISE EXCEPTION 'the pull does not list every linked signal: %', v_pulled.signal_ids;
  END IF;

  -- 10. A deal with no signal behaves exactly as before, and is not pulled.
  INSERT INTO contacts (user_id, account_id, phone, name)
  VALUES (v_user_a, v_a, '+1 415 555 0100', 'Plain Person') RETURNING id INTO v_contact;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_a, v_a, v_pipeline, v_stage, v_contact, 'Plain deal', 50, 'open') RETURNING id INTO v_later;
  IF (SELECT source_signal_id FROM deals WHERE id = v_later) IS NOT NULL
     OR EXISTS (SELECT 1 FROM deal_signals WHERE deal_id = v_later)
     OR EXISTS (SELECT 1 FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p WHERE p.id = v_later) THEN
    RAISE EXCEPTION 'a deal with no signal was touched by the integration';
  END IF;
  DELETE FROM deals WHERE id = v_later;
  IF EXISTS (SELECT 1 FROM deleted_deal_signals WHERE deal_id = v_later) THEN
    RAISE EXCEPTION 'deleting a deal with no signal left a row behind';
  END IF;

  -- 11. The pull belongs to one account.
  v_lead := signals_receive_lead(v_b, v_user_b, 'sig_ci_b', 'Other Tenant', NULL, NULL, NULL, NULL);
  v_b_contact := (v_lead->>'contact_id')::uuid;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_b, v_b, v_pipeline_b, v_stage_b, v_b_contact, 'B deal', 1, 'open') RETURNING id INTO v_b_deal;
  IF EXISTS (SELECT 1 FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p WHERE p.id = v_b_deal)
     OR NOT EXISTS (SELECT 1 FROM signals_deals_updated_since(v_b, v_started, NULL, NULL, 500) p WHERE p.id = v_b_deal) THEN
    RAISE EXCEPTION 'the pull crossed an account boundary';
  END IF;
  -- The same signal id in two accounts is two signals.
  v_lead := signals_receive_lead(v_b, v_user_b, 'sig_ci_won', 'Same Id', NULL, NULL, NULL, NULL);
  IF (v_lead->>'created')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'a signal id was treated as already seen in another account';
  END IF;

  -- 12. Paging returns every row once, oldest change first.
  SELECT array_agg(p.id), count(*) INTO v_page_one, v_count
  FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 2) p;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'the first page has % rows, expected 2', v_count;
  END IF;
  SELECT p.updated_at, p.id INTO v_last
  FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 2) p
  ORDER BY p.updated_at DESC, p.id DESC LIMIT 1;
  SELECT array_agg(p.id) INTO v_page_two
  FROM signals_deals_updated_since(v_a, v_started, v_last.updated_at, v_last.id, 500) p;
  IF v_page_one && v_page_two THEN
    RAISE EXCEPTION 'a deal appeared on two pages';
  END IF;
  SELECT count(*) INTO v_count FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500);
  IF cardinality(v_page_one) + cardinality(v_page_two) <> v_count THEN
    RAISE EXCEPTION 'paging lost or repeated rows';
  END IF;
  IF EXISTS (SELECT 1 FROM signals_deals_updated_since(v_a, clock_timestamp() + interval '1 minute', NULL, NULL, 500)) THEN
    RAISE EXCEPTION 'the pull returned rows from before "since"';
  END IF;

  -- 13. A deleted deal is still reported, so its outcome can be removed.
  DELETE FROM deals WHERE id = v_deal;
  SELECT * INTO v_pulled FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p WHERE p.id = v_deal;
  IF NOT FOUND OR NOT v_pulled.deleted OR v_pulled.source_signal_id <> 'sig_ci_won'
     OR v_pulled.signal_ids <> ARRAY['sig_ci_won', 'sig_ci_extra']
     OR v_pulled.status IS NOT NULL OR v_pulled.amount IS NOT NULL THEN
    RAISE EXCEPTION 'a deleted deal is not reported as deleted: %', row_to_json(v_pulled);
  END IF;
  -- Deleting a pipeline takes its deals with it; they are reported too.
  DELETE FROM pipelines WHERE id = v_pipeline;
  IF NOT EXISTS (
    SELECT 1 FROM signals_deals_updated_since(v_a, v_started, NULL, NULL, 500) p
    WHERE p.id = v_open AND p.deleted AND p.signal_ids @> ARRAY['sig_ci_known']
  ) THEN
    RAISE EXCEPTION 'a deal deleted with its pipeline is not reported';
  END IF;

  PERFORM set_config('ci.signals_b_deal', v_b_deal::text, true);
  PERFORM set_config('ci.signals_b_contact', v_b_contact::text, true);
END;
$$;

-- ------------------------------------------------------------
-- What a signed-in member can and cannot do from the browser.
-- ------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_b uuid := current_setting('ci.signals_account_b')::uuid;
  v_user_b uuid := 'b1000000-0000-4000-8000-000000000002';
  v_deal uuid := current_setting('ci.signals_b_deal')::uuid;
  v_contact uuid := current_setting('ci.signals_b_contact')::uuid;
  v_forged uuid;
  v_new_deal uuid;
  v_count integer;
BEGIN
  -- A member cannot rewrite a source.
  UPDATE deals SET source_signal_id = 'forged', title = 'edited by a member' WHERE id = v_deal;
  IF (SELECT source_signal_id FROM deals WHERE id = v_deal) <> 'sig_ci_b'
     OR (SELECT title FROM deals WHERE id = v_deal) <> 'edited by a member' THEN
    RAISE EXCEPTION 'a member changed a deal''s source, or an ordinary edit was blocked';
  END IF;
  UPDATE contacts SET source_signal_id = 'forged', name = 'Renamed' WHERE id = v_contact;
  IF (SELECT source_signal_id FROM contacts WHERE id = v_contact) <> 'sig_ci_b'
     OR (SELECT name FROM contacts WHERE id = v_contact) <> 'Renamed' THEN
    RAISE EXCEPTION 'a member changed a contact''s source, or an ordinary edit was blocked';
  END IF;

  -- A member cannot invent a source on a new contact, or set one later.
  INSERT INTO contacts (user_id, account_id, phone, name, source_signal_id, source_channel)
  VALUES (v_user_b, v_b, '+1 415 555 0199', 'Forged', 'forged', 'closer_signals')
  RETURNING id INTO v_forged;
  UPDATE contacts SET source_signal_id = 'forged-later' WHERE id = v_forged;
  IF (SELECT source_signal_id FROM contacts WHERE id = v_forged) IS NOT NULL
     OR (SELECT source_channel FROM contacts WHERE id = v_forged) IS NOT NULL THEN
    RAISE EXCEPTION 'a member set a signal source on a contact';
  END IF;

  -- A deal a member creates from the dashboard still follows the rule.
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status)
  VALUES (v_user_b, v_b, 'b2000000-0000-4000-8000-00000000000b', 'b3000000-0000-4000-8000-00000000000b',
          v_contact, 'Made in the dashboard', 5, 'open')
  RETURNING id INTO v_new_deal;
  IF (SELECT source_signal_id FROM deals WHERE id = v_new_deal) <> 'sig_ci_b' THEN
    RAISE EXCEPTION 'a deal created by a member did not copy the source from its contact';
  END IF;
  SELECT count(*) INTO v_count FROM deal_signals WHERE deal_id = v_new_deal AND kind = 'sourced';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'a member can not read the link on their own deal, or it is missing';
  END IF;
  INSERT INTO deals (user_id, account_id, pipeline_id, stage_id, contact_id, title, value, status, source_signal_id)
  VALUES (v_user_b, v_b, 'b2000000-0000-4000-8000-00000000000b', 'b3000000-0000-4000-8000-00000000000b',
          v_forged, 'Forged deal', 5, 'open', 'forged')
  RETURNING id INTO v_new_deal;
  IF (SELECT source_signal_id FROM deals WHERE id = v_new_deal) IS NOT NULL THEN
    RAISE EXCEPTION 'a member set a signal source on a deal';
  END IF;

  -- A member sees only their own account's links.
  IF EXISTS (SELECT 1 FROM deal_signals WHERE account_id <> v_b)
     OR EXISTS (SELECT 1 FROM contact_signals WHERE account_id <> v_b) THEN
    RAISE EXCEPTION 'a member read another account''s signal links';
  END IF;

  -- The link tables, the config and the server functions are closed.
  BEGIN
    INSERT INTO deal_signals (deal_id, signal_id, account_id, kind) VALUES (v_deal, 'forged', v_b, 'sourced');
    RAISE EXCEPTION 'a member inserted a deal_signals row';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM deal_signals WHERE deal_id = v_deal;
    RAISE EXCEPTION 'a member deleted deal_signals rows';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO contact_signals (account_id, signal_id, contact_id, kind) VALUES (v_b, 'forged', v_contact, 'sourced');
    RAISE EXCEPTION 'a member inserted a contact_signals row';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM signals_config;
    RAISE EXCEPTION 'a member read signals_config';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM deleted_deal_signals;
    RAISE EXCEPTION 'a member read deleted_deal_signals';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM signals_receive_lead(v_b, v_user_b, 'forged', 'x', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'a member called signals_receive_lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM signals_attach_deal(v_b, v_deal, 'forged');
    RAISE EXCEPTION 'a member called signals_attach_deal';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM signals_deals_updated_since(v_b, now() - interval '1 day', NULL, NULL, 10);
    RAISE EXCEPTION 'a member called signals_deals_updated_since';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;

RESET ROLE;

-- ------------------------------------------------------------
-- 077: lead.updated and lead.erased, as the service role sees them.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_a uuid := current_setting('ci.signals_account_a')::uuid;
  v_user_a uuid := 'a1000000-0000-4000-8000-000000000001';
  v_lead jsonb;
  v_result jsonb;
  v_contact uuid;
  v_worked uuid;
  v_known uuid;
  v_row contact_signals%ROWTYPE;
  v_referral jsonb;
BEGIN
  -- The outcome and score from lead.qualified are kept.
  v_lead := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_rescore', 'Rescored Person', NULL, '+1 555 0177', NULL,
    '{"source":"closer_signals","signal_id":"sig_ci_rescore"}'::jsonb, 'hot', 0.86
  );
  SELECT * INTO v_row FROM contact_signals
  WHERE account_id = v_a AND signal_id = 'sig_ci_rescore';
  IF v_row.outcome IS DISTINCT FROM 'hot' OR v_row.score IS DISTINCT FROM 0.860 THEN
    RAISE EXCEPTION 'lead.qualified did not keep its outcome and score: % %', v_row.outcome, v_row.score;
  END IF;

  -- A rescore is stored; an older one arriving late is not.
  v_result := signals_update_lead(v_a, 'sig_ci_rescore', 'warm', 0.64, '2027-01-19T09:00:00Z');
  IF (v_result ->> 'applied')::boolean IS NOT TRUE
     OR (v_result ->> 'contact_id')::uuid IS DISTINCT FROM (v_lead ->> 'contact_id')::uuid THEN
    RAISE EXCEPTION 'lead.updated was not applied: %', v_result;
  END IF;
  v_result := signals_update_lead(v_a, 'sig_ci_rescore', 'hot', 0.99, '2027-01-18T09:00:00Z');
  SELECT * INTO v_row FROM contact_signals
  WHERE account_id = v_a AND signal_id = 'sig_ci_rescore';
  IF (v_result ->> 'applied')::boolean OR v_row.outcome <> 'warm' OR v_row.score <> 0.640 THEN
    RAISE EXCEPTION 'an older rescore rolled the outcome back: % %', v_row.outcome, v_row.score;
  END IF;

  v_result := signals_update_lead(v_a, 'sig_ci_never_filed', 'warm', 0.5, now());
  IF (v_result ->> 'found')::boolean OR v_result ->> 'contact_id' IS NOT NULL THEN
    RAISE EXCEPTION 'lead.updated for an unknown signal found something: %', v_result;
  END IF;

  -- Erasing a contact the signal created, that nobody worked with,
  -- deletes it.
  v_contact := ((v_lead) ->> 'contact_id')::uuid;
  v_result := signals_erase_lead(v_a, 'sig_ci_rescore');
  IF v_result ->> 'action' <> 'deleted'
     OR EXISTS (SELECT 1 FROM contacts WHERE id = v_contact) THEN
    RAISE EXCEPTION 'an untouched signal contact was not deleted: %', v_result;
  END IF;

  -- And the same signal cannot bring it back.
  v_result := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_rescore', 'Rescored Person', NULL, '+1 555 0177', NULL, NULL
  );
  IF (v_result ->> 'erased')::boolean IS NOT TRUE
     OR EXISTS (SELECT 1 FROM contacts WHERE account_id = v_a AND phone_normalized = '15550177') THEN
    RAISE EXCEPTION 'an erased signal was filed again: %', v_result;
  END IF;

  -- A contact the team has worked with is kept, without the post.
  v_lead := signals_receive_lead(
    v_a, v_user_a, 'sig_ci_worked', 'Worked Person', NULL, '+1 555 0178', NULL,
    '{"source":"closer_signals","signal_id":"sig_ci_worked","snippet":"a post"}'::jsonb
  );
  v_worked := (v_lead ->> 'contact_id')::uuid;
  INSERT INTO contact_notes (contact_id, user_id, account_id, note_text)
  VALUES (v_worked, v_user_a, v_a, 'Called them');
  v_result := signals_erase_lead(v_a, 'sig_ci_worked');
  SELECT referral_source INTO v_referral FROM contacts WHERE id = v_worked;
  IF v_result ->> 'action' <> 'redacted'
     OR NOT EXISTS (SELECT 1 FROM contacts WHERE id = v_worked)
     OR v_referral IS NOT NULL THEN
    RAISE EXCEPTION 'a worked contact was not redacted: % %', v_result, v_referral;
  END IF;
  IF (SELECT source_signal_id FROM contacts WHERE id = v_worked) IS DISTINCT FROM 'sig_ci_worked' THEN
    RAISE EXCEPTION 'erasing removed the source signal id, which attribution needs';
  END IF;

  -- A contact that existed before the signal is not touched.
  INSERT INTO contacts (user_id, account_id, phone, name)
  VALUES (v_user_a, v_a, '+1 555 0179', 'Known Before')
  RETURNING id INTO v_known;
  PERFORM signals_receive_lead(
    v_a, v_user_a, 'sig_ci_known', 'Known Before', NULL, '+1 555 0179', NULL, NULL
  );
  v_result := signals_erase_lead(v_a, 'sig_ci_known');
  IF v_result ->> 'action' <> 'kept'
     OR NOT EXISTS (SELECT 1 FROM contacts WHERE id = v_known) THEN
    RAISE EXCEPTION 'erasing changed a contact that existed before the signal: %', v_result;
  END IF;

  -- A signal never filed is tombstoned all the same.
  v_result := signals_erase_lead(v_a, 'sig_ci_never_seen');
  IF v_result ->> 'action' <> 'unknown'
     OR NOT EXISTS (SELECT 1 FROM erased_signals WHERE account_id = v_a AND signal_id = 'sig_ci_never_seen') THEN
    RAISE EXCEPTION 'an unknown signal was not recorded as erased: %', v_result;
  END IF;
END;
$$;

-- Members cannot call the 077 functions or read the tombstones.
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM signals_update_lead(gen_random_uuid(), 'forged', 'hot', 1, now());
    RAISE EXCEPTION 'a member called signals_update_lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM signals_erase_lead(gen_random_uuid(), 'forged');
    RAISE EXCEPTION 'a member called signals_erase_lead';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM erased_signals;
    RAISE EXCEPTION 'a member read erased_signals';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;

-- ------------------------------------------------------------
-- Deleting an account that has signal deals must still work.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_b uuid := current_setting('ci.signals_account_b')::uuid;
BEGIN
  -- A row left by an earlier deleted deal goes with the account too.
  INSERT INTO deleted_deal_signals (deal_id, account_id, source_signal_id, signal_ids)
  VALUES (gen_random_uuid(), v_b, 'sig_ci_b', ARRAY['sig_ci_b']);
  DELETE FROM accounts WHERE id = v_b;
  IF EXISTS (SELECT 1 FROM deals WHERE account_id = v_b)
     OR EXISTS (SELECT 1 FROM deleted_deal_signals WHERE account_id = v_b) THEN
    RAISE EXCEPTION 'deleting an account left signal rows behind';
  END IF;
END;
$$;

ROLLBACK;

# Closer Signals

Closer Signals is a separate service. It finds public posts that show
buying intent, qualifies them, and sends the qualified ones to Closer
with a **signal id**. Closer stores that id on the contact and copies it
to the contact's deals, so revenue can be traced back to the signal.

The integration is **optional and per account**. An account that has not
turned it on has no inbound route, issues no token, and behaves exactly
as it did before. Nothing here throws when it is not configured.

## Turning it on

There is no settings screen yet. An owner or admin calls the dashboard
route with their session:

```
POST /api/account/signals      → turn on, or rotate the webhook secret
GET  /api/account/signals      → status (never the secret)
DELETE /api/account/signals    → turn off
```

`POST` answers once with everything Signals needs for this account:

| Field           | Use in Closer Signals                                  |
| --------------- | ------------------------------------------------------ |
| `webhookPath`   | The tenant's webhook URL is `<closer-url>` + this path |
| `webhookSecret` | The HMAC key. **Shown once.** `POST` again to rotate   |
| `issuer`        | The tenant's issuer (`iss` of this account's tokens)   |
| `publicKey`     | The key that verifies those tokens                     |

Set `SIGNALS_URL` on the deployment to the address of Closer Signals.
Without it nobody can open Signals from Closer; the inbound routes and
the pull still work.

## What Signals sends

Every request carries `X-Signature`: the hex HMAC-SHA256 of the raw
body, keyed by the account's webhook secret.

### `POST /api/signals/{connection_id}/events`

`lead.qualified` files the lead and answers
`200 { "contact_id": "…", "company_id": null }`.

- **New person** — a contact is created with `source_signal_id` set to
  the signal's `id` and `source_channel` set to `closer_signals`. The
  post's link and text are kept on the contact's referral source.
- **Somebody already here** — matched on `extracted.phone`, else on
  `extracted.email` (exact, case-insensitive). The contact is not
  changed and keeps its own source. The signal is recorded as
  **influenced**, on the contact and on its open deals.
- **The same signal again** — the same answer, and nothing is written.
- **Any other event** (`lead.updated`, `lead.erased`) — answered with
  `200 { "ignored": true }`. Not handled yet.

`company_id` is always `null`: a company is a text field on the contact
in Closer, not a record of its own.

A lead with no phone number is stored with an empty phone. That contact
cannot be messaged on WhatsApp until somebody adds a number.

### `POST /api/deals/{deal_id}/signals`

Body `{ "signal_id": "…", "kind": "influenced" }`. Links a signal to an
existing deal. Idempotent on the pair. Answers
`200 { "deal_id", "signal_id", "kind" }`, where `kind` is `sourced` if
that signal is already the deal's source.

### Errors

| Status | Meaning                                                               |
| ------ | --------------------------------------------------------------------- |
| 401    | Unknown connection or deal, Signals not turned on, or a bad signature |
| 400    | The body is not JSON, or a required field is missing                  |
| 429    | More than 120 requests a minute for one connection                    |

## What Signals reads

`GET /api/v1/signals/deals?since=<ISO time>` with an API key that has
the `signals:read` scope ([public API](./public-api.md)). It returns
every deal that carries a signal and changed at or after `since`, oldest
change first:

```json
{
  "id": "…",
  "stage": "Proposal",
  "status": "won",
  "amount": 12000,
  "currency": "INR",
  "closed_at": "…",
  "updated_at": "…",
  "deleted": false,
  "source_signal_id": "sig_…",
  "signal_ids": ["sig_…", "sig_…"]
}
```

`stage` is the pipeline stage's name. `status` is `open`, `won` or
`lost`. A deleted deal is returned with `deleted: true` and `null` for
stage, status, amount, currency and closed date. Deals with no signal
are never returned. Page with `limit` (default 100, at most 200) and
`cursor`.

## Opening Signals from Closer

`POST /api/signals/token` (signed-in member) answers
`{ "configured": true, "token", "url", "expiresAt" }`. The token is a
five-minute JWT signed with the account's Ed25519 key:

| Claim           | Value                                        |
| --------------- | -------------------------------------------- |
| `iss`           | `urn:closer:account:<account id>`            |
| `aud`           | `closer-signals`                             |
| `sub`           | The Closer user id                           |
| `role`          | `admin` for an owner or admin, else `member` |
| `iat`, `exp`    | Issued at, and five minutes later            |
| `email`, `name` | When known                                   |

When Signals is not set up the answer is `{ "configured": false }`.

## The attribution rules

They are database triggers (migration `076_signals_attribution.sql`),
because deals are written from the dashboard, automations and the API
alike, and a rule in one of those would be skipped by the others.

1. **First touch, never overwritten.** `source_signal_id` is set when a
   record is created from a signal. No later write changes it.
2. **A new deal copies the source from its contact**, and gets a
   `sourced` row in `deal_signals`.
3. **A signal about an existing contact is influenced.** It lands on
   that contact's open deals and follows the contact onto later deals.
4. **A member cannot set or change a source.** Only the server
   functions can.
5. **A deleted deal leaves a row** in `deleted_deal_signals`, which the
   pull reports once as `deleted: true`.

`supabase/ci/signals-attribution-checks.sql` runs every one of these
against a real database in CI. Change a rule and its check together:
these are the checks that protect revenue numbers.

## Contract fixtures

[`docs/signals-contract/`](./signals-contract/README.md) holds example
bodies for each route. The signals service tests against the same files.

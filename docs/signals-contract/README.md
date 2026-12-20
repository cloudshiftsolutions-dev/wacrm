# Closer Signals contract fixtures

Closer and the Closer Signals service test against these files. Change
a file here and in the signals service in the same change.

| File                                | Route                                                         |
| ----------------------------------- | ------------------------------------------------------------- |
| `lead-qualified.request.json`       | `POST /api/signals/{connection_id}/events`, signed            |
| `lead-qualified.response.json`      | its `200` answer                                              |
| `lead-updated.request.json`         | `POST /api/signals/{connection_id}/events`, signed            |
| `lead-updated.response.json`        | its `200` answer                                              |
| `lead-erased.request.json`          | `POST /api/signals/{connection_id}/events`, signed            |
| `lead-erased.response.json`         | its `200` answer                                              |
| `attach-to-deal.request.json`       | `POST /api/deals/{deal_id}/signals`, signed                   |
| `attach-to-deal.response.json`      | its `200` answer                                              |
| `deals-updated-since.response.json` | `GET /api/v1/signals/deals?since=<ISO time>`, with an API key |

"Signed" means the `X-Signature` header is the hex HMAC-SHA256 of the
raw request body, keyed by the account's webhook secret. A `sha256=`
prefix is accepted.

The rules behind these shapes are in [`docs/signals.md`](../signals.md).
`src/lib/signals/contract.test.ts` checks every file here against the
code that reads or writes it.

# Closer and Genesis

Genesis (the WhatsApp sales agent and order system) is a separate product with
its own app. Closer has no Genesis screens. The two are linked only through the
endpoints below, and a company that does not use Genesis sets none of this.

## Settings

| Setting | What it is |
| --- | --- |
| `GENESIS_API_URL` | Address of the Genesis API, no trailing slash. |
| `GENESIS_SSO_SECRET` | Secret shared with Genesis (its `CRM_SSO_SECRET`), 32 or more characters. |
| `GENESIS_APP_URL` | Address of the Genesis app. Several may be listed, separated by commas. |
| `ENCRYPTION_KEY` | Already required by Closer; it also protects the Genesis session cookie. |

All are read at runtime by the server, so a restart is enough.

## One login: "Sign in with Closer"

Staff use their Closer email and password for both products.

1. The Genesis app sends the browser to
   `/api/genesis/sso?return=<its login page>`.
2. Someone not signed in to Closer signs in first and is brought back.
3. Closer sends the browser back to that page with a one-minute, single-use
   note in the URL fragment (`#closer_note=...`). The Genesis app exchanges it
   with Genesis (`POST /oms/auth/crm`) for its own session.

- The note is only sent to an address listed in `GENESIS_APP_URL`. Any other
  `return` gets a 400 and no redirect.
- Only a confirmed Closer email is vouched for. Otherwise the browser goes
  back with `#closer_error=email_unconfirmed`; with no secret set,
  `#closer_error=not_configured`.
- Genesis signs in the staff account with the same email. If there is none,
  the Genesis app says so; an admin adds the person in its Staff page.
- The note also carries the person's name, their Closer role, the Closer
  account id and, for an account on the WhatsApp gateway, its gateway session.
  With auto-create switched on in Genesis, an owner or admin of the account
  whose gateway session is the Genesis shop's own gets a staff account on
  first sign-in. The session is what ties the two together: every Closer user
  owns an account of their own, so the role alone grants nothing.

## Who answers a chat

Both products answer the same WhatsApp number. With Genesis's enquiry routing
on, each chat belongs to Closer (its AI and the team) or to the Genesis agent.

- **Switch in the inbox.** Every chat header has a Closer or Genesis switch.
  Choosing Genesis also pauses Closer's own AI on that chat; choosing Closer
  resumes it unless a teammate is assigned. It appears only when Genesis is
  set up and the person's Genesis role may manage chats. The browser calls
  `/api/genesis/...` on Closer, which adds the person's Genesis token (kept in
  an encrypted, httpOnly cookie) and forwards the request.
- **Closer's AI asks first.** Before each automatic reply, Closer asks Genesis
  who has the chat (`GET /crm/chat-owner`, signed with the shared secret) and
  stays silent when Genesis has it. Genesis answers once its own turn on that
  message has finished, so the reply can take a few seconds longer. If
  Genesis cannot be reached, is slow, has routing off or lacks the route,
  Closer's AI replies as usual. Replies typed by a person are never held back.

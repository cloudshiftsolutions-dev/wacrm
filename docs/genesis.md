# Genesis screens

The **Genesis** item in the sidebar shows the WhatsApp sales agent's orders,
paused chats, catalogue, channels and staff. The data lives in Genesis; this
app only displays it and passes changes on.

## Connect

1. Set `GENESIS_API_URL` to the address of the Genesis API, without a trailing
   slash. It is read at runtime by the server, so a restart is enough.
2. Make sure `ENCRYPTION_KEY` is set. It also protects the Genesis session.
3. Open **Genesis** and sign in with a Genesis staff account. It is separate
   from the CRM login, and its role decides what each person can see and change.

Without `GENESIS_API_URL` the page says it is not connected. Nothing else in
the CRM changes.

## How it works

- The browser calls `/api/genesis/...` on this app. The server checks the CRM
  session, adds the Genesis token and forwards the request to `/oms/...`.
- The token is kept in an encrypted, httpOnly cookie tied to the CRM user, so
  page scripts cannot read it and the next person to sign in does not get it.
- Sign-in endpoints are not reachable through the forwarding route.

The sender details on the 4×6 packing label are typed in the print dialog and
remembered on that device, separately for each business.

## Who answers a chat

When Genesis has enquiry routing, each chat belongs to the CRM or to Genesis.
The inbox header shows a **CRM / Genesis** switch on every chat, and so does
the open chat under **Genesis → Paused chats**. Choosing Genesis also pauses
the CRM's own AI on that chat; choosing CRM resumes it unless a teammate is
assigned. The switch only appears when Genesis is connected, your Genesis role
may manage chats, and the Genesis API has the `/oms/chats/owner` routes.

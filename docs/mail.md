# Praxis Mail

The standalone **Correio** view lists approved IMAP or JMAP connections,
folders and messages. It is read-only. Opening a message does not mark it as
read, load remote images, or render provider HTML. Images and downloadable
attachments remain in the original provider. Messages are read on demand and
are not copied into D1, R2, browser storage, or the application records.

A Praxis account can have **five connected addresses total**, across both
protocols. An operator configures which addresses and credentials are allowed.
The browser cannot add addresses, supply credentials or select a provider host.
Connections are assigned to the Praxis account ID from the authenticated
session. The operator can obtain that ID from the account's existing `/api/praxis/v1/me`
endpoint. The contact email in **Meu perfil** is independent of mail access.

## Run and deploy

The gateway runs on Node.js 22 or newer. Start it with `npm run mail:start`
after `npm ci --omit=dev`. It listens on the runtime's $PORT (8080 by default).
Use a service with an HTTPS ingress and outbound TCP 993 for IMAP. The
operator must approve the provider hosts and restrict network access at the
service level when available. Set these gateway variables:

- `PRAXIS_MAIL_GATEWAY_TOKEN`: a high-entropy shared secret of at least 32 characters.
- `PRAXIS_MAIL_ACCOUNTS`: a JSON object keyed by Praxis account ID.
- Each `secretBinding`: a secret environment variable with the provider's
  JMAP bearer token or IMAP app password. Set `oauth:true` for an already-issued
  IMAP OAuth access token. This phase does not enroll OAuth clients or refresh
  provider credentials.

Synthetic configuration:

```json
{
  "acct_owner": [
    {"id":"work","address":"work@example.test","protocol":"imap","host":"imap.example.test","secretBinding":"MAIL_WORK"},
    {"id":"hello","address":"hello@example.test","protocol":"jmap","sessionUrl":"https://mail.example.test/.well-known/jmap","secretBinding":"MAIL_HELLO"}
  ]
}
```

IMAP uses certificate-verified implicit TLS on port 993 and opens folders
read-only. If the provider uses a different login identifier, set `login`
for that connection. JMAP requires a Mail-capable primary account. By default
the Session and API URLs must use the same HTTPS origin. When the provider
serves them on different hosts, set `apiOrigin` to the approved API origin.
Use a dedicated read-only provider credential when possible.

Set `PRAXIS_MAIL_GATEWAY_URL` to the HTTPS gateway endpoint ending in
`/v1/mail`, mirror `PRAXIS_MAIL_GATEWAY_TOKEN` as a Pages secret, and set
`PRAXIS_MAIL_ENABLED=true` on the standalone Pages deployment. Deploy and
verify one operator-approved connection with an authorized Praxis account.
Repeat with a second account to check isolation. No Mail-specific database
migration is needed. Disable the Pages flag to take Mail offline.

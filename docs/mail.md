# Praxis Mail

The standalone **Correio** view lists approved IMAP or JMAP connections,
folders and messages. This first view is read-only; the standalone webmail
described below also writes. Opening a message does not mark it as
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

Bind the Worker as `PRAXIS_MAIL_GATEWAY` or set `PRAXIS_MAIL_GATEWAY_URL`
to the Node gateway HTTPS endpoint ending in `/v1/mail`. Mirror
`PRAXIS_MAIL_GATEWAY_TOKEN` as a Pages secret and set
`PRAXIS_MAIL_ENABLED=true` on the standalone Pages deployment. Deploy and
verify one operator-approved connection with an authorized Praxis account.
Repeat with a second account to check isolation. No Mail-specific database
migration is needed. Disable the Pages flag to take Mail offline.

## Standalone webmail

The standalone page lives at `/webmail`. The previous `/?view=mail` entry
redirects to it. The self-service API lives under `/api/praxis-mail/v2`.
Legacy operator-configured IMAP/JMAP reads remain available through v1.

Webmail keeps up to ten mailboxes per Praxis account by default;
`PRAXIS_WEBMAIL_MAX_ACCOUNTS` accepts 5 to 20. With two or more, **All inboxes**
merges the newest page of each inbox and names any account that could not be
read. While the tab is visible the list refreshes every two minutes and on
return to the tab.

Each account has its own color, and its nickname can be changed under
**Accounts**. Actions and folders have their own color and icon. Lists show the arrival time (with the day for
older messages), pinned messages first. Messages can be selected, archived,
moved, deleted, marked as read or unread, starred, pinned and reported as spam;
**Reply all**, search in the current folder (in every inbox under **All
inboxes**, latest 50 matches per folder) and unread/starred filters are
available. Every action is an explicit click.

- Archive, spam and trash use the provider's special folder, creating it when
  it is missing. Spam also sets `$Junk`; "Not spam" sets `$NotJunk` and returns
  the message to the inbox. Praxis has no filter of its own: filtering is the
  provider's, and suspected messages stay in its spam folder.
- Permanent deletion is offered only in the trash and spam folders, asks for
  confirmation, and requires the server's `UIDPLUS` capability.
- Pins are the `$Pinned` IMAP keyword, so they follow the account. A server
  that refuses custom keywords reports that pinning is unavailable.
- Scheduled sending is not implemented.

Lists and opened messages are kept only in the page's memory, to make switching
back immediate, and are discarded after any change and when the page is left.
The Worker gateway declares a placement hint near Purelymail's IMAP server to
shorten the round trips; publish the gateway again after changing it.

Webmail supports Gmail with an app password and approved IMAP/SMTP pairs under
the custom provider, which starts with Purelymail's servers prefilled; other
pairs, including Fastmail, are entered manually. iCloud Mail is offered with an
app-specific password; it sends through STARTTLS on port 587. For Apple-owned
addresses, IMAP defaults to the local part and may be overridden with the full
address; SMTP defaults to the full address. The preset is normalized to the
existing custom provider storage type, avoiding a mailbox-table migration. Connect a mailbox
with the provider's app password and verify both transports before saving.
Outlook is present in the catalog with onboarding disabled.
Administrators can allow another pair, such as the user's Atomic provider
settings, with `PRAXIS_MAIL_CUSTOM_PAIRS` on the gateway, as a comma-separated
list of `imap.provider.tld:smtp.provider.tld` pairs. The gateway checks all
DNS answers and verifies TLS for the provider hostname. The Node gateway
pins a public address. The Worker uses the approved hostname through
Cloudflare's public TCP proxy. The provider may require a separate SMTP app password.

Apply `migrations/0010_webmail.sql` to the same isolated Praxis D1 used by
the standalone site. The migration creates storage under the
`praxis_webmail_*` namespace and can run alongside legacy mail tables. Configure `PRAXIS_WEBMAIL_KEY` as a separate 32-byte
hexadecimal secret in Pages. The key is required to recover stored mailbox
credentials. Keep it in the deployment secret manager. Configure the private
Worker service binding or the Node gateway URL, and set the same
`PRAXIS_MAIL_GATEWAY_TOKEN` secret on Pages and the gateway.
Set `PRAXIS_WEBMAIL_ENABLED=true` after confirming that
the gateway is reachable. A setup that uses v2 alone may leave the legacy
`PRAXIS_MAIL_ACCOUNTS` and `PRAXIS_MAIL_ENABLED` unset.

The gateway can run as Node.js or as a Cloudflare Worker using
`web/mail/wrangler.toml`. The Worker uses implicit TLS (IMAP 993 and SMTP
465), except for iCloud submission, which upgrades with STARTTLS on 587. The Node.js gateway also supports mandatory STARTTLS (143 and 587).
The Worker configuration leaves its default public and preview URLs disabled.
Connect the Pages backend directly through a Workers service binding. For a
Node host, use an HTTPS endpoint and verify outbound access to the provider's ports before enabling
the feature.

Mailbox credentials are encrypted in D1 using AES-256-GCM. The account and
mailbox IDs are authenticated with each encrypted record, and the key stays in
the Pages secret store. The gateway requires authenticated, certificate-verified
TLS. The provider and the recipient's mail service can still read ordinary
email. Praxis does not provide end-to-end encryption for those messages.

Messages and file contents are read on demand from the provider. The reader
renders a limited set of HTML elements, styles and links. Embedded images use
the same authorized mailbox, folder validity and message ID as downloads.
Only signature-checked PNG, JPEG, GIF and WebP files up to 2 MiB can be shown
inline. Other files are served as opaque downloads from messages up to 8 MiB.
HTTPS images from other hosts load when a message opens, except in the Junk
folder, where they wait for a choice in each message. The browser contacts the
image host directly without a referrer, so the sender can learn that the
message was opened. Formatted mail follows the dark theme: pale backgrounds and dull text colors
are replaced, colored buttons and highlights are kept with readable text, and a
button shows the sender's original colors on a white page.

A message accepts up to 20 recipients across To, Cc and Bcc; Bcc addresses are
only in the SMTP envelope, so the Sent copy does not list them. The sender name
and an image signature (resized to 480 px, up to 200 KB; a GIF keeps its frames, up to 2 MiB, and is only displayed at 480 px) are saved in the
browser for each mailbox. Forwarding refetches the attachments that fit the
limits and names the ones left out. These sends use the `send-v2` action, which
a gateway that has not been published again rejects instead of dropping fields.

The composer supports plain text, a Markdown subset, a constrained HTML editor,
inline images and up to eight files (2 MiB each, 3 MiB total). Markdown is
converted in the browser and passes the same HTML allowlist. After a send, a
receipt shows that the SMTP server accepted the message, which is not proof of
delivery, and whether the Sent copy was confirmed. A gateway published before
rich messages rejects Markdown, HTML and attachments; publish it again from
the repository root after `npm ci`, with `npx --yes wrangler@4.134.0 deploy --config web/mail/wrangler.toml --keep-vars`.
Run the same command with `--dry-run` first and verify the current gateway's
private service binding and secret names are preserved. It shows the sanitized message and
file list before the person confirms the recipient and sends. HTML messages
include a plain-text alternative. Files and drafts for this flow are not
persisted by Praxis. Deploy the private Mail gateway before Pages so the
gateway can accept the new rich-message action. The app reserves the
request ID before contacting SMTP and does not retry when delivery is
uncertain. A message accepted by SMTP can have a separate failure to save
its Sent copy. Disconnecting removes the saved connection and credentials,
and leaves the provider mailbox intact.

Test first with a dedicated mailbox. Verify successful authentication, a
message addressed to that mailbox, the copy in Sent where applicable, and
isolation from a second Praxis account. To take v2 offline, disable
`PRAXIS_WEBMAIL_ENABLED`.

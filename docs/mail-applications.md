# Link a recruiter reply to an application

Open a message in Webmail and choose **Link to application**. Search by application number, company or role. Praxis ranks up to three matches using the sender domain and subject. The reasons appear next to each suggestion. Select the correct application yourself and confirm. A message can have one live link. Use **Unlink** and confirm before choosing another application.

The reader can display a possible reply when the message matches an application and the subject contains one recognized signal. Automatic replies, newsletters and conflicting signals suppress suggestions. A label is a hint. It has no effect on your application or the inbox. See the [approved expressions and translations](mail-applications/design.md).

## Record a reply

For an active application choose **Record reply**. Check the employer, role and number. Choose **Keep status** to add history alone, or select a status. A star marks a suggested option. Check the old and new values, then confirm. The timestamp records when you confirmed. No submission date is inferred. You can record one event per live link. Closed applications accept links for reference only.

Application detail lists short references and shows recorded replies on the timeline. Unlinking removes the association and preserves the event. Linking again creates a new association, so check history before adding another event. If a mailbox has been disconnected, remove its unavailable reference from application detail. A message without a usable Message-ID cannot be linked. Use the application’s manual workflow instead.

If the server refuses a change, your choice stays in the dialog. After a conflict or lost connection, reopen the message and check the application before trying again.

## Prepare a response

Choose **Draft reply**, a language and a template. For proposed times, enter both dates and times in the displayed local time zone. To add material from Knowledge, preview and check individual entries. The existing search returns at most 100 entries. Review the recipient, subject and editable text in Compose. Sending still requires a separate review and confirmation. After an uncertain outcome, check the sent folder before deciding what to do. Writing or sending a reply never changes an application.

## Operator notes

The feature defaults to off. After review and a separate release decision, apply [migration 0015](../migrations/0015_mail_application_links.sql) after the accounts, applications and Webmail migrations. Keep the existing standalone production host, branch, Access, D1, Webmail key and gateway configuration. Both PRAXIS_WEBMAIL_ENABLED and PRAXIS_MAIL_LINKS_ENABLED must be the literal string `true`. Only active owners and members can use the endpoints. Remove the links flag to disable the controls and endpoints. Preserve the table and confirmed history on rollback.

The client computes a SHA-256 digest of the versioned mailbox and Message-ID tuple. This is a pseudonymous user annotation, not proof of delivery. A reused Message-ID within a mailbox can collide. The link table stores only that digest, identifiers, revision and optional confirmed event id. The feature does not persist sender, subject, received time, body, filenames, attachments, quotes, classifications or drafts. The ordinary Webmail reader and send path continue to handle message data as before.

The [API and interaction design](mail-applications/design.md) describes the guards and endpoints. Run the [verification steps](mail-applications/audit/MA.md) with synthetic accounts before any release.

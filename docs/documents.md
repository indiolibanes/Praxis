# Private document archive

The standalone Praxis Documents view stores original files of any type (up to 30 MB each, 30,000,000 bytes), with filename, category, status and upload date. It uses the existing private Praxis R2 resume binding (`PRAXIS_RADAR_RESUMES`) under the separate `documents/<account-id>/` prefix. A configured private bucket is required; missing binding fails closed. Do not enable public access on that bucket. There is no change to the Share interface or existing personal radar resume key.

The verified Access account selects the prefix, never a client input. Only active owner/member accounts may use the endpoints. Upload and deletion remain subject to the existing origin checks and quotas. Downloads are attachments with no caching. A user chooses whether a document was prepared, sent or archived; upload does not imply a submitted application.

After verified deployment, sign in to the standalone site and upload original document files via Documents. Keep personal documents outside the repository and test fixtures. The list can be searched and paginated. No content extraction or full-text indexing is performed.

## Folders

Each document gets a folder from its category and extension: `Currículos` and `Cartas` for text documents in those categories, otherwise `Imagens`, `Áudio e vídeo`, `Compactados`, `Planilhas`, `Apresentações`, `Textos` or `Outros`. On the Drive backend Praxis creates these subfolders inside the archive as needed; documents already at the root stay there. The mirror also lists files in the archive's direct subfolders. Downloads are always served as attachments with `nosniff`, whatever the type.

## Optional owner Google Drive archive

For a single-owner installation without R2, set `PRAXIS_DOCUMENTS_BACKEND=drive` on the production Pages project. Documents uploaded through the existing batch form are stored directly in the owner's dedicated Drive folder. List and download use the same archive API; removal moves the original to Drive Trash. The private R2 backend remains the default and continues to serve members. This is an explicit choice of backend, not mirroring or migration. Before enabling on an installation with existing R2 documents, inventory and migrate separately; disabling the switch makes the R2 archive visible again.

Use a separate Google OAuth client for Praxis with only the `https://www.googleapis.com/auth/drive.file` scope and offline access. Do not reuse the RHEA, Olympus, or personal vault credentials. In the authorized Google account, create a new private My Drive folder using this same OAuth client through Drive API `files.create`, with `mimeType: application/vnd.google-apps.folder` and `appProperties: {praxisArchive: "v1"}`. Suggested folder name: `Praxis - Documents`. Do not share it. The API refuses folders not owned by the credential's account, shared folders, and folders lacking the application marker.

Set `PRAXIS_DRIVE_FOLDER_ID` and `PRAXIS_DRIVE_CLIENT_ID` as production configuration, and `PRAXIS_DRIVE_CLIENT_SECRET` and `PRAXIS_DRIVE_REFRESH_TOKEN` as secret bindings. Keep all real configuration outside source control. Test the OAuth grant and confirm token persistence with the Google account before enabling the backend. The refresh token is used server-side only; no credentials are returned to the browser. A revoked credential, invalid folder, missing configuration, or provider failure returns the existing storage-unavailable error. No automatic copying from the ChatGPT Library or third-party ATS occurs: upload originals to the Praxis Documents endpoint as usual.

Verify with a synthetic PDF first: upload, list, download and compare the bytes, then move it to Trash; verify the file lives in the dedicated private folder. Verify an invited member cannot see the owner's Drive archive. Existing origin and Access account checks apply. The owner may revoke the dedicated OAuth grant at Google without affecting other Praxis features.


## Remote MCP archive

After validating the production Drive configuration, deploy the tested Praxis MCP version with the **same dedicated Praxis** Drive client, refresh token and private folder configuration on that Worker. Set `PRAXIS_DOCUMENTS_BACKEND=drive` and `PRAXIS_MCP_DOCUMENTS=true` only when configuration is confirmed. This does not change Pages configuration. Do not share credentials with another application or log originals.

The owner may grant the distinct `praxis:documents:write` scope with an unchecked-by-default consent checkbox. Existing grants do not automatically gain this capability. Reconnect or request incremental consent if needed. The `praxis_archive_document` tool takes the actual base64-encoded file bytes, original filename, category, status and SHA-256 of the bytes; it returns document metadata and checksum only. It does not fetch URLs, access ChatGPT Library autonomously, delete documents, or change application status. The caller must supply original bytes. Verify the receipt by listing and downloading the same file in the Documents view. A 5 MiB raw file limit applies. Calls larger than the usual 160 KiB limit are permitted only for a configured owner with the document-specific grant and a single archive call. Do not retry an ambiguous failure without checking the archive first; creation is not idempotent.

`praxis_save_resume` is the everyday path: it takes the resume or cover letter as text (headings and bullets), builds the DOCX on the Worker and archives it as a draft under the same grant, confirmation and rate limit. The caller does not need to transfer file bytes.

`praxis_list_documents` returns the archive's metadata (never file contents) under the same owner-only grant, so a client can confirm an upload or check before retrying. Category and status filters apply to each page of up to 100 documents.

## Dedicated Google authorization setup

In a new Google Cloud project for Praxis, enable the Google Drive API and
configure Google Auth Platform (Branding, Audience and Data Access). Request
only `https://www.googleapis.com/auth/drive.file`. A personal Google account
uses an External audience; a test user must be explicitly allowed while the
app is in Testing. For ongoing use, publish the consent configuration as
appropriate for the account and Google's requirements: External apps in Testing
receive seven-day refresh tokens for Drive access.

Create a dedicated Web application OAuth client. A supported manual setup uses
the [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground)
with the exact redirect URI `https://developers.google.com/oauthplayground`.
In its settings, select server-side, offline access, consent prompt, and
**Use your own OAuth credentials**. Use this new project's client ID and
secret, authorize only the scope above in the intended Google account,
and exchange the authorization code for tokens. Do not use the Playground's
default client. Keep the refresh token and secret out of messages, command-line
arguments, source control and logs.

Using the same authorization, make a POST request with JSON content to
`https://www.googleapis.com/drive/v3/files?fields=id,mimeType,ownedByMe,shared,trashed,appProperties`:

```json
{
  "name": "Praxis - Documents",
  "mimeType": "application/vnd.google-apps.folder",
  "appProperties": {"praxisArchive": "v1"}
}
```

The response must contain the new ID, the folder MIME type, `ownedByMe: true`,
`shared: false`, `trashed: false`, and the exact marker. Do not use a folder
created manually in Drive or in another OAuth project. Check a fresh access
token obtained with the dedicated refresh token and confirm that it can read
the same private folder metadata before switching the Pages backend.


The dedicated MCP feature is disabled unless the production environment, explicit opt-in, Drive configuration, and Praxis database are present. Keep the four identical Praxis-only Drive bindings on Pages and Worker; configuration matching is an operator responsibility, not automatic discovery. The tool requires `confirmed: true` for each original, validates PDF/DOCX signatures (other types are stored as they are) before making a Drive request, and uses the existing rate-limit table to cap valid upload attempts to ten per account per minute. Do not enable the MCP flag until the Pages archive has been verified. If the client cannot transfer the actual binary bytes or the encoded file exceeds the client's transport limit, use the authenticated Documents view instead. Turning the flag off blocks existing document grants immediately.


## Optional read-only Drive folder mirror

The Drive backend remains the sole source of document bytes. The mirror lists
files (up to 30 MB, excluding Google-native documents) in the configured, marked Praxis folder or its direct subfolders,
including originals uploaded directly in Google Drive without Praxis metadata.
It does not copy files into R2, create records, add metadata to manually added
files, or mark applications as submitted. Direct Drive files appear as
"Google Drive · Somente leitura"; deletion of these originals is performed
only in Drive. Managed documents retain their existing UUID, category, status,
and recovery behavior, and appear once by Drive file ID. The UI reloads from
Drive on entry, offers a refresh action, and checks every minute when the
single-page view is visible and idle. Larger paginated lists can be refreshed
with the action. Renames, moves and trashing are reflected on the next read.

The existing owner OAuth credential remains limited to `drive.file`. Google
does not expose arbitrary user uploads to that scope. Do **not** broaden the
owner credential to `drive.readonly` or reuse another application's OAuth.
Instead:

1. Create a dedicated Google Cloud service account for the Praxis reader, with
   Drive API enabled, no IAM project roles and no domain-wide delegation.
   Generate a key only if needed for this server-side integration. Do not
   share its JSON or PEM in chat, Git, logs, or command-line arguments.
2. Confirm the configured archive folder ID is the actual marked folder, not
   a similarly named folder. Grant **Viewer** access to the service account
   on that folder only. Leave general access restricted. Do not grant the
   reader access to other folders. The writer validates the precise ACL
   (owner plus dedicated reader), rejecting extra principals/roles. Folder
   and file ownership are verified; shared drives and shortcuts are not
   supported.
3. Deploy the tested code to both Pages and the remote MCP Worker before
   changing the folder ACL. Coordinate the change in a short maintenance
   window: set `PRAXIS_DRIVE_MIRROR=true` and
   `PRAXIS_DRIVE_MIRROR_CLIENT_EMAIL` (the service account address) on both
   runtimes, corresponding to the same existing folder ID. Set
   `PRAXIS_DRIVE_MIRROR_PRIVATE_KEY` as a **secret** on Pages only, using the
   downloaded service-account JSON directly, or its PKCS#8 PEM (`private_key` field). The JSON must identify the configured reader. The MCP
   upload path needs the reader address to validate the shared ACL but not
   the reader key. Preserve existing writer OAuth secrets and flags.
   Activate the Viewer ACL and mirror flags together; an inconsistent ACL
   or absent reader binding fails closed rather than falling back to R2.
4. Check the original managed documents using the owner session. Add a
   synthetic PDF directly through Drive (not through Praxis), verify it
   appears once in Documents as read-only and downloads with identical
   bytes, then rename and move to Trash in Drive and verify each change is
   reflected. Verify a member cannot retrieve its mirror ID, and verify
   the MCP still archives an original directly in the same folder. Confirm
   no other folders are shared with the reader. Do not use real CVs for
   the first synthetic write test.
5. Reconnect the ChatGPT plugin and select the separate explicit
   `praxis:documents:write` consent checkbox; do not grant additional
   unrelated permissions. Check authenticated connection status reports it.
   The existing `praxis_archive_document` preserves original PDFs; avoid
   archiving the same PDF again just to test connectivity.

The reader signs short-lived service-account assertions requesting
`drive.readonly` **as the service account**, not as the owner; that account
has no access to the owner's other Drive data. Every read uses the fixed
folder ID, requires the same single owner and an eligible non-trashed
direct child, and denies downloads outside the folder, editable resources,
Google-native documents and files over 30 MB. External IDs cannot be used with
DELETE and never resolve under member credentials. Managed metadata is
queried through the original `drive.file` account; enumeration is bounded
at 2,000 managed records and fails closed if this budget is exceeded.
No periodic backend copying or Cron job is introduced.

Rollback: remove the dedicated reader permission and disable the mirror
flags in the same maintenance window; original documents remain in Drive
and the previous owner-only archive becomes available again. Remove/revoke
the reader secret and key after verifying rollback. Never delete the Drive
folder or original documents.

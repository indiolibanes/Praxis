# Praxis and Obsidian

Praxis stores application records in D1. Its per-application Markdown download is a one-way snapshot for an Obsidian vault. It does not change a record in D1 and is not a bidirectional synchronisation mechanism.

## Export an application

1. Sign in to Share and open Praxis.
2. Open a specific application and select **Baixar Markdown para o Obsidian**.
3. Move the downloaded Markdown file into the desired folder in the local Obsidian vault. The file uses YAML frontmatter and contains the application, available questions, answer versions and events.
4. The frontmatter ID and reference number identify the originating record. Each export is a snapshot. Re-export after a change in Praxis if an updated copy is required.

The endpoint is `GET /api/praxis/v1/applications/{id}/markdown`. It uses the existing Praxis collection authorisation, is available in read-only mode and sends a private, no-store attachment. When the detail query is truncated, the endpoint returns an error rather than silently exporting an incomplete history.

This initial export is per application. Knowledge entries, document attachments, bulk exports and automatic sync are not included. Edits to exported files do not flow back into D1. No storage prefix or settings belonging to Remotely Save are touched.

## Enveloppe

Enveloppe publishes selected Obsidian notes to GitHub. The existing Share note pipeline accepts intentionally shared notes and uses `share: true` as described in the Vault README. This is separate from the Praxis D1 export. Do not publish professional records or exported application files to a public GitHub repository.

The Markdown snapshot intentionally has no `share: true` field. Adding that flag or configuring Enveloppe to publish a folder can disclose the file to the configured GitHub repository and its collaborators. Review the actual destination and visibility before publishing. An Obsidian plugin could automate a future authenticated import, but would need secure sign-in, conflict handling, stable identifiers and an explicit D1 precedence policy. It is not required for the current manual export.

## Verification and limits

Automated tests use synthetic records to verify YAML parsing, version pointers, verification states and the attachment response. Browser use with a real Share session and import into the user's Obsidian vault must be verified after deployment.

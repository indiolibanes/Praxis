# Freelance review queue — Upwork

## Audit and boundary

The existing traditional-job daily feed uses Gupy and the owner's structured résumé.
The standalone Documents view already exposes a private Google Drive mirror.
Keep these paths independent. Upwork is the only freelance platform in this phase.

The new queue does not search, scrape, sign in to, or call Upwork. Upwork's
[automation policy](https://support.upwork.com/hc/en-us/articles/43342677368467-Use-bots-and-other-automation-properly)
requires an approved API key for automated access. Import a direct posting link
and job text obtained personally or through an official Upwork notification.
No credential, session cookie, Connects purchase, submission, or contact with the client
is performed by Praxis. Approval is internal and never represents delivery.

## Operation

- Standalone authenticated owner only; uses existing opportunity-owner-write
  authorization and same-origin Access middleware. No shared-site route.
- Apply D1 migration 0016 on the existing Praxis applications database before
  deploying the Pages and remote Worker. The existing daily cron prepares the
  batch at its scheduled slots; it will not interrupt the traditional feed if
  the migration is missing. Intake and the manual day action also prepare the batch.
- A maximum of five reviews per local day (America/Campo_Grande). Outstanding
  reviews roll forward; exact Upwork posting IDs are deduplicated by account.
  Writing, information architecture, and design keywords prioritize intake;
  they are not a claim of qualification. No SEO category.
- Select a PDF/DOCX from the authorized Drive mirror. Files are read through the
  existing authenticated Documents API; relevant text is extracted locally in the
  browser and only the editable proposal and reference are persisted. The server
  rechecks the selected document through the Drive adapter. No résumé or listing
  is sent to a third-party model. A single owner-selected résumé can prepare the
  entire pending daily batch; existing drafts are not overwritten.
- Proposals are deliberately modest English starting points, not automated
  claims of expertise. Edit facts, scope and price; save and explicitly approve
  that revision. Open the original posting and submit personally on Upwork.
  Record actual submission separately with explicit confirmation.
- Explicitly opt in with `PRAXIS_FREELANCE_QUEUE_ENABLED=true` in Pages production
  and the remote Worker after applying migration 0016. The panel and endpoints
  also require `PRAXIS_OPPORTUNITIES_OWNER_WRITE=true` and the owner role.
  Existing sessions and installations are unchanged until opted in.
  Budget and Connects are informational, not verified live. There are no
  automated external discovery sources yet; an approved Upwork integration is
  a separate phase. Workana, Fiverr and 99Freelas are not registered.

## Validation

Synthetic tests cover URL validation, canonical deduplication, daily limit,
rollover, account isolation, selected-document requirement, stale revisions,
distinct approval/submission transitions, and fail-closed feature activation. Production OAuth, migration and
browser validation require the canonical deployment environment.

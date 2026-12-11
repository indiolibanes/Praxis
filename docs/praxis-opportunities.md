# Praxis opportunities feed

## Boundaries

The feed uses the existing Praxis D1 binding. Migration `0003_opportunities.sql` adds only feed tables and indexes. It does not modify applications, answers or existing content. Curator updates write curated fields and sources only. The owner controls the manual state, personal notes and application link. A missing listing is never treated as closed.

The browser endpoint `/api/praxis-opportunities/v1/` uses the existing cryptographically validated Share session and Praxis collection grant. Owner PATCH is independently gated by `PRAXIS_OPPORTUNITIES_OWNER_WRITE=true`, same-origin checks, and the exact opportunity route. Ordinary Praxis production writes stay read-only. Recording a submitted application requires explicit confirmation. The quick action can link an existing submitted record with the same canonical URL, or atomically create an application with no invented submission date. A matching application in another state is flagged for review. Existing answers remain unchanged.

The machine endpoint `/api/praxis-feed/v1/` requires a distinct Cloudflare Access application and service token. The backend validates the signed JWT with the official Access Pages plugin, exact issuer and dedicated audience, expiration and the configured `service_token_id`. Cookies and browser Origin headers are refused. The machine endpoints expose only opportunities and sync results, excluding personal notes and application IDs. Access to other Share APIs is not granted by the machine gate. Requests are rate-limited independently and all responses are private and no-store. Browser and machine access are disabled unless their own explicit settings are configured.

## Version 1 curator contract

The endpoint accepts JSON only, up to 128 KiB and 50 items. No server-side URL fetching is performed. All dates are explicit UTC ISO timestamps. Use a stable unique `run_id` for each search and reuse exactly the same JSON for retries.

```json
{
  "schema_version": 1,
  "run_id": "synthetic-run-20261202",
  "items": [{
    "company": "Example Company",
    "role": "Example Role",
    "platform": "Example Board",
    "job_url": "https://example.test/jobs/123?utm_source=example",
    "canonical_url": "https://example.test/jobs/123",
    "external_id": "123",
    "discovered_at": "2026-12-02T12:00:00Z",
    "published_at": null,
    "verified_at": "2026-12-02T12:00:00Z",
    "availability": "open",
    "relevance": 85,
    "seniority": null,
    "work_mode": "remote",
    "location": null,
    "professional_area": null,
    "employment_type": null,
    "salary_min": null,
    "salary_max": null,
    "currency": null,
    "salary_period": null,
    "summary": "Synthetic responsibilities.",
    "alignment_reason": "Synthetic alignment.",
    "blockers": null
  }]
}
```

Required fields are `company`, `role`, `platform`, `job_url`, and `discovered_at`. Relevance is an integer from 0 to 100. Availability is `open`, `closed` or `unknown`. Unknown facts must be null or omitted. Protected manual fields and unknown properties are rejected. `canonical_url` should be supplied across platforms only when the curator has verified that they refer to the same vacancy. The server canonicalises URLs by removing tracking parameters and fragments. Company/role similarity alone does not prove identity.

- `POST /api/praxis-feed/v1/ingest?dry_run=true` validates and checks duplicates without writing.
- `POST /api/praxis-feed/v1/ingest` commits a batch.
- `GET /api/praxis-feed/v1/opportunities?offset=0` lists up to 100 per page and returns `next`.
- `GET /api/praxis-feed/v1/status` lists the last 20 recorded runs.

```json
{"received":2,"created":1,"updated":0,"duplicates":0,"rejected":1,"errors":[{"index":1,"code":"invalid_record","message":"role is required"}],"replayed":false,"dry_run":false}
```

A single item is a batch of one. Duplicate canonical source URLs, platform/external IDs, and repeated canonical job URLs are detected. Ambiguous matches are not merged and are reported. Duplicates within a batch are skipped. Valid items and their curation events commit in one D1 batch transaction. The run is marked running before the batch, then complete or partial within the transaction. Batch failure is recorded as failed. An interruption can leave a running attempt. Retrying a complete run with the same ID and identical payload returns its stored result, while an incomplete run requires a new ID. This preserves opportunity data when requests are interrupted.

The feed UI initially loads pages and filters locally. It limits the scan at offset 100000 and signals if the limit is reached. The default order is relevance then discovery time. Availability and the owner's manual state are independent.

## Activation

1. Apply the migration to an isolated preview database and exercise it with synthetic data. Back up the production D1 and verify the target database and migration state before any production migration.
2. Configure an Access application scoped to the exact machine API path, with a dedicated audience and a service-auth policy for one revocable token. Confirm that the token cannot access PI, reports, application details, other Praxis APIs or direct backend/preview routes. No Access policies or credentials are created by this PR.
3. Set `PRAXIS_FEED_ACCESS_AUD` and `PRAXIS_FEED_SERVICE_TOKEN_ID` as environment settings for the intended environment. Keep the service token client secret in an appropriate secret manager. Set `PRAXIS_FEED_ENABLED=true` only after Access and the migration are verified.
4. Set `PRAXIS_OPPORTUNITIES_OWNER_WRITE=true` only after validating owner and reader authorization in preview. This switch is separate from `PRAXIS_READ_ONLY`.
5. Test dry-run, repeat ingestion and live display with synthetic preview records. Verify deny paths and direct routes. Then deploy via the existing protected production workflow.

No production migration, secret, policy or feature flag was changed for this PR. Production and preview identities and databases must remain isolated.

## GPT and scheduling status

The existing RHEA connector exposes file operations and does not expose these feed operations. This implementation is a narrowly scoped HTTP machine integration, not an MCP server. The named scheduled task was not visible to the current automation account, and no scheduled execution has been shown to support the required service-token headers or this endpoint. Therefore automatic GPT-to-D1 ingestion is **not verified or activated**. A compatible connector or authenticated MCP bridge and a real scheduled end-to-end test are still required. Do not place service credentials in task prompts or browser JavaScript.

## Recovery and rollback

Disable `PRAXIS_FEED_ENABLED` and `PRAXIS_OPPORTUNITIES_OWNER_WRITE`, revoke the dedicated service token and revert the application deployment. Preserve feed tables and D1 backups when rolling back the code. Do not remove tables as part of routine rollback. Investigate a running or failed attempt before reissuing its contents under a fresh run ID. Apply migrations and restore backups only against the intended environment.

## Platform tabs and marks

The feed groups opportunities by their associated platforms and retains all verified source associations. Each card offers an explicit user confirmation for an already submitted application and a recoverable discard action. The controls are available to the owner only after the separate write flag is enabled.

The bundled Indeed mark is from [Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/icons/indeed.svg), whose icon set uses the CC0 1.0 license. The mark retains Indeed's blue on white. Other platforms use a text initial until an appropriate verified asset is available.

## Matching against the résumé

On the standalone site the feed ranks opportunities against the signed-in
person's résumé (`?view=resume`). The comparison runs in the browser
(`web/share/src/scripts/praxis-match.js`) and sends nothing anywhere. It reads
the target roles and experience titles, the skills named in the posting, the
preferred work modes, the chosen states and cities (binding only for on-site
and hybrid work), the schedule and contract, and the seniority against the
months of experience. Each card shows a score from 0 to 100 with the reasons
and the gaps. An opening outside the preferred work mode or region is marked
"Fora do seu perfil", and a filter hides those openings. A person who accepts
relocation keeps out-of-region openings with a note.

The curator reads the same preferences with `praxis_get_search_profile`
(scope `praxis:applications:read`). The brief holds roles, skills, education,
courses, languages, preferences and the home city and state. It holds no name,
contact, CPF, address or photo. Use it to choose search terms and regions and
to write `relevance` and `alignment_reason` when ingesting a batch.

The member radar still collects only Mato Grosso do Sul and São Paulo. Other
states need new sources before radar alerts can cover them.

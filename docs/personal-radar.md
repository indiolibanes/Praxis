# Personal Radar pilot

An invited, active member can save one search, store a private PDF or DOCX (up to 5 MiB), review electricity-related skill suggestions extracted on-device, and opt in to a daily email. The owner can participate after enabling `PRAXIS_RADAR_OWNER_ENABLED=true` on Pages and the Worker. Scanned documents and unsupported PDF features may require entering skills manually. The initial member search still defaults to electrician and electrotechnical roles in MS and SP. All 27 federative units are selectable. The structured résumé can fill the search's roles, locations and skills for review before saving. It supports exact municipality filters and CLT, PJ and one-off services. Unspecified employment terms are visibly marked unknown.

The standalone Pages site contains the radar workflow and general installable web manifest. There is no offline resume cache. Candidates open the original announcement themselves. The radar does not use the Share vault, owner feed, curator inbox, or MCP authorization. The catalog is shared source data. Preferences, résumé files and email history are scoped to the account.

## Sources and availability

- **PNCP** runs for MS and SP plus the states requested by active searches through the public open-proposal API, modality 8, with a 30-day horizon and up to five pages per state per run. At most five additional states are checked each hourly tick, with older or missing observations checked first. A result must describe an electrical service and have a confirmed open proposal period. The municipality is the buying unit's municipality. The original notice governs the execution address and eligibility. Estimated procurement amounts are labeled as such.
- **Gupy** uses the official Jobs API with an authorized employer token and a specific career-page ID. It requests external, published listings and reads the application deadline. Internal, inactive and talent-pool records do not qualify. [Gupy Jobs API](https://developers.gupy.io/reference/findjobs)
- **Greenhouse and Lever** use public employer boards configured by the operator. Titles and explicit Brazilian UF metadata are used; full-time alone does not establish a CLT contract. [Greenhouse](https://docs.greenhouse.io/job-board.html) · [Lever](https://github.com/lever/postings-api)
- **Indeed, InfoJobs and other marketplaces** use authorized partner feeds. Search links are available while partnerships are pending. A browser search result, aggregator ranking, or hit on a generic career page is insufficient to mark a listing open. The pilot never logs in to a marketplace or crawls marketplace pages. [Indeed terms](https://pt.indeed.com/legal) · [InfoJobs terms for companies](https://beta-www.infojobs.com.br/legal/aviso-legal-para-empresas__15726.aspx)

The daily reconciliation physically deletes records with confirmed closure or an expired deadline. It removes IDs that disappeared from an authoritative, complete snapshot for the same source and coverage. A partial result, outage, invalid payload, or rate limit does not authorize removal by absence. The app shows yesterday's verified results with their verification times when today's recheck is pending. Only results verified on the current scan day can enter the digest. Equivalent canonical URLs and known Indeed/InfoJobs listing IDs are deduplicated; company and title similarity alone do not prove a duplicate.

## Authorized partner contract

A licensed publisher or authorized partner returns this versioned JSON snapshot. Keep its geographic and professional coverage stable under one source ID. Return the true observation time, never the file generation time if the file was generated later. Maximum 500 items per snapshot. Use `complete:false` for excerpts, a bounded search page, or incomplete verification. Open items must be within the source's permitted and verified coverage. Confirmed closures only require `id` and `status`.

```json
{
  "version": 1,
  "observed_at": "2026-12-10T11:00:00Z",
  "complete": false,
  "items": [
    {
      "id": "synthetic123",
      "status": "open",
      "url": "https://br.indeed.com/viewjob?jk=synthetic123",
      "company": "Synthetic employer",
      "title": "Eletricista de manutenção",
      "city": "Campo Grande",
      "uf": "MS",
      "contract": "clt",
      "published_at": "2026-12-09",
      "ends_at": "2026-12-15T17:00:00-04:00",
      "description": "Trabalho com instalações elétricas.",
      "eligibility": "NR-10 solicitada",
      "compensation": null
    },
    { "id": "synthetic456", "status": "closed" }
  ]
}
```

Use `status:unknown` for an observation that is inconclusive; this makes the snapshot partial. An optional `canonical_url` must reference the same verified listing. Contract values are `clt`, `pj`, `gig` or null. Preserve date precision and timezone. Compensation and eligibility are optional source text. Configure the exact public domains of the listing links as `hosts`.

## Deployment

1. Apply migrations through `0009_radar_regions.sql` to a sandbox D1, and build Pages with `npm run build`. Confirm the existing accounts rollout is complete. Migration 0009 rebuilds the postings table to accept every UF while retaining the records and indexes.
2. Bind a private R2 bucket as `PRAXIS_RADAR_RESUMES` on standalone Pages. Enable `PRAXIS_PERSONAL_RADAR=true` there when the isolated pilot is ready for invitees.
3. Configure the scheduled-only Worker with `web/radar/wrangler.toml`. Bind it to the same D1 as standalone Pages. Keep dev URLs disabled and use a separate pilot environment for remote checks.
4. Set `PRAXIS_RADAR_FROM` to an address at a verified Resend domain and set `PRAXIS_RADAR_RESEND_KEY` as a Worker secret. The Worker uses the verified Praxis member email as the only recipient. At the selected local hour it sends new verified results, or a summary indicating whether today's scan found none or was incomplete. Identical retries use a provider idempotency key, within its 24-hour window. [Resend idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys)
5. Configure `PRAXIS_RADAR_SOURCES` for the authorized employer boards and marketplace feeds. Bind each `tokenBinding` as a secret on the scheduled Worker only. Verify DNS/authentication, pagination, published metadata, closed listings and scope against real provider responses before reporting coverage. PNCP sources are included automatically.
6. Enable `PRAXIS_PERSONAL_RADAR=true` on the Worker. Scan starts at 09:15 UTC, with retries on later hourly ticks when needed. Invite the pilot member using **Contas**, and include the member in the Pages Access policy. Confirm mobile sign-in, curriculum upload, a complete source scan, a delivered consented summary, and disappearance of a closed announcement. Keep the owner's existing flow in the acceptance check.

Example source configuration, with synthetic names and IDs:

```json
[
  {"id":"employer-a","kind":"gupy","label":"Example services","board":"example-services","careerPage":"1","tokenBinding":"RADAR_GUPY_KEY"},
  {"id":"employer-b","kind":"greenhouse","label":"Example utilities","board":"example-utilities"},
  {"id":"indeed-br","kind":"partner","label":"Indeed","endpoint":"https://feeds.example.com/authorized/indeed-br","tokenBinding":"RADAR_INDEED_KEY","hosts":["br.indeed.com"]},
  {"id":"infojobs-br","kind":"partner","label":"InfoJobs","endpoint":"https://feeds.example.com/authorized/infojobs-br","tokenBinding":"RADAR_INFOJOBS_KEY","hosts":["www.infojobs.com.br"]}
]
```

Disable both feature flags to pause the pilot. Existing jobs, applications and answers remain accessible through the owner's usual routes. Redeploying Pages or retrying the Worker does not require resending invitations.

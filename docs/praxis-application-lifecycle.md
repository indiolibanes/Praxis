# Praxis application lifecycle

Share and the Praxis MCP use the same application service. The existing career
feed and scheduled curator continue to use their independent scopes and Feed API.

| Scope | Tools |
| --- | --- |
| `praxis:applications:read` | List, get and find duplicates |
| `praxis:applications:write` | Upsert, save answers, confirm submission and update status |
| `praxis:applications:merge` | Merge two records with the same verified job identity |
| `praxis:opportunities:read` | Read the opportunity feed and ingestion status |

Each application scope requires its own checkbox on the owner OAuth consent page.
Existing curator credentials retain their original scopes. Configure the remote
app in ChatGPT using `https://praxis-mcp.horologiarius.com/mcp`. Refresh its tool
list and authorize reading and writing applications. Request merge only when
needed. Application tools require a session with the app selected.

## Chat workflow

When the owner says `ENVIADO!`, use the job details and answers in that chat.
Call `praxis_find_duplicates` with the URL and job details. If there is an exact
match, retrieve the existing record and its current revision. If the owner
already submitted the application, use `praxis_confirm_application` with
`confirmed: true`, its actual date when known and the answer batch. Use
`opportunity_id` and `opportunity_revision` if the feed already has a listing.
The duplicate search also returns exact matching opportunities with their revisions.
For existing questions, include their IDs and current version IDs. Preserve
verbatim content. Use state `submitted` for exact owner confirmed text,
`unverified` for a possible submitted version and `draft` for work in progress.
Wait for the returned `receipt_id`. Report the application ID and revision.

Use a stable, unique key of 16 to 100 URL safe characters for each mutation.
Retry the original payload with the same key when its outcome is unknown.
A modified payload requires a new key. A revision conflict requires reading
the current record and reconciling the intended changes. An application tool
only records information in Praxis. Sending to a recruiter is outside this contract.

## Data and rollout

Migration `0004_application_lifecycle.sql` adds private profile fields and an
application merge ledger. A merge hides the absorbed record from the list and
resolves its old URL to the surviving record. It moves questions, attachments,
events and opportunity links in one transaction. The old record remains
available in the survivor's history with its original URL, notes and submitted
date. Exact job identity is required for a merge. A company and title match is
a prompt to review the records.

Apply the migration to the isolated D1 first, then take a production recovery
bookmark and apply it to production. Enable `PRAXIS_APPLICATIONS_OWNER_WRITE`
on production Share. Deploy Pages and then deploy the existing Praxis Worker
with `PRAXIS_APPLICATIONS_DB` and the current Worker secrets and bindings.
Keep the owner OAuth Access policy and the Feed API policy in place. Verify
discovery and confirm that curator tokens cannot call application tools.

To roll back, disable the Share write flag and redeploy both runtimes to their
prior code versions. Retain the additive schema and its receipt and merge
history. An old UI may display the source record separately until the merging
interface is redeployed. Use Time Travel only for a reviewed recovery.

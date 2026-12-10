# Share collection authorization and Praxis rollout

The Share production deployment was still using the gate that requires an owner subject. The Pages project had its Praxis switch off and no owner subject or read-only flag. Those conditions explain the unavailable applications response. The production D1 and preview D1 already existed and were bound separately.

## Decision

| Option | Implication |
| --- | --- |
| Access applications per path | Separate sign-in policies need to cover every alias, legacy document route and API route. |
| Common application with backend roles | One sign-in policy per environment. The verified email is checked against explicit roles for every collection. |
| Additional path policy plus backend roles | Defense in depth for an independently managed collection, with additional Access audiences and policy upkeep. |

Use a common application with backend roles. Production and preview have separate Access audiences. The runtime verifies the assertion and validates issuer, audience, subject, expiry and issuance time. Explicit grants supply read access per collection. The current authorized addresses can retain reading access through their explicit entries. The owner role is required for preview mutations and diagnostics. The production gate enforces read-only mode. A session issued before the allowlist correction is rejected even if the asserted identity is now listed, so affected users may need to sign in again.

The library renders collection entry points from session roles. The existing notes catalog and document routes are protected under the PI collection for this branch. The report is a reserved route protected by its own role. Career records remain in D1. Attachments and report contents should be served through a collection-authorized handler when they are added. They must never be placed in the static asset directory.

## Environment setup

- Production runs only at the Share custom hostname on the production branch. Preview runs only at the specific branch alias in the gate using the Preview Access audience.
- Set SHARE_RUNTIME, CF_PAGES_BRANCH, ACCESS_TEAM_DOMAIN, SHARE_ACCESS_AUD and SHARE_SESSION_NOT_BEFORE at the environment level. Set SHARE_COLLECTION_ACCESS as a secret JSON object keyed by collection and then by normalized email. Roles are owner, editor and reader. Missing grants deny access.
- Optionally set `PRAXIS_OWNER_EMAILS` as a comma-separated Pages secret to designate existing Praxis members as owners. Every listed address must already have a Praxis grant in `SHARE_COLLECTION_ACCESS`. The designation applies only to Praxis. In production, `PRAXIS_OPPORTUNITIES_OWNER_WRITE=true` enables the existing owner-only opportunity actions. Redeploy after changing either setting.
- Use each environment's existing PRAXIS_DB. Only preview may use PRAXIS_READ_ONLY=false. Keep PRAXIS_ENABLED=false in production until the authenticated smoke test passes and release is approved.
- Apply migration 0002 to preview first. Take a D1 Time Travel bookmark for production before applying it there. The migration creates a rate-limit table and changes no existing record.
- Validate the exact alias, then test authenticated browsing, direct document and API protection, owner writes and reader write denial in preview. Confirm the production deployment uses the correct branch and bindings before activating. Then verify authenticated read access and persistence across reload.

The preview boundary and D1 isolation depend on the Pages deployment configuration as well as the gate. Use synthetic data only in preview.

To roll back, disable PRAXIS_ENABLED, redeploy the last approved Share deployment and preserve both databases. Retain the rate-limit table on rollback. Use the pre-change D1 recovery point only if a data-recovery incident calls for it.

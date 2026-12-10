# Accounts

One Praxis installation can serve several people. Each person has an **account**, and every record (applications, answers, the answer bank, opportunities, radar runs) belongs to exactly one account. Every query filters by it; there is no route, tool or screen that reads across accounts.

## Model

| Table / concept | How it is scoped |
| --- | --- |
| `praxis_accounts` | One row per person: `owner` (exactly one) or `member`; status `unclaimed`, `invited`, `active` or `disabled`. |
| `applications`, `praxis_opportunities`, `praxis_opportunity_sources` | `account_id NOT NULL`. Reference numbers and job identities are unique **per account**. |
| `companies`, `knowledge_entries`, `evidence`, `praxis_feed_sync_runs` | `account_id`; a row without one is visible to nobody. |
| Questions, answers, versions, events, links | Reached only through an owned parent; every ID is checked against the account first. |
| Tags, categories, platforms | Shared vocabulary; they hold names, never content, and are listed only through an owned entry. |

Database triggers refuse a merge between two accounts and an opportunity linked to another account's application, so a bug in application code cannot cross the boundary silently.

## Identity

1. Cloudflare Access verifies who the person is (email one-time PIN or an identity provider).
2. Praxis maps the verified email to an account. Unknown, paused and not-yet-invited people get `403 account_required`.
3. The migration creates the owner account **without an email**. The first sign-in by the identity configured in `PRAXIS_SITE_OWNER` claims it. Changing that setting later cannot take over an account that is already claimed.

Access decides who may reach the site; Praxis decides whose records they see. Both must allow a person.

## Roles

| | Owner | Member |
| --- | --- | --- |
| Own applications, answers, answer bank, Open with Gemini | ✓ | ✓ |
| Own opportunities (decide, confirm) | ✓ | ✓ |
| Radar sync from the curator inbox | ✓ | — |
| Invite, pause and restore people | ✓ | — |
| Read another account's records | — | — |

The operator of the Cloudflare account can still read the database directly. Tell the people you invite.

## MCP

The remote MCP server maps the Access identity to the same account at consent time and stores only the account ID in the grant. Each call re-checks that the account is still active, so pausing someone cuts their connector off immediately. Curator tools (`praxis_upsert_opportunities`, feed status, feed listing) exist only for the owner.

## Rolling out to an existing installation

Order matters. Until every step is done, do not invite anyone.

1. **Retire older readers of the database.** Any deployment still running the pre-accounts code reads without the filter. Remove or redeploy it first: the Share mirror and the remote MCP Worker.
2. **Apply `migrations/0005_accounts.sql`** to the database, then **deploy the standalone site** right away. Between the two, the old site keeps reading but cannot write.
3. **Redeploy the MCP Worker** from `mcp/remote`.
4. **Sign in as the owner** once, to claim the owner account.
5. **Allow invitees in Access.** Either list their emails in the Access policy, or allow any email with one-time PIN and let Praxis refuse everyone without an invitation.
6. **Invite** from the account pill → *Contas*.

To roll back, restore the database with D1 Time Travel to a bookmark taken before step 2 and redeploy the previous site.

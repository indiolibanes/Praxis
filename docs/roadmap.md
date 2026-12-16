# Roadmap

Each phase is one branch and one reviewed pull request. No phase starts before the previous one is merged.

| # | Branch | Outcome |
| --- | --- | --- |
| 1 | `chore/extract-from-share` | Core, MCP, migrations, tests and the interface mirror live in this repository under the AGPL. |
| 2 | `feat/open-with-gemini` | Share-sheet target, conversion to one package, secret filter, request templates; copy-and-open in Gemini, Claude or ChatGPT. |
| 3 | `feat/limits-lab-r02` | [Limits Lab](limits-lab.md) implemented for review, disabled by default. Compare reported outcomes and sizes per provider and plan. |
| 4 | `feat/mail-applications` | [Mail and applications](mail-applications.md) implemented for review. Webmail supports local suggestions, explicit links, confirmed events and editable drafts. No automatic sending. |
| 5 | `feat/profile-master` | One canonical profile (JSON Resume) producing ATS CVs per track in pt-BR, en and it. Never invents experience. |
| 6 | `feat/job-radar` | Public job feeds scored for software engineering, design, animation, QA, writing, scriptwriting, storytelling and creative engineering roles. |
| 7 | `feat/assisted-apply` | Builds the application package and fills forms in the browser; stops at the submit button. |
| 8 | `feat/paperwork` | Documents vault, renewal and deadline reminders, conversion recipes, automation recipes. |
| 9 | `feat/playground` | XP without punishment, animated rewards, 1–3 minute mini-games, guided breaks; serious mode turns it all off. |
| 10 | `chore/praxis-home` | Standalone app at `praxis.indiolibanes.dev` with its own Access application and D1; Share keeps a shortcut. |

Presentation page: `indiolibanes.dev/praxis` (repository `indiolibanes/portfolio`).

## Subscription Watchdog

See [Subscription Watchdog](subscription-watchdog.md) for the standalone route,
database boundary, notification schedule and operational configuration.

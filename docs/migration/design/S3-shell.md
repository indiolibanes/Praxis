# Stage 3 shell

## Legacy lifetime (F-02)

Navigation loads a new document. Each document may start one legacy area, either the complete view or the integrations island. A microtask defers the claim until the effect survives synchronous StrictMode replay. A second committed mount reports an error and never starts. Teardown preserves existing children. A late import or subsequent DOM mutation reports an error and hides the retired region. No client routing or reuse of module-scoped handlers is supported. A future router needs explicit disposal and restart APIs first.

## Inventory and ownership

The inventory comes from searching selectors, title, class, language, body, session and listener writes across both browser directories. The static main in index.html remains the first-paint and no-script fallback on all three HTML paths. React hydrates main.praxis-workspace, preserving the existing nodes and formatting text. This avoids a second image request and retains any early focus. No hydration mismatch recovery, new wrapper, CSS or inline code. The original standalone.js and career view functions stay in source for stage 10. The build stops running the old standalone dispatcher. Static HTML and the script-blocked first paint must compare with main. Also compare the live shell before the session returns and all settled screens.

All hooks below use data-praxis- unless written in full.

| Node | Reader and writer after commit |
| --- | --- |
| html, body, main | Static document owns lang, data-mode and main class initially. Watchdog sets lang and body.watchdog-page. Mail sets html.dataset.mailView. Resume appends its print article, handoff temporarily appends a download anchor. Main remains stable. |
| Header, brand, mode | React retains original heading, image and text. On migrated routes React renders mode. Legacy career load writes mode and opportunities may override it. |
| account, account-initial, account-label | React fills title, initial, label and visibility after a successful migrated session with email. Legacy career load writes these plus accounts aria-current. Other dispatchers keep the original hidden state. |
| nav; data-career-menu, summary and links | React builds links once. Native details owns open. React handles focusout and document click/Escape, with cleanup and focus return. Career routes preserve the exact legacy current-link rules including history and the overview links with no view parameter. Watchdog adds an adjacent toggle and sets nav id and hidden. Mail sets its link text and aria-current. |
| radar, watchdog | Start hidden. The existing session adapter reveals applicable links. Radar and Watchdog set their own aria-current. Watchdog also forces visibility. Static link nodes never receive later React visibility updates. |
| message, actions | React displays pending, success and retry state on migrated pages. On legacy pages career load, opportunityFeed and Radar update status. Watchdog and Mail hide it. Career and Mail can unhide retry actions. Install state cannot re-render these nodes. |
| results | React owns children for migrated views. LegacyMount renders no content and dispatches exactly one other view into the committed section. Mail sets lang. No React updates to children owned by the legacy view. |
| install, #praxis-install-help, button | Only the React install block updates these. Capture beforeinstallprompt outside React at module evaluation, keep the event until a user click, clear after consumption, hide on appinstalled or standalone display mode. Preserve navigator.standalone and native help fallback. |
| noscript | Same fallback text and order in source HTML and mounted tree. |
| Titles | Preserve current document title for overview. Career sets titles from the current anchors, with accounts and details overriding. Mail, Radar and Watchdog retain their titles. |

## Dispatch, data and motion

Keep native links and full document loads. Select subscriptions and webmail by pathname first, including the mail query alias, then Radar. The career mail placeholder is unreachable in production because the middleware redirects it. Do not remove it. Each of overview, history, knowledge, documents and integrations switches to React only in its own unit. Once migrated, a view never imports praxis.js. Applications, opportunities, accounts, resume, handoff and the special routes keep their original modules. Legacy route shells stay static while those modules populate their designated nodes. No second session fetch: each dispatcher alone requests its session. Watchdog calls the endpoint directly and uses showOptionalViews. Migrated career pages use getVaultSession once, preserve the role check and error messages, and start overview records just before session as before. Other data waits for authorization.

Keep the results node stable. enter and settle own the transient entrance class only. Run countUp once after metrics commit on overview. Its numeric text has no subsequent state update. Keep the original reduced-motion path. Knowledge feedback and disclosure updates stay local. For integrations, use the existing feed integration export in a route-only bundle with the same HTTP adapter. Append its nodes after stable React content without adding a layout wrapper. Only that island appends its trailing diagnostic action, after the request succeeds for an owner. Use the same document lifetime guard. No React child reconciliation across a live island.

## Proof and costs

Compare static HTML and first-paint geometry, normalized DOM, accessibility, requests, focus and keyboard behavior with the clean base using scripts/ui-equivalence.mjs. Keep raw dumps. Ignore no visual differences in the gate. Preserve exact PNG hashes, dimensions and sizes by capture. Log any new state and inspect it independently. The common entry should grow by the shell and view code, while migrated routes avoid downloading the entire career bundle. Keep Radar PDF lazy. Measure raw and gzip sizes plus cold-context content readiness and script time on applications and Watchdog at 1x and 4x CPU with 12 paired interleaved samples per cell. No production latency inference.

## Verification

With the common script blocked, then with API responses stalled after hydration, the overview retained the original header and matched main's bounding rectangles for the workspace, header, navigation and status, results and install regions at widths 390 and 1200. The three HTML entry points use the same unchanged source file. Settled captures and interaction checks are recorded in the round log.

After a clean build, with the same Playwright and Chrome setup as the Test workflow, run `node scripts/ui-equivalence.mjs dist/equivalence --verify` into a fresh directory. Without `--verify` it can also record the old build. Compare each route to the base recorded with the same script. The only markup differences are the ordering of maxlength and type on search, and value and name on the hidden view input. React initializes these input properties in its own order. Asset lists lose praxis.js on the migrated routes and gain integration.js on integrations alone. The non-asset requests, accessibility snapshots, tab order and keyboard interactions must agree.

## Stage 3 measurements

Production build, bytes from the browser suite. Only the common entry and the new integration entry differ. Radar and PDF remain lazy.

File | Main raw | Stage 3 raw | Main gzip | Stage 3 gzip
---|---:|---:|---:|---:
standalone.js | 225279 | 243366 | 70007 | 75664
praxis.js | 174203 | 174203 | 48764 | 48764
integration.js | absent | 2145 | absent | 1142

The common entry adds 5657 gzip bytes on legacy routes. Avoiding praxis.js saves a net 43107 gzip bytes on overview, history, knowledge and documents, or 41965 on integrations after its island. These are sums of per-file gzip sizes.

Local Chromium, uncompressed loopback preview, fresh contexts, 1200 × 900, reduced motion. Twelve interleaved pairs per route and CPU setting with alternating order, 144 loads total. Medians in milliseconds from main 3da3abc to stage 3. Content is the first nonempty results text observed by MutationObserver. Script time is CDP ScriptDuration at network idle. FCP is first contentful paint. These are local observations, not production latency estimates.

Route | CPU | Content main → stage 3 | Script main → stage 3 | FCP main → stage 3
---|---:|---:|---:|---:
Applications | 1× | 61.1 → 64.4 | 19.4 → 23.4 | 34.0 → 40.0
Watchdog | 1× | 53.2 → 58.3 | 19.0 → 22.7 | 40.0 → 40.0
Overview | 1× | 60.2 → 49.7 | 18.7 → 16.5 | 40.0 → 32.0
Applications | 4× | 175.3 → 202.6 | 79.9 → 104.9 | 76.0 → 82.0
Watchdog | 4× | 164.6 → 186.1 | 83.8 → 103.0 | 78.0 → 76.0
Overview | 4× | 177.0 → 161.4 | 81.4 → 71.9 | 80.0 → 80.0

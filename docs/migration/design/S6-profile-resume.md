# Accounts and structured résumé

Base e3202eb. The separate profile URL does not exist. The same profile and photo components appear under Accounts and the dados panel. React owns the existing results children, the shell keeps session, account pill, navigation, failure boundary, install and title. Keep full navigations. Only the account pill gets page current for accounts after authorization and the title becomes Minha conta · Praxis. Currículo retains the current navigation link. No additional session request.

## Ordered calls

All paths below use /api/praxis/v1/. GET once unless specified. Use same-origin credentials, manual redirects and no-store. JSON Accept and Content-Type on JSON writes. None of these writes uses a key. The role, not the global production readOnly flag, grants the documented self-service exceptions as confirmed by the owner. A missing role stops after session. A reader cannot write. Owner and member edit their own records. Only owner manages invitations.

* Accounts after session renders heading then reads me. After the account card, start me/photo, me/profile and (owner only) accounts in that order without awaiting siblings. Member sees the privacy explanation. Owner sees the invitation link, heading, hint, form and list. Account read failures go to the shell. Keep native required email (320), autocomplete off, checkValidity and invalid focus. POST accounts with raw email and display_name only when nonblank (raw, 120). Disable submit, announce Criando convite…, on success reset, show Convite criado para EMAIL. Avise a pessoa: o acesso começa no primeiro login. Refresh accounts once then highlight last row. Re-enable on completion.
* Never toggle owner. Pause requires “Pausar o acesso de NAME? Os registros dessa pessoa ficam guardados.” with email fallback. Restore is direct. PATCH accounts/encoded-id with status disabled or active. Disable toggle through refresh GET accounts. On failure enable it with “Não foi possível alterar. Tentar de novo”. A declined dialog has no effect.
* Profile always starts hidden. GET me/profile populates identification, career and private fieldsets. Retry after initial error reads only profile. Submit uses PUT me/profile with revision, details and only if private_available, private_details. Trim values in field order (name, preferred_name, contact_email, phone, city, region, country, profession, experience_years, management_years, introduction, education, skills, languages, linkedin_url, portfolio_url then private cpf, street, complement, district, postal_code). Years are valueAsNumber or null, skills split into trimmed nonempty lines. Disable fields and save/reload through the request, retain unavailable private fields disabled. Replace stored revision and values on success. Only conflict shows reload. Require “Carregar a versão salva e descartar as alterações ainda não salvas?” before GET me/profile overwrites edits. Cancel keeps values.
* Photo GET me/photo enables picker on success. Selection only enables Salvar foto. On explicit save accept JPEG, PNG or WebP up to 8 MiB, createImageBitmap, center crop the shorter side onto opaque white 192×192 canvas, release bitmap even on failure. First JPEG quality among .82, .65, .45, .3 yielding 1–28000 base64 characters wins. PUT me/photo with photo string or null on explicit removal. Disable all three controls during encoding and write. Reset picker only on success, render returned photo as a JPEG data URL. No external requests.
* Résumé after session renders heading and loading hint. Start me/resume, me/profile, me/photo together in order. Profile and photo independently fall back to empty. If photo present fetch me/photo again after the group. On primary failure keep hint with failure. Commit hero with completeness ring, next steps and metrics, tabs, panel, save bar and extras, and an aria-hidden print article under body. On entering dados start fresh photo and profile reads as above. Only leaving dados for a different tab re-reads me/profile then me/photo sequentially, retaining the last successful values on failure.
* Use history.replaceState(null, '', url) on initial open, user switch and section redraw. Preserve query/hash, normalize invalid secao to visao. No new history entry. Maintain aria-labelledby, roving tabIndex and aria-selected. User switch focuses panel with preventScroll, horizontal arrows wrap and then focus the tab. Initial render and internal redraw omit panel focus. Sections in order are visao, dados, resumo, experiencias, formacao, cursos, competencias and preferencias.

## Editing and export

Store the structured draft and revision above the panel. Native uncontrolled inputs retain caret, validation and length semantics. Mirror bound input and change values into the draft immediately. Refresh the hero without remounting the field. Every bound edit, committed chip add/remove, item addition, reorder, confirmed removal, skill or language change, toggle, preference and applied suggestion marks dirty and shows “Alterações ainda não salvas.”. A tab switch never saves or clears dirty. Keep transient uncommitted input separate from submitted arrays. Profile and photo have independent saves. Preserve pending profile edits across panel changes without overwriting them on a late read. Legacy rebuilds the profile and can lose these edits. The no-loss criterion also requires retaining edits made during a pending résumé save, where legacy replaces the entire draft. Keep a change generation and advance only the revision for a successful older snapshot. Prevent beforeunload only while the structured draft is dirty.

Use native month fields with AAAA-MM placeholder. Blank months and course numbers become null. Current employment clears and disables end. Add entries at front and focus first input. Reorder or remove redraws the section. Require “Remover este item do currículo? Ele só some de vez quando você salvar.” for experience, education and course. Skill and language removal are direct. Restore focus to selected skill radio or skill input after addition. Chips commit with Enter or Adicionar, trimmed, case-insensitive deduplication, limits 10 roles, 15 experience skills, 20 cities. Preferences retain mode, schedule, shifts, availability, states, cities and both boolean flags.

Reuse the pure assist module for completeness, timeline dates, skill areas, experience, reviewText, headline, target roles, skill suggestions, description scaffold, summary and outline. No suggestion endpoint. Apply skills or roles by click, headline via Usar, description by appending a newline and scaffold then focusing description. Empty summary can be filled directly. For nonblank require “Substituir o resumo atual pelo rascunho? Você pode editar depois.”. Missing suggestion shows “Preencha cargos desejados, experiências ou competências para a Praxis montar um rascunho.”. Update tips and word count without submitting.

On explicit save clone draft preserving property order. Omit unnamed languages and rows empty across title/organization/description, degree/institution or name/provider. Validate remaining entries in that order. PUT me/resume with revision then resume. Disable save only. Success updates revision and clean snapshot, announces “Currículo salvo.” and reopens current section. Any failed or malformed save keeps edits, dirty guard and revision, enables retry. Download while dirty only shows “Salve antes de baixar, para o arquivo sair com as últimas alterações.” Otherwise GET me/resume/markdown accepting text/markdown, response.text to Blob of that type, download praxis-curriculo.md and revoke after 1000 ms. Print from local draft only. Gemini uses buildPackage with resumeOutline(cleanDraft()), clipboard write and noopener popup synchronously on click. No real external destination in tests.

## Failure and announcement inventory

Use JSON error code before status. Résumé adapter maps uncoded 404 to not_found. Other HTTP errors including 401, 403, 405, 409, 413, 429, 500 and 503 without a recognized code, network failure and invalid responses use the action fallback. Keep local feedback and retry state as above.

| Action or code | Message |
|---|---|
| invite already_invited | Este e-mail já tem um convite ou uma conta. |
| invite invalid_input | Confira o e-mail digitado. |
| invite owner_only | Só a pessoa responsável pode convidar. |
| invite read_only | A gestão de contas não está habilitada neste ambiente. |
| invite fallback | Não foi possível criar o convite agora. |
| profile read | Não foi possível carregar os dados do seu perfil. |
| profile invalid_input | Confira e-mail, links HTTPS, CPF e competências. Use até 20 competências de até 160 caracteres cada. |
| profile_conflict | Seu perfil foi atualizado em outra sessão. Seus campos continuam aqui. Carregue a versão salva para continuar. |
| private_fields_unavailable | O armazenamento de CPF e endereço ficou indisponível. Seus campos continuam aqui. |
| profile fallback | Não foi possível salvar seu perfil. Tente novamente. |
| photo read | Não foi possível consultar a foto. Recarregue a página para tentar novamente. |
| photo encoding | Escolha uma foto JPEG, PNG ou WebP válida de até 8 MB. |
| photo write | Não foi possível alterar a foto. Tente novamente. |
| résumé read | Não foi possível carregar o currículo. Recarregue a página para tentar de novo. |
| invalid_input | Confira os campos: datas no formato AAAA-MM, término depois do início, links começando com https:// e níveis válidos. |
| resume_conflict | O currículo foi alterado em outra sessão. Suas mudanças continuam na tela; recarregue a página para ver a versão salva. |
| account_required | Sua conta não está ativa para editar o currículo. |
| not_found | O currículo está disponível no endereço próprio da Praxis. |
| row validation | Toda experiência precisa de um cargo. / Toda formação precisa do nome do curso. / Todo curso precisa de um nome. |
| save fallback | Não foi possível salvar. Suas alterações continuam na tela. |
| export | Não foi possível gerar o arquivo. Tente novamente. |

Keep role=status on shell message, invitation, photo, profile and save feedback. Search sentence has aria-live polite. No live role on account toggle error, résumé loading/error hint, progress metrics, next steps, word count, headline suggestions, review tips or suggestion cards. Flag these for the owner.

## Delivery and comparison

Use lowercase dynamic accounts.js and resume.js, keep the single preloaded standalone-runtime.js. Audit duplicated inputs via esbuild metafile. Keep mutable motion timers in one instance for React entries. Use generated external CSS for skill weights. Keep Radar, PDF, Watchdog and mail lazy. No changes to protected sources.

T-05 uses reviewed base observations in CI. Run the profile verifier against built main and head with identical synthetic previews, compare normalized DOM, text, controls, focus, dialogs, navigation, ordered requests, bodies and downloads. Normalize generated IDs consistently. No image tolerance. Explicitly document any required no-loss exceptions. Scenarios:

1. accounts — invalid email, valid invitation, duplicate, cancel/accept pause and restore, refresh.
2. member — own edits, no invitation controls, denied direct invite and injected account selector.
3. denial — missing role and reader without write controls.
4. profile — ordinary and private fields, conflict from second context, decline and accept reload.
5. photo — generated PNG, no early transfer, reject malformed and oversized, 413 retry, save and remove.
6. sections — all tabs, invalid and restored section, arrows, history, back/forward and focus.
7. dirty — switch, redraw, failed save, identical retry, navigation guard and revision advance.
8. entries — month, current, ordering, dismissed and accepted removal, course and education validation.
9. skills — chips, languages, skill levels, suggestion add and remove.
10. suggestions — empty, absent, declined and accepted summary, headline and description.
11. conflict — two contexts saving one résumé and persisted readback.
12. markdown — dirty refusal, successful download, exact bytes, type and filename, failed export.
13. preferences — preference save, opportunity match and order, both deep links.
14. faults — 401, 403, 405, 409, 413, 429, 500, 503, abort, invalid JSON, delayed and reversed responses.
15. pending — edits during save and personal data across switches.
16. local — print and Gemini gesture with external calls stubbed.

## Reference maintenance

Build a clean, reviewed legacy checkout at e3202eb. Set PRAXIS_TEST_CHROMIUM to an absolute Chrome path. Run `node scripts/ui-profile-check.mjs --reference --base /path/to/built-main`. Review the full base observations in dist/profile-scenarios and the diff of tests/profile-observations.json before committing. Each checkpoint retains separate SHA-256 fingerprints for visible text and the whole normalized DOM observation, requests, dialog text and scenario-specific data. Discard random identity values by first use, attribute order and duplicate input value attributes, keeping actual live values. The generated image is validated locally and replaced by a marker after comparing retries. The download fingerprint is computed over raw bytes. Run `node scripts/ui-profile-check.mjs --verify` for the committed reference, or `node scripts/ui-profile-check.mjs --base /path/to/built-main --head .` to record both sides. Add --migrated after activation. Never refresh from the candidate to resolve a difference.

## Implementation decisions and deviations (round S6-R02)

Each item below is a deliberate difference from legacy or from this note. The reviewed observations still match legacy because the captures stop before the difference or the difference is not visible in a capture; the migrated-only assertions that prove each one are named.

- **Role-based write controls (owner decision).** Only an owner or member session renders profile, photo, résumé or invitation controls. A reader, editor or unknown role sees the résumé heading with “Sua conta não está ativa para editar o currículo.” and the account card without the profile; no personal read is made. Legacy showed the controls and let the server refuse. Proof: `denial` scenario, migrated block.
- **Unusable replies (corrected in S6-R03).** A 2xx save reply confirms a write only when it carries the next revision and equals the canonical form of exactly what was sent (`ui/personal-replies.ts` mirrors `details()`/`privateDetails()` in `src/personal-profile.mjs` and `parseResume()` in `src/resume.mjs`; blank profile fields are legitimately omitted, text is trimmed, e-mail lower-cased, links and CPF canonicalized). A photo save is confirmed only by the echo of the photo sent, or `null` after a removal. Reads are checked for shape: a malformed photo read keeps the picker closed, a malformed profile or résumé read is a failed read. Anything else keeps inputs, revision, dirty guard and retry, and nothing is sent again without a click; a reply lost after a genuine commit leaves the next explicit save to meet the server's conflict. Legacy stored `{}` as the profile, took an undefined revision from a malformed résumé save and showed “Foto removida.” for an empty photo reply. Proof: `replies`, `profilefaults`, the migrated block of `faults`, and `tests/personal-replies.test.mjs`, which runs the same payloads through the server functions.
- **Edits made during a pending résumé save.** If the draft changed while the PUT was in flight, the edits stay on screen, the guard stays armed, only the revision advances, and the save bar reads “Currículo salvo. As alterações feitas durante o salvamento ainda não foram salvas.” This string is new and needs owner review. Proof: `pending` scenario.
- **Confirmed reload (corrected in S6-R04).** From the confirmation of “Carregar perfil salvo” until its read settles, the profile's fields, save and reload are disabled, and the read applies only to the edit generation that was confirmed. A declined dialog reads nothing; a failed or invalid read keeps the inputs, the conflict message and the reload for retry, and writes nothing. Proof: `reload` (Accounts and Dados pessoais).
- **Profile read contract (corrected in S6-R04).** A GET me/profile reply must match `getPersonalProfile`: `revision`, `details` with known fields and types, a boolean `private_available` and a `private_details` object of known string fields, empty when storage is unavailable. Anything else is a failed read and is never rendered as editable data, because a save replaces the encrypted group with what the inputs hold. Write acknowledgment is checked separately and may omit the private group when none was submitted. Proof: `privateread` and `privatedados` (eleven faults each, with the no-fault control) and `tests/personal-replies.test.mjs`.
- **Unsaved profile edits across sections (corrected in S6-R03).** The profile is still rebuilt and re-read on each visit to dados, as legacy does. A shared holder that outlives the editor keeps the stored record, an edit generation counter and the last saved generation. A rendering owns the snapshot only after it has shown values; one that retires before its read answers never writes it, and its late read is ignored. A save that answers after newer edits takes the revision it produced (its own write, so no external change is skipped) and leaves the newer edits unsaved; a competing session still meets the server's revision check. A chosen but unsaved photo file cannot be restored by a browser and is dropped, as in legacy. Proof: `pending` and `noloss` (held, failed, retired and repeated reads; private fields enabled; an older save answering with the panel open and with it away; a second explicit save; a competing session).
- **Skill-area weights (corrected in S6-R03).** The React résumé writes `data-weight`, and the build appends 200 generated rules to `praxis.css` (`[data-weight="1"]` to `"200"`; 200 is 50 skills at level 4, the most a valid résumé can reach), following the existing match-width rules. No `style` attribute is written and the CSP is unchanged. The markup differs from legacy here by design; the `weights` scenario compares computed `flex-grow` and widths with `main` at 1200 and 390 px instead.
- **Print area.** The `aria-hidden` print article is created under `body` and filled imperatively with `textContent`, as legacy does, so no portal export is added to the shared runtime.
- **Duplicated inputs.** `accounts.js` and `resume.js` each bundle the profile editor and photo encoder, and `resume.js` bundles the assist and handoff helpers that `handoff.js` also bundles. React itself is shared through `standalone-runtime.js`. Sizes are in the stage 6 audit.
- **Invalid email in the invitation form.** The `required type=email` field makes the browser block the submit event, so the handler's `checkValidity()` is unreachable from the interface; it is kept for parity.

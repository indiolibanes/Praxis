# Personal Radar — Stage 7 contract

## Ownership and loading

Only /?view=radar belongs to this route. Shell imports ./Radar via fixedReactImports as /assets/personal-radar.js independently of the session read. No static dependency except the already preloaded standalone-runtime.js. Keep the legacy radar.js entry with splitting. Build ui/radar-extract.ts as a separate entry radar-extract.js in the splitting build. Resolve its dynamic import externally in the React build. Shared fflate code may live in a radar-[A-Z0-9]+.js dependency. Only a successful upload imports extraction. DOCX stops there. PDF imports the hashed PDF.js module and loads /assets/radar-pdf.mjs from self. All fixed names match [a-z0-9.-]+. Verify the graph, including unrequested legacy-only modules, and requests through the real middleware. No change to CSP, preload or worker.

Shell owns the title, navigation, status, hidden actions and results wrapper. Skip enter, early navigation, authenticated mode and account pill on Radar as the legacy dispatcher does. Leave initial title and current markers alone unless the session confirms a pilot member. Then set Radar Pessoal · Praxis and aria-current=page on data-praxis-radar before the profile read. Preserve collection_denied for missing Praxis role. Reject any non-member or personalRadar !== true before fetching data. The shell status displays O Radar Pessoal está disponível para contas convidadas no piloto. and results contain Voltar para a Praxis (/). No write or file controls. Verify owner, reader, editor, unknown, pilot off, missing bucket and paused member. Test identity rejection at the gate separately from UI session doubles. Check two members in a shared database and bucket, including previous values after each denied write. The member pilot is independent of Accounts permissions.

## Network and local state

One GET /api/praxis/v1/session. Only a pilot follows it with one GET profile under /api/praxis-radar/v1/. All calls use requestPraxis, same-origin credentials, no-store, manual redirects and Accept application/json. No key or automatic retry. Status clears after render. Initial errors stay in the shell status. Capture ordered methods, paths, header values and SHA-256 of bodies.

Uncontrolled inputs preserve edits and native validity across local updates. Split on commas, trim, discard blanks. Submit validates roles, states and contracts before any call. PUT profile application/json in order roles, states, cities, contracts, skills, email (boolean), hour (Number), timezone, revision. Disable submit through the subsequent GET profile. Use the PUT result's revision for the next save. On failure including 409 preserve values, report error, no GET. Success replaces jobs only, closing details. GET failure appends the reload hint to the old jobs. No programmatic focus. Full navigation retires the document.

Select transfers nothing. Salvar currículo disables itself and picker through extraction. PUT resume sends raw file bytes once, X-Praxis-Filename encodeURIComponent(name), Content-Type application/pdf or application/vnd.openxmlformats-officedocument.wordprocessingml.document by suffix. Baixar {name} is a plain noreferrer link to resume. Remover currículo disables itself during one DELETE resume. Success clears picker, file and panel. Failed requests restore controls without replacing the previous file. The owner approved one departure: legacy allows removal during extraction and later appends stale suggestions. Invalidate the pending extraction on successful removal, leaving Currículo removido. visible. Keep suggestions when removal fails. Usar sugestões updates only the skills input (case-sensitive Set of split current values then suggestions, first 20), disables itself and never saves.

## Upload matrix

Run every browser case initially and over a stored file with suggestions. Compare SHA-256 via a separate authenticated GET before and after, excluded from the page trace. Rejections preserve previous digest, link and panel or initial absence. Stored replacements replace the link and clear old suggestions. No rollback for unreadable files.

| Input in validation order | Calls | Outcome | Additional code |
|---|---|---|---|
| Empty selection | 0 | Selecione um currículo. | none |
| 5 MiB + 1, even wrong suffix | 0 | O currículo deve ter até 5 MB. | none |
| txt, doc, no suffix | 0 | Selecione um arquivo PDF ou DOCX. | none |
| Wrong PDF magic, 141-character PDF/DOCX name, invalid ZIP, missing XML, declared XML over 4,000,000 | PUT 400 | Confira os campos preenchidos ou o formato do arquivo. | none |
| Simulated unavailable storage | PUT 503 | O serviço está temporariamente indisponível. | none |
| Exactly 5 MiB PDF with matches | PUT 200 | stored, suggestions | extraction, PDF.js, worker |
| PDF without matches, truncated PDF with magic, only match on page 13 or after character 12,000 | PUT 200 | stored, manual | extraction, PDF.js, worker |
| Valid DOCX with matches | PUT 200 | stored, suggestions | extraction only |
| DOCX with DOCTYPE, ENTITY, invalid UTF-8 or match after 100,000 characters | PUT 200 | stored, manual | extraction only |

Node gate cases also cover slash, control character, MIME mismatch and direct 413. Keep stopAtErrors true, useWasm false, isEvalSupported false, disableFontFace true, enableXfa false, at most 12 pages, 12,000 characters each and task.destroy in finally. Filter word/document.xml before decompression at originalSize <= 4,000,000. Fatal UTF-8, refuse declarations, parse application/xml, collect local t elements, slice 100,000, normalize NFKD, strip marks and lowercase. Keep the nine patterns and order.

## Markup and copy

Results.praxis-radar contains h2.praxis-heading, résumé section (h3, label.radar-input and file input accepting .pdf,.docx, div for link, removal and suggestion paragraph, upload), p[role=status], form, jobs section. All buttons use praxis-button. Form has h3, role input (required, 810), state fieldset MS/SP, cities (1620), contract fieldset clt/pj/gig, skills (1620), daily email, hour (required 7–22), timezone select and submit. Jobs has h3, count, optional truncation, details with summary, source list and three noreferrer links, article.praxis-item.radar-job per result with heading, company/location/contract/source, description, optional compensation, eligibility, deadline, match, publication, verification and original link. Format dates pt-BR in profile timezone. Neither counts nor panel nor reload hint have their own live region. Shell status and feedback do.

The following verbatim source literals are the copy inventory, including fragments joined around dynamic values. Redirects map to authentication_required. Non-JSON 200/401, 403, 405, 429 and 503 map to authentication_required, collection_denied, read_only, rate_limited and service_unavailable respectively, otherwise operation_failed. Non-OK JSON uses error. Unknown failures use the Radar fallback.


### radar.js

- `CLT`
- `PJ`
- `Bicos e serviços avulsos`
- `O Radar Pessoal está indisponível no momento.`
- `Conferida`
- `Consulta parcial`
- `Falha de consulta`
- `Conferindo`
- `O currículo deve ter até 5 MB.`
- `Confira os campos preenchidos ou o formato do arquivo.`
- `O perfil mudou em outra aba. Recarregue a página antes de salvar.`
- `Oportunidades`
- `Salve a busca para ver oportunidades.`
- ` oportunidade encontrada`
- ` oportunidades encontradas`
- `A consulta de hoje ainda está pendente ou incompleta.`
- `Nenhum resultado nos dados conferidos. A consulta de algumas fontes está incompleta.`
- `Nenhuma oportunidade para os filtros selecionados.`
- `Mostrando as primeiras `
- `. Ajuste os filtros para restringir a busca.`
- `Fontes e última consulta`
- ` · `
- `Páginas de carreira · Coleta aguardando configuração`
- ` · Integração pendente`
- `Buscar no Indeed`
- `Buscar no InfoJobs`
- `Abrir Contrata+Brasil`
- `praxis-item radar-job`
- ` / `
- `Vínculo a confirmar`
- `Prazo: `
- `Correspondência: `
- `Publicada em `
- `Conferida em `
- `Abrir anúncio original`
- `Radar Pessoal`
- `Currículo`
- `PDF ou DOCX, até 5 MB`
- `Minha busca`
- `Cargos, separados por vírgula`
- `, `
- `Onde buscar`
- `Mato Grosso do Sul`
- `São Paulo`
- `Cidades, se quiser limitar a busca`
- `Tipo de trabalho`
- `Competências para priorizar, separadas por vírgula`
- `Receber resumo diário em `
- `Hora do resumo`
- `Fuso horário`
- `America/Campo_Grande`
- `America/Sao_Paulo`
- `Salvar busca e alertas`
- `Baixar `
- `Remover currículo`
- `DELETE`
- `Currículo removido.`
- `Salvar currículo`
- `Selecione um currículo.`
- `Selecione um arquivo PDF ou DOCX.`
- `PUT`
- `Content-Type`
- `X-Praxis-Filename`
- `Currículo salvo. Você pode informar as competências abaixo.`
- `Encontramos no currículo: `
- `. `
- `Usar sugestões`
- `Revise as competências abaixo e salve a busca.`
- `Currículo salvo. Confira as sugestões extraídas.`
- `Informe um cargo, um estado e um tipo de trabalho.`
- `Busca salva. Resumo diário ativado.`
- `Busca salva. Resumo diário pausado.`
- `Recarregue a página para ver os resultados com os novos filtros.`
- `O Radar Pessoal está disponível para contas convidadas no piloto.`
- `Voltar para a Praxis`
- `Radar Pessoal · Praxis`

### http.js

- `Entre no Praxis para consultar esta coleção.`
- `Renove a sessão do Praxis para continuar.`
- `Sua sessão expirou. Renove o acesso para continuar.`
- `Esta conta não tem permissão para consultar a coleção.`
- `Este endereço não está habilitado para a Praxis.`
- `A Praxis está em modo somente leitura.`
- `Aguarde um minuto antes de tentar novamente.`
- `O serviço está temporariamente indisponível.`
- `O serviço encontrou um erro ao consultar os dados.`
- `O registro solicitado não está disponível.`
- `A comunicação com o Praxis falhou. Tente novamente.`
- `Content-Type`

### radar-resume.js

- `NFKD`
- `NR-10`
- `NR-35`
- `SEP`
- `Comandos elétricos`
- `Manutenção industrial`
- `Instalações elétricas`
- `Energia solar`
- `Automação industrial`
- `Montagem de painéis`

## R02 — mutually exclusive file writes (owner approved)

During PUT resume or DELETE resume disable the file input and both write controls. After PUT resolves the extractor still owns the picker and upload button, but removal becomes available immediately. During a simultaneous extraction and deletion, finishing either operation does not release controls still owned by the other. A failed write leaves the previous file and permits a new explicit attempt. No additional API calls, changed headers, storage policy or lock across documents. Search submission is independent.

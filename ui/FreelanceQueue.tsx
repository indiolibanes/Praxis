import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestPraxis } from './http';
import { settle } from './motion';

const api = '/api/praxis/v1/freelance';
const documents = '/api/praxis/v1/documents';
type State = 'pending' | 'prepared' | 'approved' | 'discarded' | 'submitted';
type Item = { id: string; url: string; title: string; brief: string; budget: string; connects: number | null;
  state: State; revision: number; proposal: string | null; resume_id: string | null; resume_name: string | null };
type Queue = { day: string; limit: number; queued: number; items: Item[]; history: Item[] };
type Doc = { id: string; name: string; category: string; readOnly?: boolean; size: number };
type DocPage = { items: Doc[]; cursor: string | null; mirror?: boolean };
const terms: [RegExp, string][] = [
  [/\b(ux writing|ux writer)\b/i, 'UX writing'],
  [/\b(copywriting|copywriter|website copy)\b/i, 'copywriting'],
  [/\b(creative writing|escrita criativa)\b/i, 'creative writing'],
  [/\b(academic writing|escrita academica)\b/i, 'academic writing'],
  [/\b(content writing|redacao|redator)\b/i, 'content writing'],
  [/\b(information architecture|arquitetura da informacao)\b/i, 'information architecture'],
  [/\b(content strategy|estrategia de conteudo)\b/i, 'content strategy'],
  [/\b(taxonomy|taxonomia)\b/i, 'taxonomy'],
  [/\b(visual design|design visual)\b/i, 'visual design'],
  [/\b(web design|design web)\b/i, 'web design'],
  [/\b(ui design|interface design|design de interface)\b/i, 'interface design'],
  [/\b(editorial design|design editorial)\b/i, 'editorial design'],
  [/\b(typography|tipografia)\b/i, 'typography'],
  [/\b(scriptwriting|roteiro|roteirista)\b/i, 'scriptwriting'],
];
const normalize = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const labels = {
  pt: {
    heading: 'Fila freelance', lead: 'Até cinco projetos por dia para revisar. Nenhuma proposta é enviada pela Praxis.',
    intake: 'Cadastrar projeto', source: 'Origem', manual: 'Encontrei no Upwork', alert: 'Alerta oficial do Upwork', title: 'Título', url: 'Link direto do projeto', brief: 'Descrição do projeto', budget: 'Orçamento informado', connects: 'Connects (se informado)', add: 'Adicionar à fila',
    today: 'Revisão de hoje', refill: 'Preparar fila de hoje', queued: 'Na próxima revisão', empty: 'Nenhum projeto na fila de hoje. Adicione um anúncio do Upwork para começar.', history: 'Histórico',
    resume: 'Currículo do Drive', select: 'Selecione o currículo correspondente', load: 'Ler currículo e criar rascunho em inglês', edit: 'Proposta (revise antes de salvar)', save: 'Salvar rascunho', approve: 'Aprovar para envio manual', confirm: 'Li a proposta salva e conferi os dados, o orçamento e os Connects.', discard: 'Descartar', open: 'Abrir no Upwork', copy: 'Copiar proposta', sent: 'Registrar envio feito por mim', sentConfirm: 'Confirmo que enviei pessoalmente no Upwork.', saved: 'Operação registrada.', duplicate: 'Esse projeto já está na fila ou no histórico.', unknown: 'Não informado', error: 'Não foi possível concluir. Atualize a fila ou verifique o Drive.', docs: 'O Drive deve estar conectado. Apenas arquivos PDF e DOCX autorizados são exibidos.', loading: 'Consultando a fila…', original: 'Descrição original', matches: 'Termos encontrados no currículo e no anúncio', noMatches: 'Nenhum termo correspondente detectado. Revise e acrescente evidências reais antes de aprovar.', states: {pending:'Pendente',prepared:'Rascunho salvo',approved:'Aprovado',discarded:'Descartado',submitted:'Enviado por você'}
  },
  en: {
    heading: 'Freelance queue', lead: 'Review up to five projects a day. Praxis never submits proposals.',
    intake: 'Add project', source: 'Source', manual: 'Found on Upwork', alert: 'Official Upwork alert', title: 'Title', url: 'Direct project URL', brief: 'Project description', budget: 'Listed budget', connects: 'Connects (if listed)', add: 'Add to queue',
    today: 'Today’s review', refill: 'Prepare today’s queue', queued: 'Waiting for review', empty: 'No projects today. Add an Upwork listing to get started.', history: 'History',
    resume: 'Drive résumé', select: 'Choose the relevant résumé', load: 'Read résumé and draft in English', edit: 'Proposal (review before saving)', save: 'Save draft', approve: 'Approve for manual submission', confirm: 'I reviewed the saved proposal, facts, budget and Connects.', discard: 'Discard', open: 'Open on Upwork', copy: 'Copy proposal', sent: 'Record my manual submission', sentConfirm: 'I confirm I personally submitted on Upwork.', saved: 'Saved.', duplicate: 'This project is already in the queue or history.', unknown: 'Not specified', error: 'Could not complete the action. Refresh or check Drive.', docs: 'Drive must be connected. Only authorized PDF and DOCX files appear.', loading: 'Loading queue…', original: 'Original description', matches: 'Terms found in both résumé and listing', noMatches: 'No matching terms detected. Review and add genuine evidence before approving.', states: {pending:'Pending',prepared:'Draft saved',approved:'Approved',discarded:'Discarded',submitted:'Submitted by you'}
  },
  it: {
    heading: 'Coda freelance', lead: 'Rivedi fino a cinque progetti al giorno. Praxis non invia proposte.',
    intake: 'Aggiungi progetto', source: 'Origine', manual: 'Trovato su Upwork', alert: 'Avviso ufficiale di Upwork', title: 'Titolo', url: 'Link diretto del progetto', brief: 'Descrizione del progetto', budget: 'Budget indicato', connects: 'Connects (se indicati)', add: 'Aggiungi alla coda',
    today: 'Revisione di oggi', refill: 'Prepara la coda di oggi', queued: 'In attesa di revisione', empty: 'Nessun progetto oggi. Aggiungi un annuncio Upwork per iniziare.', history: 'Cronologia',
    resume: 'Curriculum da Drive', select: 'Scegli il curriculum pertinente', load: 'Leggi il curriculum e prepara una bozza in inglese', edit: 'Proposta (rivedi prima di salvare)', save: 'Salva bozza', approve: 'Approva per invio manuale', confirm: 'Ho verificato la proposta salvata, i dati, il budget e i Connects.', discard: 'Scarta', open: 'Apri su Upwork', copy: 'Copia proposta', sent: 'Registra il mio invio manuale', sentConfirm: 'Confermo di aver inviato personalmente su Upwork.', saved: 'Salvato.', duplicate: 'Il progetto è già nella coda o nella cronologia.', unknown: 'Non indicato', error: 'Operazione non riuscita. Aggiorna o controlla Drive.', docs: 'Drive deve essere connesso. Sono mostrati solo PDF e DOCX autorizzati.', loading: 'Caricamento della coda…', original: 'Descrizione originale', matches: 'Termini presenti nel curriculum e nell’annuncio', noMatches: 'Nessuna corrispondenza rilevata. Rivedi e aggiungi prove reali prima di approvare.', states: {pending:'In attesa',prepared:'Bozza salvata',approved:'Approvato',discarded:'Scartato',submitted:'Inviato da te'}
  }
};
const language = new URLSearchParams(location.search).get('lang');
const t = language === 'en' ? labels.en : language === 'it' ? labels.it : labels.pt;
const post = <T,>(path: string, data: object) => requestPraxis<T>(api + path, {
  method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
});
const blank = { url:'', title:'', brief:'', budget:'', connects:'', source:'manual' };

async function listResumes() {
  const result: Doc[] = [];
  let cursor: string | null = null;
  const seen = new Set<string>();
  for (let n = 0; n < 10; n++) {
    const page: DocPage = await requestPraxis<DocPage>(documents + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
    if (page.mirror !== true) throw new Error('Drive mirror required');
    for (const doc of page.items) {
      if ((doc.category === 'resume' || doc.readOnly) && /\.(pdf|docx)$/i.test(doc.name) && doc.size > 0 && doc.size <= 30_000_000 &&
        !result.some(previous => previous.id === doc.id)) result.push(doc);
    }
    cursor = page.cursor;
    if (!cursor) return result;
    if (seen.has(cursor)) throw new Error('Invalid cursor');
    seen.add(cursor);
  }
  throw new Error('Document pagination limit');
}

async function readDriveResume(doc: Doc) {
  const response = await fetch(documents + '/' + encodeURIComponent(doc.id), {credentials:'same-origin', cache:'no-store', redirect:'manual'});
  if (!response.ok || response.headers.get('Content-Type') !== 'application/octet-stream') throw new Error('Unavailable résumé');
  const bytes = await response.blob();
  if (bytes.size > 30_000_000) throw new Error('File size limit');
  const { readResumeText } = await import('./radar-extract');
  const resume = normalize(await readResumeText(new File([bytes], doc.name)));
  if (!resume.trim()) throw new Error('No extractable text');
  return resume;
}

function draftForPosting(resume: string, item: Item) {
  const listing = normalize(item.title + ' ' + item.brief);
  const matches = terms.filter(([pattern]) => pattern.test(resume) && pattern.test(listing)).map(([, name]) => name);
  // An excerpt may be relevant but is not evidence of expertise, years, or a qualification.
  // Keep claims modest, omit private CV details, and leave final wording to the owner.
  const proposal = 'Hello,\n\nI’m interested in your project: ' + item.title + '.\n\n' +
    (matches.length ? 'My résumé mentions ' + matches.join(', ') + '. I would be happy to clarify how that relates to your specific needs.\n\n' :
      'I would like to understand the scope before making commitments about the work.\n\n') +
    'Could you share the expected deliverables, preferred timeline, and any examples or guidelines? I can then suggest a clear approach and confirm the scope.\n\nThank you for considering my proposal.';
  return { proposal, matches };
}

function Review({ item, docs, reload }: { item: Item; docs: Doc[]; reload: () => Promise<void> }) {
  const [resume, setResume] = useState(item.resume_id ?? '');
  const [proposal, setProposal] = useState(item.proposal ?? '');
  const [matches, setMatches] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const terminal = item.state === 'submitted' || item.state === 'discarded';
  const dirty = resume !== (item.resume_id ?? '') || proposal.trim() !== (item.proposal ?? '');
  const approved = item.state === 'approved' && !dirty;
  async function run(action: string) {
    setBusy(true); setMessage('');
    try {
      await post('/decision', {id:item.id, revision:item.revision, action, resume_id:resume, proposal, confirm});
      await reload();
    } catch { setMessage(t.error); } finally { setBusy(false); }
  }
  async function draft() {
    const doc = docs.find(file => file.id === resume);
    if (!doc) return;
    setBusy(true); setMessage(''); setConfirm(false);
    try {
      const result = draftForPosting(await readDriveResume(doc), item);
      setProposal(result.proposal); setMatches(result.matches);
    } catch { setMessage(t.error); } finally { setBusy(false); }
  }
  return <article className="praxis-card">
    <p className="overline">Upwork · {t.states[item.state]}</p>
    <h3>{item.title}</h3>
    <p>{t.budget}: {item.budget || t.unknown} · Connects: {item.connects ?? t.unknown}</p>
    <a className="praxis-button" href={item.url} target="_blank" rel="noopener noreferrer">{t.open}</a>
    <details><summary>{t.original}</summary><p className="praxis-answer">{item.brief}</p></details>
    {!terminal && <fieldset disabled={busy} className="praxis-filters">
      <label>{t.resume}<select value={resume} onChange={event => {setResume(event.currentTarget.value);setConfirm(false);setProposal('');setMatches(null);}}>
        <option value="">{t.select}</option>
        {item.resume_id && !docs.some(doc => doc.id === item.resume_id) && <option value={item.resume_id} disabled>{item.resume_name}</option>}
        {docs.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
      </select></label>
      <button type="button" className="praxis-button" disabled={!docs.some(doc => doc.id === resume)} onClick={() => void draft()}>{t.load}</button>
      {matches !== null && <p className="control-hint">{matches.length ? t.matches + ': ' + matches.join(', ') : t.noMatches}</p>}
      <label>{t.edit}<textarea rows={8} maxLength={12000} value={proposal} onChange={event => {setProposal(event.currentTarget.value);setConfirm(false);}} /></label>
      <button type="button" className="praxis-button" disabled={!dirty || proposal.trim().length < 20 || !docs.some(doc => doc.id === resume)} onClick={() => void run('prepare')}>{t.save}</button>
      {item.state === 'prepared' && !dirty && <><label className="praxis-check"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.currentTarget.checked)} />{t.confirm}</label>
        <button type="button" className="praxis-button" disabled={!confirm} onClick={() => void run('approve')}>{t.approve}</button></>}
      {approved && <><button type="button" className="praxis-button" onClick={() => void navigator.clipboard.writeText(item.proposal ?? '').then(() => setMessage(t.saved)).catch(() => setMessage(t.error))}>{t.copy}</button>
        <label className="praxis-check"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.currentTarget.checked)} />{t.sentConfirm}</label>
        <button type="button" className="praxis-button" disabled={!confirm} onClick={() => void run('record-submission')}>{t.sent}</button></>}
      <button type="button" className="praxis-button" onClick={() => void run('discard')}>{t.discard}</button>
    </fieldset>}
    {terminal && item.proposal && <details><summary>{t.edit}</summary><p className="praxis-answer">{item.proposal}</p></details>}
    <p role="status">{message}</p>
  </article>;
}

export function FreelanceQueue({ section }: { section: HTMLElement }) {
  const [queue, setQueue] = useState<Queue>();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [docsMessage, setDocsMessage] = useState('');
  const [batchResume, setBatchResume] = useState('');
  const inFlight = useRef(false);
  const reload = async () => { setQueue(await requestPraxis<Queue>(api)); };
  useLayoutEffect(() => { document.title = t.heading + ' · Praxis'; settle(section); }, [section]);
  useEffect(() => {
    let active = true;
    void requestPraxis<Queue>(api).then(data => { if (active) setQueue(data); }).catch(() => { if (active) setMessage(t.error); });
    void listResumes().then(data => { if (active) setDocs(data); }).catch(() => { if (active) setDocsMessage(t.docs); });
    return () => { active = false; };
  }, []);
  async function intake() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try {
      const result = await post<{created:boolean}>('/intake', {...form, platform:'upwork', connects:form.connects === '' ? null : Number(form.connects)});
      setForm(blank); setMessage(result.created ? t.saved : t.duplicate); await reload();
    } catch { setMessage(t.error); } finally { inFlight.current = false; setBusy(false); }
  }
  async function refill() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try { setQueue(await post<Queue>('/day', {})); } catch { setMessage(t.error); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function prepareBatch() {
    if (inFlight.current || !queue) return;
    const doc = docs.find(file => file.id === batchResume);
    if (!doc) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try {
      const text = await readDriveResume(doc);
      for (const item of queue.items.filter(item => item.state === 'pending')) {
        const { proposal } = draftForPosting(text, item);
        await post('/decision', {id:item.id, revision:item.revision, action:'prepare', resume_id:doc.id, proposal});
      }
      setMessage(t.saved);
    } catch { setMessage(t.error); }
    finally {
      try { await reload(); } catch { setMessage(t.error); }
      inFlight.current = false; setBusy(false);
    }
  }
  return <>
    <h2 className="praxis-heading">{t.heading}</h2>
    <p>{t.lead}</p>
    <p className="control-hint">Upwork · <a href="https://www.upwork.com/nx/search/jobs/" target="_blank" rel="noopener noreferrer">{t.open}</a></p>
    <details className="opportunity-filter-panel"><summary>{t.intake} · Upwork</summary>
      <form className="praxis-filters" onSubmit={event => {event.preventDefault();void intake();}}>
        <label>{t.source}<select value={form.source} onChange={event => setForm({...form,source:event.currentTarget.value})}><option value="manual">{t.manual}</option><option value="official_alert">{t.alert}</option></select></label>
        <label>{t.url}<input type="url" required maxLength={2048} value={form.url} onChange={event => setForm({...form,url:event.currentTarget.value})} /></label>
        <label>{t.title}<input required minLength={3} maxLength={200} value={form.title} onChange={event => setForm({...form,title:event.currentTarget.value})} /></label>
        <label>{t.brief}<textarea required rows={5} minLength={15} maxLength={12000} value={form.brief} onChange={event => setForm({...form,brief:event.currentTarget.value})} /></label>
        <label>{t.budget}<input maxLength={100} value={form.budget} onChange={event => setForm({...form,budget:event.currentTarget.value})} /></label>
        <label>{t.connects}<input type="number" min={0} max={1000} step={1} value={form.connects} onChange={event => setForm({...form,connects:event.currentTarget.value})} /></label>
        <button className="praxis-button" type="submit" disabled={busy}>{t.add}</button>
      </form>
    </details>
    <p role="status">{message || (!queue ? t.loading : '')}</p>
    {docsMessage && <p role="status">{docsMessage}</p>}
    {queue && <>
      <h3 className="praxis-subheading">{t.today} · {queue.day}</h3>
      <p>{queue.items.length}/{queue.limit} · {t.queued}: {queue.queued}</p>
      <button type="button" className="praxis-button" disabled={busy} onClick={() => void refill()}>{t.refill}</button>
      {queue.items.some(item => item.state === 'pending') && docs.length > 0 && <fieldset disabled={busy} className="praxis-filters">
        <label>{t.resume}<select value={batchResume} onChange={event => setBatchResume(event.currentTarget.value)}>
          <option value="">{t.select}</option>
          {docs.map(doc => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
        </select></label>
        <button type="button" className="praxis-button" disabled={!batchResume} onClick={() => void prepareBatch()}>
          {language === 'en' ? 'Prepare today’s pending drafts' : language === 'it' ? 'Prepara le bozze di oggi' : 'Preparar rascunhos pendentes de hoje'}
        </button>
      </fieldset>}
      {!queue.items.length && <p>{t.empty}</p>}
      <div className="praxis-list">{queue.items.map(item => <Review key={item.id + ':' + item.revision} item={item} docs={docs} reload={reload} />)}</div>
      {queue.history.length > 0 && <details><summary>{t.history}</summary><div className="praxis-list">{queue.history.map(item => <Review key={item.id + ':' + item.revision} item={item} docs={docs} reload={reload} />)}</div></details>}
    </>}
  </>;
}

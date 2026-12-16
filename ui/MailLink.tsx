import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestPraxis } from './http';
import { activeStatuses, mailStatuses } from '../src/domain/mail-link-contract';
import { messageReference, suggest, templates } from '../src/domain/mail-application-rules';
import type { Message, Draft } from './mail-copy';
import type { Application } from './Overview';
import { api, cancel, confirm, failure, locale, readOnly, recorded, remove, title, tr, unlink, warning, type Link } from './mail-links';

type App = Application & {revision:number};
type Props = {reader:boolean; mailbox:string; message:Message; reply:string|undefined; compose:(draft:Draft)=>void};
type Action = 'link'|'record'|'unlink'|'draft';
type Answer = {id:string;title:string;content:string};
const actions = {
  link:tr('Vincular à candidatura','Link to application','Collega alla candidatura'),
  record:tr('Registrar retorno','Record reply','Registra risposta'),
  draft:tr('Preparar resposta','Draft reply','Prepara risposta'), unlink,
};
const labels:Record<string,string> = {
  submitted:tr('Enviada','Submitted','Inviata'), screening:tr('Triagem','Screening','Selezione'),
  interview:tr('Entrevista','Interview','Colloquio'), technical_assessment:tr('Teste técnico','Technical assessment','Prova tecnica'),
  offer:tr('Proposta','Offer','Offerta'), rejected:tr('Não aprovada','Rejected','Rifiutata'),
  closed_without_response:tr('Encerrada sem resposta','Closed without response','Chiusa senza risposta'),
  domain:tr('domínio','domain','dominio'), role:tr('cargo','role','ruolo'), company:tr('empresa','company','azienda'),
};
const describe = (app:App) => '#'+app.reference_number+' · '+(app.company_name||'')+' · '+app.role;
const options = [tr('Agradecer','Acknowledge','Ringrazia'),tr('Propor horários','Propose times','Proponi orari'),
  tr('Recusar','Decline','Rifiuta')];
const languages = ['pt-BR','en','it'] as const;

export function MailLink({reader,mailbox,message,reply,compose}:Props) {
  const [apps,setApps] = useState<App[]>([]);
  const [link,setLink] = useState<Link>();
  const [ref,setRef] = useState<string|null>();
  const [error,report] = useState(false);
  const [busy,lock] = useState(false);
  const [action,open] = useState<Action>();
  const [choice,choose] = useState('');
  const [query,search] = useState('');
  const [status,select] = useState('');
  const [language,translate] = useState<typeof languages[number]>(locale);
  const [template,pick] = useState(0);
  const [answers,load] = useState<Answer[]>();
  const [selected,include] = useState<string[]>([]);
  const [times,schedule] = useState(['','']);
  const pending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef('');
  const generation = useRef(0);
  useEffect(()=>{
    if (reader) return;
    let live = true;
    async function refresh() {
      const messageRef = await messageReference(mailbox,message.messageId);
      if (!live) return;
      if (!messageRef) return setRef(null);
      const result = await api<{link: Link | null}>('lookup',{mailboxId:mailbox,messageRef});
      const all:App[] = [];
      let offset: number | null = 0;
      do {
        if (!live) return;
        const page: {items: App[]; next: number | null} = await requestPraxis('/api/praxis/v1/applications?offset='+offset);
        all.push(...page.items);
        offset = page.next;
      } while (offset);
      if (live) {
        setApps(all);
        setLink(result.link ?? undefined);
        setRef(messageRef);
      }
    }
    void refresh().catch(()=>{if (live) report(true);});
    return ()=>{live=false;generation.current++;};
  },[reader,mailbox,message.messageId]);
  useLayoutEffect(()=>{
    if (action) {
      dialog.current?.showModal();
      dialog.current?.querySelector('h3')?.focus();
    }
  },[action]);
  if (reader) return <p data-mail-readonly="">{readOnly}</p>;
  const app = apps.find(a=>a.id===link?.applicationId);
  const active = app && activeStatuses.includes(app.status);
  const {matches,status:signal}:{matches:{item:App;reasons:string[]}[];status:string|null} = suggest(message.subject,message.from[0]?.address||'',apps);
  const suggested = active && signal && signal!==app.status ? signal : '';
  const start = (kind:Action) => {
    generation.current++;
    key.current = crypto.randomUUID();
    choose('');search('');select('');pick(0);translate(locale);include([]);load(undefined);schedule(['','']);
    report(false);
    open(kind);
  };
  function close() {
    generation.current++;
    dialog.current?.close();
    open(undefined);
    report(false);
    heading.current?.focus();
  }
  async function save() {
    if (pending.current) return;
    const current = generation.current;
    pending.current = true;
    lock(true);
    report(false);
    try {
      if (action==='link') {
        const result = await api<Link>('links',{requestId:key.current,applicationId:choice,mailboxId:mailbox,messageRef:ref});
        if (current===generation.current) setLink(result);
      } else if (link && action==='unlink') {
        await remove(link);
        if (current===generation.current) setLink(undefined);
      } else if (link && !link.merged && app && action==='record') {
        const result = await api<{status: string; revision: number}>('links/'+link.linkId+'/events',{requestId:key.current,confirmed:true,
          applicationRevision:app.revision,linkRevision:link.revision,status:status||null});
        if (current===generation.current) {
          setApps(apps.map(a=>a===app ? {...a,status:result.status,revision:result.revision} : a));
          setLink({...link,recorded:1,revision:link.revision+1});
        }
      }
      if (current===generation.current) close();
    } catch {
      if (current===generation.current) report(true);
    } finally {pending.current=false;lock(false);}
  }
  async function knowledge() {
    const current = generation.current;
    try {
      const data = await requestPraxis<{items: Answer[]}>('/api/praxis/v1/knowledge?q=');
      if (current===generation.current) load(data.items);
    } catch {if (current===generation.current) report(true);}
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const preview = templates[language][template]!.replace(/\[(?:opção|option|opzione) ([12])\]/g,(slot,n)=>
    times[Number(n)-1] ? times[Number(n)-1]!.replace('T',' ')+' '+zone : slot);
  const draft = [preview,...(answers||[]).filter(a=>selected.includes(a.id)).map(a=>a.content)].join('\n\n');
  const button = (kind:Action) => <button type="button" className="mail-button" data-action={kind}
    onClick={()=>start(kind)}>{actions[kind]}</button>;
  const ranked = [...matches.map(m=>m.item as App),...apps.filter(a=>!matches.some(m=>m.item===a))];
  return <section data-mail-link="">
    <h4 tabIndex={-1} ref={heading}>{title}</h4>
    {!action && error && <p role="alert">{failure}</p>}
    {ref===null && <p>{tr('Mensagem sem identificador válido. Use o histórico da candidatura.',
      'No valid message identifier. Use application history.','Identificativo non valido. Usa la cronologia della candidatura.')}</p>}
    {ref && (link?.merged ? <>
      <p data-merged-link="">{tr(
        'Esta candidatura foi fundida com outra. Desvincule a mensagem antes de vinculá-la novamente.',
        'This application was merged into another. Unlink the message before linking it again.',
        'Questa candidatura è stata unita a un’altra. Scollega il messaggio prima di collegarlo di nuovo.')}</p>
      <div className="mail-actions">{button('unlink')}</div>
    </> : link ? <>
      <p>{tr('Ligado a candidatura','Linked to application','Collegato alla candidatura')}{' · '}
        {app && <a href={'/?view=applications&app='+app.id+'&lang='+locale}>{describe(app)}</a>}</p>
      {!!link.recorded && <p>{recorded}</p>}
      {link.recorded===0 && suggested && <p>{tr('Sugestão','Suggestion','Suggerimento')+' · '+labels[suggested]}</p>}
      <div className="mail-actions">
        {link.recorded===0 && active && button('record')}
        {reply && button('draft')}{button('unlink')}
      </div>
    </> : <>
      {!!matches.length && signal && <p>{tr('Possível retorno de candidatura','Possible application reply','Possibile risposta alla candidatura')}</p>}
      {button('link')}
    </>)}
    {action && <dialog className="mail-dialog" ref={dialog} aria-labelledby="link-action"
      onCancel={e=>{e.preventDefault();if (!pending.current) close();}}>
      <h3 tabIndex={-1} id="link-action">{actions[action]}</h3>
      <div className="mail-dialog-content">
        {action==='link' && <>
          <label className="mail-field">{tr('Buscar candidatura','Search applications','Cerca candidatura')}
            <input type="search" value={query} onChange={e=>{search(e.target.value);choose('');}} /></label>
          {ranked.filter(a=>describe(a).toLowerCase().includes(query.toLowerCase())).map(a=>{
            const reasons = matches.find(m=>m.item===a)?.reasons;
            return <p key={a.id}><label><input type="radio" name="application" value={a.id} checked={choice===a.id}
              onChange={()=>choose(a.id)} /> {describe(a)}{reasons && ' · '+reasons.map((r:string)=>labels[r]).join(', ')}</label></p>;
          })}
        </>}
        {action==='record' && app && <>
          <p>{describe(app)}</p>
          <label className="mail-field">{tr('Situação','Status','Stato')}
            <select value={status} onChange={e=>select(e.target.value)}>
              <option value="">{tr('Manter situação','Keep status','Mantieni stato')}</option>
              {mailStatuses.map(value=><option key={value} value={value}>{labels[value]}{value===suggested?' ★':''}</option>)}
            </select>
          </label>
          <p>{labels[app.status]+' → '+labels[status||app.status]}</p>
        </>}
        {action==='unlink' && <p>{warning}</p>}
        {action==='draft' && <>
          <label className="mail-field">{tr('Idioma','Language','Lingua')}
            <select value={language} onChange={e=>translate(languages[e.target.selectedIndex]!)}>
              {languages.map(l=><option key={l}>{l}</option>)}
            </select></label>
          <label className="mail-field">{tr('Modelo','Template','Modello')}
            <select value={template} onChange={e=>pick(Number(e.target.value))}>
              {options.map((label,i)=><option key={label} value={i}>{label}</option>)}
            </select></label>
          {template===1 && times.map((time,i)=><label key={i} className="mail-field">
            {tr('Horário','Time','Orario')+' '+(i+1)+' · '+zone}
            <input type="datetime-local" value={time} onChange={e=>schedule(times.map((v,j)=>i===j?e.target.value:v))} /></label>)}
          {!answers && <button className="mail-button" type="button" onClick={()=>void knowledge()}>
            {tr('Ver respostas salvas','View saved answers','Visualizza risposte salvate')}</button>}
          {answers?.map(a=><p key={a.id}><label><input type="checkbox" checked={selected.includes(a.id)}
            onChange={e=>include(e.target.checked?[...selected,a.id]:selected.filter(id=>id!==a.id))} />
            {a.title+' · '+a.content}</label></p>)}
          <p>{draft}</p>
          {draft.length>24000 && <p role="alert">{tr('Reduza o texto para 24.000 caracteres.',
            'Shorten the text to 24,000 characters.','Riduci il testo a 24.000 caratteri.')}</p>}
        </>}
        <p role="status">{error && failure}</p>
        <div className="mail-actions">
          <button className="mail-button" type="button" disabled={busy} onClick={close}>{cancel}</button>
          {action==='draft' && reply ? <button type="button" className="mail-button mail-primary"
            disabled={draft.length>24000 || (template===1 && times.some(t=>!t))} onClick={()=>{
              close();
              compose({to:reply,subject:/^re:/i.test(message.subject)?message.subject:'Re: '+message.subject,
                inReplyTo:message.messageId,text:draft});
            }}>{tr('Abrir rascunho','Open draft','Apri bozza')}</button> :
            <button type="button" className="mail-button mail-primary" disabled={busy || (action==='link'&&!choice)}
              onClick={()=>void save()}>{confirm}</button>}
        </div>
      </div>
    </dialog>}
  </section>;
}

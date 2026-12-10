import { lifecycle, submissionForm } from './praxis-editor.js';
import { messages, requestShare } from './share-http.js';
import { enter, settle } from './praxis-motion.js';
import { facts, row, salaryRange } from './praxis-format.js';
import { captureView, dateLabel, describeRefresh, describeSync, idsOf, radarDay, radarTime } from './praxis-refresh.js';
import indeedLogo from '../assets/indeed.svg?inline';
import { canMatch, matchOpportunity } from './praxis-match.js';
import { experienceMonths } from './praxis-resume-assist.js';
const api = '/api/praxis-opportunities/v1/';
const showHandled = new URLSearchParams(location.search).get('history') === '1';
const states = {new:'Nova',evaluating:'Em análise',favorite:'Favoritada',selected:'Selecionada',submitted:'Candidatura enviada',discarded:'Descartada',closed:'Encerrada',archived:'Arquivada'};
const availability = {open:'Aberta',closed:'Encerrada',unknown:'Não verificada'};
const labels = {seniority:'Senioridade',work_mode:'Modalidade',location:'Localização',professional_area:'Área profissional',employment_type:'Regime',availability:'Disponibilidade',manual_state:'Situação'};
const el = (parent,tag,text,cls) => { const node=document.createElement(tag); if(text != null) node.textContent=String(text); if(cls) node.className=cls; parent.append(node); return node; };
const link = (parent,text,url) => { const node=el(parent,'a',text); node.href=url; return node; };
const displayDate = value => dateLabel(value) || 'Não informada';
const valueLabel = (field,value) => field === 'manual_state' ? states[value] || value : field === 'availability' ? availability[value] || value : value;
const salary = item => salaryRange(item.salary_min, item.salary_max, item.currency, item.salary_period);

// The signed-in person's résumé, when this site offers one. Share has no résumé
// route, so the feed simply shows no match there.
async function careerProfile() {
  try {
    const [saved, profile] = await Promise.all([
      requestShare('/api/praxis/v1/me/resume'),
      requestShare('/api/praxis/v1/me/profile').catch(() => ({ details:{} })),
    ]);
    const details = profile.details ?? {};
    return { resume:saved.resume, details, months:experienceMonths(saved.resume), ready:canMatch(saved.resume, details) };
  } catch { return null; }
}

function matchBlock(parent,match) {
  if(!match) return;
  const box=el(parent,'div',null,'praxis-match'+(match.fit?'':' praxis-match--off'));
  const head=el(box,'p',null,'praxis-match__head');
  const bar=el(head,'span',null,'praxis-match__bar');
  bar.setAttribute('aria-hidden','true');
  el(bar,'span',null,'praxis-match__fill').style.width=match.score+'%';
  el(head,'span',match.level+' · '+match.score+'%');
  const notes=[...match.reasons.slice(0,3).map(text=>[text,'']),...match.gaps.slice(0,2).map(text=>[text,'is-gap'])];
  if(!notes.length) return;
  const list=el(box,'ul',null,'praxis-match__notes');
  list.setAttribute('aria-label','Por que combina e o que falta');
  for(const [text,cls] of notes) el(list,'li',(cls?'Atenção: ':'')+text,cls);
}
function safeLink(parent, title, address) {
  try { const url=new URL(address); if(['http:','https:'].includes(url.protocol) && !url.username && !url.password) link(parent,title,url.href).rel='noreferrer'; } catch {}
}
function heading(parent, title) { el(parent,'h2',title,'praxis-heading'); }
function prepareApplication(actions, editor, item, message) {
  if (item.application_id || ['discarded','submitted','closed','archived'].includes(item.manual_state)
      || item.availability === 'closed') return;
  const prepare = el(actions,'button','Preparar candidatura','praxis-button');
  prepare.type = 'button';
  prepare.addEventListener('click', async () => {
    try {
      if (!(await lifecycle()).enabled) {
        message.textContent = 'O rascunho de candidatura está indisponível nesta sessão.';
        return;
      }
      if (editor.querySelector('[data-praxis-submission]')) {
        message.textContent = 'Conclua ou cancele o formulário aberto para esta vaga.';
        return;
      }
      submissionForm(editor, { opportunity:item, draft:true });
      message.textContent = '';
    } catch { message.textContent = 'Não foi possível abrir o rascunho.'; }
  });
}

function discardReason(parent) {
  const field=el(parent,'label','Justificativa do descarte');
  const reason=el(field,'textarea'); reason.rows=3; reason.maxLength=1000;
  reason.placeholder='Ex.: A vaga não aceita mais candidaturas no LinkedIn.';
  reason.required=true;
  el(parent,'p','O descarte é uma decisão pessoal, não uma rejeição pelo empregador.','praxis-feedback');
  return reason;
}
function card(parent,item,status,match) {
  const node=el(parent,'article',null,'praxis-item opportunity-card');
  row(node,{
    href:'?view=opportunities&opportunity='+encodeURIComponent(item.id),
    company:item.company, title:item.role,
    text:[item.company,(item.platforms?.length ? item.platforms : [item.platform]).filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    meta:[[item.work_mode,item.location,item.employment_type].filter(Boolean).join(' · '),
      item.salary_min == null && item.salary_max == null ? null : salary(item),
      [item.relevance == null ? null : 'Relevância '+item.relevance+'/100','descoberta em '+displayDate(item.discovered_at)].filter(Boolean).join(' · ')],
    chip:states[item.manual_state] || item.manual_state,
    highlight:item.relevance >= 80,
  });
  const extra=el(node,'div',null,'praxis-offer__extra');
  matchBlock(extra,match);
  if(item.summary) el(extra,'p',item.summary,'praxis-opportunity-summary');
  // Without write access the single notice above the list explains it; disabled buttons on every card add nothing.
  if(status.ownerWrite) {
    const buttons=el(extra,'div',null,'opportunity-actions');
    const applied=el(buttons,'button','Candidatura enviada','opportunity-action opportunity-action--primary');
    applied.type='button'; applied.disabled=item.manual_state==='submitted';
    const discard=el(buttons,'button','Descartar oportunidade','opportunity-action');
    discard.type='button'; discard.disabled=Boolean(item.application_id) || ['discarded','submitted','closed','archived'].includes(item.manual_state);
    const feedback=el(extra,'p','','praxis-feedback'); feedback.setAttribute('role','status');
    prepareApplication(buttons, extra, item, feedback);
    const decide=opportunityDecision(item,feedback);
    const run=async(payload)=>{
      const enabled=[applied,discard].filter(button=>!button.disabled);
      for(const button of enabled) button.disabled=true;
      feedback.textContent='Salvando…';
      await decide(payload);
      for(const button of enabled) button.disabled=false;
    };
    applied.addEventListener('click', async () => {
      try {
        if ((await lifecycle()).enabled) submissionForm(extra, {opportunity:item});
        else feedback.textContent = 'O registro de candidaturas está indisponível nesta sessão.';
      } catch { feedback.textContent = 'Não foi possível abrir o formulário.'; }
    });
    const panel=el(extra,'div',null,'praxis-form'); panel.hidden=true;
    const reason=discardReason(panel);
    const actions=el(panel,'div',null,'opportunity-actions');
    const save=el(actions,'button','Confirmar descarte','opportunity-action opportunity-action--primary'); save.type='button';
    const cancel=el(actions,'button','Cancelar','opportunity-action'); cancel.type='button';
    discard.setAttribute('aria-expanded','false');
    discard.addEventListener('click',()=>{
      panel.hidden=false; discard.setAttribute('aria-expanded','true'); reason.focus();
    });
    cancel.addEventListener('click',()=>{
      panel.hidden=true; discard.setAttribute('aria-expanded','false'); reason.value=''; discard.focus();
    });
    save.addEventListener('click',async()=>{
      if(!reason.value.trim()){feedback.textContent='Informe o motivo do descarte.';reason.focus();return;}
      save.disabled=true;cancel.disabled=true;reason.disabled=true;
      try { await run({decision:'discard',reason:reason.value.trim()}); }
      finally {save.disabled=false;cancel.disabled=false;reason.disabled=false;}
    });
  }
}
function opportunityDecision(item,message) {
  let key, previous;
  return async values => {
    const fingerprint=JSON.stringify(values);
    if (previous !== fingerprint) { key=crypto.randomUUID(); previous=fingerprint; }
    const endpoint=api+'opportunities/'+encodeURIComponent(item.id)+'/decision';
    try {
      const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({key,revision:item.revision,confirmed:true,...values})});
      if(!response.ok) {
        const data=await response.json().catch(()=>({}));
        if(data.error==='opportunity_already_applied') { message.textContent='Esta vaga já tem candidatura. Abra a candidatura para revisar o processo.'; return; }
        if(data.error==='revision_conflict') { message.textContent='A vaga foi atualizada em outra sessão. Recarregue a página para continuar.'; return; }
        if(data.error==='invalid_transition') { message.textContent='A situação atual da vaga não permite essa ação.'; return; }
        throw new Error('Request failed');
      }
      location.reload();
    } catch { message.textContent='Não foi possível atualizar a vaga. Tente novamente.'; }
  };
}

function syncMetrics(parent,items,runs) {
  const last=runs.find(run=>run.status==='complete');
  const metrics=el(parent,'dl',null,'praxis-metrics');
  for(const [label,value] of [['Última sincronização',last ? displayDate(last.completed_at) : 'Ainda não realizada'],['Novas',items.filter(i=>i.manual_state==='new').length],['Abertas',items.filter(i=>i.availability==='open').length],['Alta relevância',items.filter(i=>i.relevance>=80).length]]) {
    const metric=el(metrics,'div',null,'praxis-metric'); el(metric,'dt',label); el(metric,'dd',value);
  }
}
export async function feed(parent,message,previousRefresh,kept=null) {
  const [first,status,career]=await Promise.all([requestShare(api+'opportunities'+(showHandled?'?history=1':'')),requestShare(api+'status'),careerProfile()]);
  if(status.ownerWrite) document.querySelector('[data-praxis-mode]').textContent='Sessão autenticada · edição de oportunidades habilitada';
  const items=[...first.items];
  let next=first.next;
  while(next !== null && next < 100000) {
    const page=await requestShare(api+'opportunities?offset='+next+(showHandled?'&history=1':''));
    items.push(...page.items); next=page.next;
  }
  const selected=new URLSearchParams(location.search).get('opportunity');
  message.textContent='';
  if(selected) return detail(parent,selected,status,career);
  const matches=new Map(career?.ready ? items.map(item=>[item.id,matchOpportunity(item,career.resume,career.details,career.months)]) : []);
  const content=document.createDocumentFragment();
  if(next !== null) el(content,'p','O feed atingiu o limite de consulta desta visualização.','control-hint');
  heading(content,'Oportunidades');
  const actions=el(content,'div',null,'praxis-actions');
  const refresh=el(actions,'button',status.manualSync?'Atualizar banco de dados':'Recarregar vagas','praxis-button praxis-button--primary');
  refresh.type='button';
  const feedback=el(content,'p','','praxis-feedback');
  feedback.setAttribute('role','status');
  refresh.addEventListener('click', async () => {
    refresh.disabled=true;
    feedback.textContent=status.manualSync?'Sincronizando lotes do radar…':'Consultando o banco de vagas…';
    let sync;
    try {
      if(status.manualSync) {
        const response=await fetch(api+'sync',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'manual'});
        if(response.type==='opaqueredirect' || response.status===401) throw {code:'authentication_required'};
        if(!response.ok) throw {code:response.status===503?'service_unavailable':'operation_failed'};
        sync=await response.json();
      }
      // The reload keeps filters and platform, and compares ids to report what really changed.
      await feed(parent,message,refresh,{ids:idsOf(items),view:snapshot(),sync});
    } catch(error) {
      feedback.textContent=(sync?describeSync(sync)+' ':'')+(messages[error?.code] || messages.network);
    } finally {
      refresh.disabled=false;
    }
  });
  const historyLink=el(actions,'a',showHandled?'Ocultar oportunidades tratadas':'Mostrar oportunidades tratadas','praxis-button');
  historyLink.href=showHandled?'?view=opportunities':'?view=opportunities&history=1';
  if(!status.configured) el(content,'p','Integração aguardando configuração','control-hint');
  syncMetrics(content,items,status.items);
  if(status.owner && !status.ownerWrite) el(content,'p','Ações de vagas aguardam ativação para o proprietário.','control-hint');
  const platformNav=el(content,'nav',null,'opportunity-platforms');
  platformNav.setAttribute('aria-label','Filtrar oportunidades por plataforma');
  const platformValues=[...new Set(items.flatMap(item=>item.platforms?.length ? item.platforms : [item.platform]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  let selectedPlatform='';
  const platformButtons=[];
  for(const platform of ['',...platformValues]) {
    const button=el(platformNav,'button',null,'opportunity-platform');
    button.type='button';
    button.setAttribute('aria-pressed',String(!platform));
    const mark=el(button,'span',null,'opportunity-platform__mark'); mark.setAttribute('aria-hidden','true');
    if(platform.toLowerCase()==='indeed') {
      const img=document.createElement('img'); img.src=indeedLogo; img.alt=''; img.width=20; img.height=20; mark.append(img);
    } else mark.textContent=platform ? platform.trim().slice(0,1).toUpperCase() : '✦';
    el(button,'span',platform || 'Todas');
    platformButtons.push(button);
    button.addEventListener('click',()=>{
      selectedPlatform=platform;
      for(const tab of platformButtons) tab.setAttribute('aria-pressed',String(tab===button));
      enter(grid); render(); settle(grid);
    });
  }
  const advanced=el(content,'details',null,'opportunity-filter-panel');
  const summary=el(advanced,'summary','Busca e filtros');
  const controls=el(advanced,'div',null,'praxis-filters');
  const search=el(el(controls,'label','Buscar'),'input'); search.type='search'; search.placeholder='Empresa ou cargo';
  const filters={};
  for(const [key,label] of Object.entries(labels)) {
    const select=el(el(controls,'label',label),'select'); el(select,'option','Todas').value='';
    const values=[...new Set(items.map(item=>item[key]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'pt-BR'));
    for(const value of values) el(select,'option',valueLabel(key,value)).value=value;
    filters[key]=select;
  }
  const relevance=el(el(controls,'label','Relevância'),'select');
  for(const [value,label] of [['','Todas'],['high','Alta · 80–100'],['medium','Média · 50–79'],['low','Baixa · 0–49'],['unknown','Não informada']]) el(relevance,'option',label).value=value;
  const from=el(el(controls,'label','Descobertas a partir de'),'input'); from.type='date';
  const sort=el(el(controls,'label','Ordenar por'),'select');
  if(matches.size) el(sort,'option','Compatibilidade com meu perfil').value='match';
  for(const [value,label] of [['relevance','Relevância'],['published_at','Publicação'],['discovered_at','Descoberta'],['company','Empresa'],['salary','Remuneração']]) el(sort,'option',label).value=value;
  const fitOnly=el(el(controls,'label',null,'praxis-check'),'input');
  fitOnly.type='checkbox';
  fitOnly.parentElement.append('Só vagas na minha modalidade e região');
  fitOnly.parentElement.hidden=!matches.size;
  const clear=el(advanced,'button','Limpar filtros','praxis-button'); clear.type='button';
  if(career && !career.ready) {
    const hint=el(content,'p','Preencha cargos, experiências ou competências no ','control-hint');
    link(hint,'seu currículo','?view=resume');
    hint.append(' para a Praxis ordenar as vagas pelo que combina com você.');
  } else if(matches.size) {
    const hint=el(content,'p','Ordenadas pelo que combina com o seu currículo e as vagas que você busca. ','control-hint');
    link(hint,'Ajustar preferências','?view=resume&secao=preferencias');
  }
  const count=el(content,'p','','praxis-count'); count.setAttribute('role','status');
  const grid=el(content,'div',null,'praxis-list');
  const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const render=()=>{
    grid.replaceChildren();
    const query=fold(search.value);
    const selectedItems=items.filter(item=>fold(item.company+' '+item.role).includes(query)
      && (!selectedPlatform || (item.platforms?.length ? item.platforms : [item.platform]).includes(selectedPlatform))
      && Object.entries(filters).every(([key,select])=>!select.value || item[key]===select.value)
      && (!from.value || radarDay(item.discovered_at)>=from.value)
      && (!fitOnly.checked || matches.get(item.id)?.fit !== false)
      && (!relevance.value || (relevance.value==='unknown' ? item.relevance == null :
        item.relevance != null && (relevance.value==='high' ? item.relevance>=80 : relevance.value==='medium' ? item.relevance>=50 && item.relevance<80 : item.relevance<50))));
    selectedItems.sort((a,b)=>{
      if(sort.value==='match') return (matches.get(b.id)?.score ?? -1)-(matches.get(a.id)?.score ?? -1) || b.discovered_at.localeCompare(a.discovered_at);
      let x=sort.value==='salary'?a.salary_max??a.salary_min:a[sort.value];
      let y=sort.value==='salary'?b.salary_max??b.salary_min:b[sort.value];
      if(x==null && y!=null)return 1; if(y==null && x!=null)return -1;
      const primary=sort.value==='company'?String(x||'').localeCompare(String(y||''),'pt-BR'):
        typeof x==='number' && typeof y==='number'?y-x:String(y||'').localeCompare(String(x||''));
      return primary || b.discovered_at.localeCompare(a.discovered_at);
    });
    for(const item of selectedItems) card(grid,item,status,matches.get(item.id));
    const active=[search,...Object.values(filters),relevance,from].filter(control=>control.value).length+Number(fitOnly.checked);
    summary.textContent='Busca e filtros'+(active?' · '+active+(active===1?' ativo':' ativos'):'');
    clear.disabled=!active;
    count.textContent=selectedItems.length ? selectedItems.length + (selectedItems.length===1?' oportunidade encontrada.':' oportunidades encontradas.') : 'Nenhuma oportunidade encontrada.';
  };
  for(const control of [search,...Object.values(filters),relevance,from,sort,fitOnly]) control.addEventListener(control===search?'input':'change',render);
  clear.addEventListener('click',()=>{ for(const control of [search,...Object.values(filters),relevance,from]) control.value=''; fitOnly.checked=false; render(); });
  const snapshot=()=>captureView({query:search.value,platform:selectedPlatform,
    selects:Object.fromEntries(Object.entries(filters).map(([key,select])=>[key,select.value])),
    relevance:relevance.value,from:from.value,sort:sort.value,panelOpen:advanced.open,fitOnly:fitOnly.checked});
  if(kept) {
    const view=kept.view;
    search.value=view.query; relevance.value=view.relevance; from.value=view.from; sort.value=view.sort; fitOnly.checked=Boolean(view.fitOnly);
    for(const [key,value] of Object.entries(view.selects)) if(filters[key]) filters[key].value=value;
    if(platformValues.includes(view.platform)) {
      selectedPlatform=view.platform;
      platformButtons.forEach((tab,index)=>tab.setAttribute('aria-pressed',String(index===platformValues.indexOf(view.platform)+1)));
    }
    advanced.open=view.panelOpen;
    feedback.textContent=(kept.sync?describeSync(kept.sync)+' ':'')+describeRefresh({previousIds:kept.ids,items,runs:status.items,configured:status.configured,
      checkedAt:radarTime(new Date())});
  }
  if(!kept && matches.size) sort.value='match';
  render();
  const restoreFocus=previousRefresh && (document.activeElement===previousRefresh || document.activeElement===document.body);
  parent.replaceChildren(content);
  if(restoreFocus) refresh.focus();
  return {refresh,feedback};
}
async function detail(parent,id,status,career) {
  const {item,sources,events}=await requestShare(api+'opportunities/'+encodeURIComponent(id));
  link(parent,'← Oportunidades','?view=opportunities').className='praxis-back';
  heading(parent,item.role); document.title=item.role+' · Praxis';
  facts(parent,[['Empresa',item.company],['Plataforma',item.platform],['Senioridade',item.seniority],['Modalidade',item.work_mode],['Localização',item.location],['Regime',item.employment_type],['Área',item.professional_area],['Remuneração',salary(item)],['Relevância',item.relevance == null ? null : item.relevance+'/100'],['Publicação',displayDate(item.published_at)],['Descoberta',displayDate(item.discovered_at)],['Última verificação',displayDate(item.verified_at)],['Disponibilidade',availability[item.availability]],['Situação',states[item.manual_state]]]);
  const match=career?.ready ? matchOpportunity(item,career.resume,career.details,career.months) : null;
  if(match) {
    el(parent,'h3','Compatibilidade com o seu currículo','praxis-subheading');
    matchBlock(parent,match);
    const lists=[['Por que combina',match.reasons],['O que pode pesar',match.gaps]].filter(([,list])=>list.length);
    for(const [title,list] of lists) { el(parent,'p',title,'praxis-match__title'); const ul=el(parent,'ul',null,'praxis-match__list'); for(const text of list) el(ul,'li',text); }
  }
  for(const [title,value] of [['Atribuições',item.summary],['Compatibilidade',item.alignment_reason],['Possíveis impeditivos',item.blockers],['Notas pessoais',item.personal_notes]]) if(value){el(parent,'h3',title,'praxis-subheading');el(parent,'p',value,'praxis-answer');}
  el(parent,'h3','Fontes','praxis-subheading');
  const links=el(parent,'div',null,'praxis-actions');
  for(const source of sources) safeLink(links,source.platform,source.original_url);
  for(const node of links.children) node.className='praxis-button';
  if(status.ownerWrite) {
    el(parent,'h3','Gerenciar oportunidade','praxis-subheading');
    const form=el(parent,'div',null,'praxis-form');
    const select=el(el(form,'label','Situação'),'select');
    for(const [key,label] of Object.entries(states)) el(select,'option',label).value=key;
    select.value=item.manual_state;
    select.disabled=Boolean(item.application_id);
    const notes=el(el(form,'label','Notas pessoais'),'textarea'); notes.rows=5; notes.maxLength=5000; notes.value=item.personal_notes || '';
    const reasonPanel=el(form,'div');
    const reason=discardReason(reasonPanel);
    const toggle=()=>{reasonPanel.hidden=select.value!=='discarded';};
    select.addEventListener('change',toggle); toggle();
    if (item.application_id) link(form,'Abrir candidatura vinculada','?view=applications&app='+encodeURIComponent(item.application_id));
    const editor=el(parent,'div');
    const submit=el(form,'button','Salvar','praxis-button praxis-button--primary');submit.type='button';
    const feedback=el(form,'p','','praxis-feedback'); feedback.setAttribute('role','status');
    prepareApplication(form, editor, item, feedback);
    const decide=opportunityDecision(item,feedback);
    submit.addEventListener('click',async()=>{
      let payload={revision:item.revision,state:select.value,personal_notes:notes.value};
      if(select.value==='discarded' && (item.manual_state!=='discarded' || reason.value.trim())) {
        if(!reason.value.trim()){feedback.textContent='Informe o motivo do descarte.';reason.focus();return;}
        payload.discard_reason=reason.value.trim();
      }
      if(select.value==='submitted') {
        if (!item.application_id && item.manual_state !== 'submitted') {
          try {
            if ((await lifecycle()).enabled) {
              submissionForm(editor,{opportunity:item});
              feedback.textContent='Use o formulário de envio. Para salvar notas da oportunidade, faça isso antes de registrar a candidatura.';
            } else feedback.textContent='O registro de candidaturas está indisponível nesta sessão.';
          } catch { feedback.textContent='Não foi possível abrir o formulário.'; }
          return;
        }
        payload={revision:item.revision,personal_notes:notes.value};
      }
      if (item.application_id) payload={revision:item.revision,personal_notes:notes.value};
      const decision = select.value === item.manual_state || item.application_id ? null :
        item.manual_state === 'discarded' && select.value === 'evaluating' ? 'restore' :
          select.value === 'selected' ? 'select' : select.value === 'discarded' ? 'discard' : null;
      submit.disabled=true; feedback.textContent='Salvando…';
      if (decision) {
        try {
          await decide({decision,personal_notes:notes.value,...(decision === 'discard' ? {reason:reason.value.trim()} : {})});
        } finally { submit.disabled=false; }
        return;
      }
      try {
        const response=await fetch(api+'opportunities/'+encodeURIComponent(item.id),{method:'PATCH',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(payload)});
        if(!response.ok) throw new Error();
        location.reload();
      } catch { submit.disabled=false; feedback.textContent='Não foi possível salvar. Recarregue e tente novamente.'; }
    });
  }
  el(parent,'h3','Histórico','praxis-subheading'); if(!events.length)el(parent,'p','Nenhuma atividade registrada.');
  const timeline=el(parent,'ol',null,'praxis-timeline');
  for(const event of events) {
    const entry=el(timeline,'li',displayDate(event.created_at)+' · '+(event.actor==='owner'?'Atualização manual':'Atualização da curadoria'));
    if(event.actor==='owner' && event.event_type==='manual_update') {
      try {
        const details=typeof event.details==='string'?JSON.parse(event.details):event.details;
        if(details?.state==='discarded' && typeof details.discard_reason==='string' && details.discard_reason.trim()) {
          el(entry,'p','Justificativa do descarte: '+details.discard_reason,'praxis-answer');
        }
      } catch {}
    }
  }
}
export async function integration(parent) {
  heading(parent,'Praxis — GPT Curator');
  const status=await requestShare(api+'status');
  el(parent,'p',status.configured?'Integração configurada. A atividade é registrada abaixo.':'Integração aguardando configuração. Nenhuma sincronização é presumida.');
  if(!status.items.length){el(parent,'p','Nenhuma sincronização registrada.');return;}
  const last=status.items[0], lastSuccess=status.items.find(run=>run.status==='complete');
  el(parent,'p','Última tentativa: '+displayDate(last.completed_at || last.started_at)+' · Última sincronização bem-sucedida: '+(lastSuccess?displayDate(lastSuccess.completed_at):'nenhuma'));
  const timeline=el(parent,'ol',null,'praxis-timeline');
  for(const run of status.items) el(timeline,'li',displayDate(run.completed_at || run.started_at)+' · '+({running:'Em andamento',complete:'Concluída',partial:'Parcial',failed:'Falhou'}[run.status]||run.status)+' · '+run.received+' recebidas · '+run.created+' novas · '+run.duplicates+' duplicadas · '+run.rejected+' rejeitadas · '+run.errors+' erros');
}

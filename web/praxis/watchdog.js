import { canRenew, daysBetween, localDay, nextCycle, renewalAt } from '../../src/watchdog/model.mjs';
import { requestPraxis } from './http.js';
import { showOptionalViews } from './session.js';
import { evidenceDraft, inboxItems, inboxSources, matchService } from './watchdog-inbox.mjs';
import { adjacentMonth, calendarView, financeDetails, financeMetrics } from './watchdog-finance.mjs';
import { digestView, disablePush, enablePush, pushSupported } from './watchdog-notifications.mjs';
import { label, lang } from './watchdog-copy.mjs';
import {
  caseFields, draftOptions, escape, fillDraft, formatMoney, ledgerFields, readCase, readLedger,
  readSettings, readSubscription, settingsFields, subscriptionFields,
} from './watchdog-forms.mjs';

const base = '/api/praxis-watchdog/v1/';
const root = document.querySelector('[data-praxis-results]');
const outerStatus = document.querySelector('[data-praxis-message]');
document.body.classList.add('watchdog-page');
document.documentElement.lang = lang;
document.title = `${label('title')} · Praxis`;
const navLink = document.querySelector('[data-praxis-watchdog]');
navLink.hidden = false;
navLink.setAttribute('aria-current','page');
outerStatus.hidden = true;

const globalNav = navLink.closest('nav');
const navToggle = document.createElement('button');
navToggle.type = 'button';
navToggle.className = 'watch-global-toggle';
navToggle.textContent = label('praxisNav');
globalNav.id = 'watch-global-nav';
navToggle.setAttribute('aria-controls',globalNav.id);
globalNav.before(navToggle);
const narrowNav = matchMedia('(max-width: 40rem)');
let expandedNav = false;
function syncGlobalNav() {
  navToggle.hidden = !narrowNav.matches;
  navToggle.setAttribute('aria-expanded',String(expandedNav));
  globalNav.hidden = narrowNav.matches && !expandedNav;
}
navToggle.addEventListener('click',() => {
  expandedNav = !expandedNav;
  syncGlobalNav();
});
narrowNav.addEventListener('change',syncGlobalNav);
syncGlobalNav();

const views = ['overview','subscriptions','timeline','inbox','refunds','settings'];
function viewFromUrl() {
  const tab = new URLSearchParams(location.search).get('tab');
  return views.includes(tab) ? tab : 'overview';
}
function tabHref(key) {
  const params = new URLSearchParams(location.search);
  params.set('tab',key);
  return '?'+params.toString();
}
let view = viewFromUrl();
let state;
let editor;
let sources;
let month;
let selectedDay;
let currency = 'normalized';
let subscriptionQuery = '';
const shortDate = new Intl.DateTimeFormat(lang,{day:'numeric',month:'short',timeZone:'UTC'});
const dated = new Intl.DateTimeFormat(lang,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const relativeDay = days => days === 0 ? label('today') : days === 1 ? label('tomorrow')
  : days === -1 ? label('yesterday') : label(days < 0 ? 'elapsed' : 'days').replace('{n}',Math.abs(days));
function dateText(on) {
  if (!on) return label('unknown');
  const day = on.length === 10 ? on : localDay(new Date(on),state.settings.timeZone);
  return dated.format(new Date(day+'T12:00:00Z'));
}
function tabLink(key,text = label(key),className = '') {
  return `<a class="${className}" href="${escape(tabHref(key))}" data-watch-view="${key}">${text}</a>`;
}
const normalizeSearch = value => value.normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLocaleLowerCase(lang);
const action = (key, command, id = '', primary = false) => `<button type="button" class="praxis-button${primary ? ' watch-primary' : ''}" data-watch-action="${command}" data-id="${escape(id)}">${label(key)}</button>`;
const empty = (text, control = '') => `<div class="watch-empty"><p>${label(text)}</p>${control}</div>`;
const nameOf = id => state.subscriptions.find(item => item.id === id)?.name ?? label('unknown');
const serviceMark = item => item.logoImage
  ? `<span class="watch-mark" aria-hidden="true"><img src="${escape(item.logoImage)}" alt="" width="42" height="42"></span>`
  : `<span class="watch-mark" aria-hidden="true">${escape(item.logo || [...item.name].slice(0,2).join('').toLocaleUpperCase(lang))}</span>`;

root.innerHTML = `<div class="watchdog">
  <header class="watch-header"><div><h2>${label('title')}</h2><p>${label('subtitle')}</p></div>${action('add','add-subscription','',true)}</header>
  <nav class="watch-tabs" aria-label="${label('title')}">${views.map(key => tabLink(key)).join('')}</nav>
  <p class="watch-status" data-watch-status role="status"></p>
  <section data-watch-panel class="watch-panel" aria-busy="true"></section>
  <dialog class="watch-dialog" aria-labelledby="watch-dialog-title"><div data-watch-editor></div></dialog>
</div>`;
const panel = root.querySelector('[data-watch-panel]');
const status = root.querySelector('[data-watch-status]');
const dialog = root.querySelector('dialog');
const editorRoot = root.querySelector('[data-watch-editor]');
const mutate = (path,method,body) => requestPraxis(base+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

function matchingSubscriptions() {
  const words = normalizeSearch(subscriptionQuery).split(/\s+/).filter(Boolean);
  return state.subscriptions.filter(item => {
    const searchable = normalizeSearch([item.name,item.category,item.plan,item.provider].filter(Boolean).join(' '));
    return words.every(word => searchable.includes(word));
  });
}

function subscriptionCards(items) {
  if (!items.length) return empty('noMatches');
  const today = state.summary.today;
  return `<div class="watch-card-grid">${items.map(item => {
    const cycle = canRenew(item) ? nextCycle(item,today) : null;
    const renewal = cycle == null ? null : renewalAt(item,cycle);
    const activeRenewal = renewal && (!item.accessEndsOn || renewal < item.accessEndsOn);
    return `<article class="watch-card">
      <div class="watch-card-title">${serviceMark(item)}<div><h3>${escape(item.name)}</h3>
      ${item.category || item.plan ? '<p>'+escape([item.category,item.plan].filter(Boolean).join(' · '))+'</p>' : ''}</div></div>
      <div class="watch-value">${escape(formatMoney(item.amount))}</div>
      <div class="watch-card-meta"><span class="watch-card-state">${label(item.status)}</span>
        ${activeRenewal ? `<time datetime="${renewal}">${escape(dateText(renewal))}</time>` : ''}</div>
      <div class="watch-actions">${action('open','open-subscription',item.id)}${action('edit','edit-subscription',item.id)}</div>
    </article>`;
  }).join('')}</div>`;
}

function subscriptionCount(items) {
  return label('resultCount').replace('{n}',items.length).replace('{total}',state.subscriptions.length);
}

function subscriptionsView() {
  if (!state.subscriptions.length) return empty('noSubscriptions',action('add','add-subscription','',true));
  const items = matchingSubscriptions();
  return `<div class="watch-subscription-tools"><label for="watch-search">${label('searchSubscriptions')}</label>
    <input id="watch-search" type="search" maxlength="120" autocomplete="off"
      placeholder="${label('searchHint')}" value="${escape(subscriptionQuery)}">
    <output for="watch-search" data-watch-count aria-live="polite">${subscriptionCount(items)}</output>
  </div><div data-watch-subscriptions>${subscriptionCards(items)}</div>`;
}

function alertsView() {
  if (!state.alerts.length) return empty('noAlerts');
  return `<ul class="watch-list">${state.alerts.map((item,index) => `<li class="watch-alert" data-severity="${item.severity}">
    <div><span class="watch-severity">${label(item.severity)}</span><h4>${escape(nameOf(item.subscription_id))}</h4>
    <p>${label(item.kind === 'trial' ? 'trialEnd' : 'renewal')} · ${escape(dateText(item.due_on))}</p></div>
    <div class="watch-actions">${action('snooze','snoozed',index)}${action('resolve','resolved',index)}${action('dismiss','dismissed',index)}</div>
  </li>`).join('')}</ul>`;
}

function upcoming() {
  const today = state.summary.today;
  return state.subscriptions.flatMap(item => {
    const cycle = canRenew(item) ? nextCycle(item,today) : null;
    const renewal = cycle == null ? null : renewalAt(item,cycle);
    return [['renewal',renewal && (!item.accessEndsOn || renewal < item.accessEndsOn) ? renewal : null],
      ['trialEnd',item.status === 'trial' ? item.trialEndOn : null],['accessEnd',item.accessEndsOn]]
      .filter(([,on]) => on && on >= today).map(([kind,on]) => ({kind,on,item,days:daysBetween(today,on),amount:kind === 'renewal' ? item.amount : null}));
  }).sort((a,b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name,lang));
}
function eventRows(events) {
  if (!events.length) return empty('noTimeline');
  return `<ol class="watch-list watch-events">${events.map(({item,on,kind,days,amount}) => `<li>
    <time datetime="${on}" aria-label="${escape(dateText(on))}">${escape(shortDate.format(new Date(on+'T12:00:00Z')))}</time>
    <div class="watch-event-service">${serviceMark(item)}
      <div><strong>${escape(item.name)}</strong><p>${label(kind)} · ${relativeDay(days)}</p></div></div>
    ${amount ? '<strong class="watch-event-amount">'+escape(formatMoney(amount))+'</strong>' : ''}
    ${action('open','open-subscription',item.id)}
  </li>`).join('')}</ol>`;
}

function nextEventCard(event) {
  const {item,on,kind,days,amount} = event;
  return `<section class="watch-next" aria-labelledby="watch-next-title">
    <div class="watch-next-date"><time datetime="${on}">${escape(dateText(on))}</time>
      <strong>${relativeDay(days)}</strong></div>
    <div class="watch-next-service"><h3 id="watch-next-title">${label('nextEvent')}</h3>
      <div class="watch-card-title">${serviceMark(item)}<div><strong>${escape(item.name)}</strong>
      <p>${label(kind)}${amount ? ' · '+escape(formatMoney(amount)) : ''}</p></div></div>
    </div><div class="watch-next-action">${action('open','open-subscription',item.id)}</div>
  </section>`;
}

function caseView() {
  return `<header class="watch-section-head"><h3>${label('refunds')}</h3>
    ${state.subscriptions.length ? action('addCase','add-case','',true) : ''}</header>
    ${state.cases.length ? `<ul class="watch-list">${state.cases.map(item => `<li>
      <div><strong>${escape(nameOf(item.subscription_id))}</strong><p>${label(item.kind)}
      ${item.deadlineOn ? ' · '+escape(dateText(item.deadlineOn)) : ''}</p></div>
      <span class="watch-card-state">${label(item.status)}</span>
      <div class="watch-case-amount"><strong>${escape(formatMoney(item.status === 'received' ? item.receivedAmount : item.amount))}</strong>
      ${action('edit','edit-case',item.id)}</div>
    </li>`).join('')}</ul>` : empty('noCases',state.subscriptions.length ? '' : action('add','add-subscription'))}`;
}

const inboxUi = {action,dateText,empty};
const financeUi = {action,eventRows,dateText};
function overview() {
  const events = upcoming();
  const featured = events.find(event => event.kind !== 'accessEnd');
  const following = events.filter(event => event !== featured).slice(0,4);
  const pending = state.evidence.filter(item => item.state === 'pending').length;
  return `${featured ? nextEventCard(featured) : ''}${financeMetrics(state.summary)}
    <div class="watch-overview">
      <section><h3>${label('alerts')}</h3>${alertsView()}
        ${pending ? tabLink('inbox',`${label('inbox')} · ${pending}`,'watch-quiet-link') : ''}</section>
      <section><div class="watch-section-head"><h3>${label('upcoming')}</h3>
        ${tabLink('timeline',label('openCalendar'),'watch-quiet-link')}</div>
        ${following.length || !featured ? eventRows(following) : ''}</section>
    </div>${digestView(state.digest.latest,dateText)}${financeDetails(state.summary,currency,financeUi)}`;
}

const sections = {
  overview,
  subscriptions:subscriptionsView,
  timeline:() => calendarView(state,month ?? state.summary.today.slice(0,7),selectedDay,financeUi),
  inbox:() => `<h3>${label('inbox')}</h3>${inboxItems(state.evidence,inboxUi)}${inboxSources(sources,inboxUi)}`,
  refunds:caseView,
  settings:() => `<h3>${label('settings')}</h3><form class="praxis-form watch-settings" data-settings>
    ${settingsFields(state.settings)}<button class="praxis-button watch-primary">${label('save')}</button></form>
    <section><h4>${label('push')}</h4><div class="watch-actions">
      ${state.push.enabled && pushSupported() ? action('pushEnable','push-enable') : '<p>'+label('pushUnavailable')+'</p>'}
      ${pushSupported() ? action('pushDisable','push-disable') : ''}</div></section>
    <div class="watch-actions">${action('export','export')}${action('erase','erase')}</div>`,
};
function render() {
  for (const link of root.querySelectorAll('[data-watch-view]')) {
    if (link.dataset.watchView === view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  panel.innerHTML = sections[view]();
  panel.setAttribute('aria-busy','false');
}
function setView(key,{push = true, focus = false} = {}) {
  if (push && key !== view) history.pushState(null,'',tabHref(key));
  view = key;
  render();
  if (focus) root.querySelector(`.watch-tabs [data-watch-view="${key}"]`).focus();
  if (key === 'inbox') void loadSources();
}
addEventListener('popstate',() => {
  if (state) setView(viewFromUrl(),{push:false,focus:true});
});
async function loadSources() {
  try { sources = await requestPraxis(base+'mail-sources'); }
  catch { sources = {enabled:false,items:[]}; }
  if (view === 'inbox') render();
}
async function refresh() {
  const [subscriptions,cases,ledger,alerts,settings,evidence,summary,push,digest] = await Promise.all(
    ['subscriptions','cases','ledger','alerts','settings','evidence','summary','push','digest'].map(path => requestPraxis(base+path)));
  state = {subscriptions:subscriptions.items,cases:cases.items,ledger:ledger.items,alerts:alerts.items,settings,evidence:evidence.items,summary,push,digest};
  render();
}
async function load() {
  panel.setAttribute('aria-busy','true');
  panel.innerHTML = `<div class="watch-skeleton" aria-hidden="true"><i></i><i></i><i></i></div>`;
  status.textContent = label('load');
  try {
    await refresh();
    if (view === 'inbox') void loadSources();
    status.textContent = '';
  } catch {
    panel.setAttribute('aria-busy','false');
    panel.innerHTML = empty('loadError',action('retry','retry'));
    status.textContent = '';
  }
}

function showEditor(type, item, subscriptionId, draft) {
  const kind = type === 'subscription' ? 'subscriptions' : type === 'case' ? 'cases' : 'ledger';
  editor = {type,kind,item,subscriptionId,id:item?.id ?? crypto.randomUUID()};
  const content = type === 'subscription' ? subscriptionFields(draft ?? item)
    : type === 'case' ? caseFields(state.subscriptions,item) : ledgerFields();
  const title = type === 'ledger' ? 'addLedger' : item ? 'edit' : type === 'case' ? 'addCase' : 'add';
  editorRoot.innerHTML = `<form class="praxis-form watch-editor">
    <header><h3 id="watch-dialog-title">${label(title)}</h3>${action('close','close-dialog')}</header>
    ${content}<p role="status" data-editor-status></p>
    <button type="submit" class="praxis-button watch-primary">${label('save')}</button>
  </form>`;
  if (!dialog.open) dialog.showModal();
  editorRoot.querySelector('input,select')?.focus();
}
function openSubscription(item) {
  const ledger = state.ledger.filter(entry => entry.subscription_id === item.id);
  const links = [[item.managementUrl,label('manageUrl')],[item.cancellationUrl,label('cancelUrl')],
    ...item.documents.map(entry => [entry.url,entry.label])].filter(([url]) => url);
  editor = null;
  editorRoot.innerHTML = `<div class="watch-editor">
    <header><h3 id="watch-dialog-title">${escape(item.name)}</h3>${action('close','close-dialog')}</header>
    <p>${label(item.status)} · ${escape(formatMoney(item.amount))}</p>
    <p>${label('intent')} · ${label(item.intent)}</p>
    ${item.email ? '<p>'+escape(item.email)+'</p>' : ''}
    ${item.notes ? '<p class="watch-notes">'+escape(item.notes)+'</p>' : ''}
    ${item.amount?.fx ? '<p>'+escape(formatMoney({minor:item.amount.fx.brlMinor,currency:'BRL'}))+' · '+
      escape(item.amount.fx.source)+' · '+escape(dateText(item.amount.fx.date))+'</p>' : ''}
    ${links.length ? '<ul>'+links.map(([url,title]) => `<li><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(title)}</a></li>`).join('')+'</ul>' : ''}
    <h4>${label('ledger')}</h4>${ledger.length ? '<ul class="watch-list">'+ledger.map(row => `<li>
      <span>${label(row.kind)} · ${escape(dateText(row.occurredAt))}</span><strong>${row.previousAmount ? '<small>'+label('updatedPrice')+' '+escape(formatMoney(row.previousAmount))+'</small> → ' : ''}
      ${escape(formatMoney(row.amount))}</strong>
    </li>`).join('')+'</ul>' : ''}
    <div class="watch-actions">${action('addLedger','add-ledger',item.id)}${action('edit','edit-subscription',item.id)}
    ${action('delete','delete-subscription',item.id)}</div><p role="status" data-editor-status></p>
  </div>`;
  if (!dialog.open) dialog.showModal();
}
function errorText(error) {
  return error.code === 'revision_conflict' ? label('conflict') : label('saveError');
}
async function save(form) {
  const button = form.querySelector('button:not([type]),button[type=submit]');
  button.disabled = true;
  const current = editor;
  const message = dialog.open ? editorRoot.querySelector('[data-editor-status]') : status;
  try {
    const values = new FormData(form);
    if (form.matches('[data-settings]')) {
      await mutate('settings','PUT',{revision:state.settings.revision,data:readSettings(values)});
    } else {
      const { type,kind,item,id,subscriptionId } = current;
      const data = type === 'subscription' ? await readSubscription(values,item)
        : type === 'case' ? readCase(values,item) : readLedger(values);
      if (item) {
        await mutate(kind+'/'+id,'PUT',{revision:item.revision,data});
      } else {
        const payload = { id,data };
        if (type !== 'subscription') payload.subscriptionId = subscriptionId ?? values.get('subscriptionId');
        await mutate(kind,'POST',payload);
      }
      dialog.close();
      editor = null;
    }
    await refresh();
    if (current?.type === 'subscription') {
      subscriptionQuery = '';
      setView('subscriptions',{focus:true});
    } else if (current?.type === 'case') setView('refunds',{focus:true});
    status.textContent = label('saved');
  } catch (error) {
    (message.isConnected ? message : status).textContent = errorText(error);
  } finally { button.disabled = false; }
}

async function command(name,id,control) {
  if (name === 'retry') return load();
  if (name === 'close-dialog') { dialog.close(); return; }
  if (!state) return;
  const item = state.subscriptions.find(record => record.id === id);
  if (['calendar-day','previous-month','next-month','calendar-today'].includes(name)) {
    if (name === 'calendar-day') selectedDay = selectedDay === id ? null : id;
    else if (name === 'calendar-today') {
      month = state.summary.today.slice(0,7);
      selectedDay = state.summary.today;
    } else {
      month = adjacentMonth(month ?? state.summary.today.slice(0,7),name === 'next-month' ? 1 : -1);
      selectedDay = null;
    }
    render();
    panel.querySelector(`[data-watch-action="${name}"][data-id="${id}"]`)?.focus();
    return;
  }
  if (name === 'open-subscription') return openSubscription(item);
  if (name === 'add-subscription') return showEditor('subscription');
  if (name === 'edit-subscription') return showEditor('subscription',item);
  if (name === 'add-case') return showEditor('case');
  if (name === 'edit-case') return showEditor('case',state.cases.find(record => record.id === id));
  if (name === 'add-ledger') return showEditor('ledger',null,id);
  if (name === 'evidence-draft') {
    const evidence = state.evidence.find(record => record.id === id);
    if (!evidence) return;
    const matching = matchService(state.subscriptions,evidence.senderDomain);
    return showEditor('subscription',matching,null,evidenceDraft(evidence,matching));
  }
  control.disabled = true;
  try {
    if (name === 'push-enable') await enablePush(state.push,mutate);
    else if (name === 'push-disable') await disablePush(mutate);
    else if (name.startsWith('source-')) {
      const item = sources.items[Number(id)];
      const result = await mutate('mail-sources','PUT',{
        mode:item.mode,mailboxId:item.mailbox_id,enabled:name !== 'source-disable',restart:name === 'source-restart',
        lookbackDays:Number(control.closest('li').querySelector('input')?.value ?? 30),
      });
      sources = {...sources,items:result.items};
    } else if (name.startsWith('evidence-')) {
      await mutate('evidence/'+id,'PATCH',{state:name.slice('evidence-'.length)});
    } else if (['snoozed','resolved','dismissed'].includes(name)) {
      const row = state.alerts[Number(id)];
      await mutate('alerts','PATCH',{
        action:name,subscriptionId:row.subscription_id,kind:row.kind,dueOn:row.due_on,offsetDays:row.offset_days,
        until:name === 'snoozed' ? new Date(Date.now()+3600_000).toISOString() : null,
      });
    } else if (name === 'erase' && confirm(label('eraseConfirm'))) {
      await mutate('data','DELETE',{confirm:'erase_watchdog_data'});
    } else if (name === 'delete-subscription' && confirm(label('deleteConfirm'))) {
      await mutate('subscriptions/'+id,'DELETE',{revision:item.revision});
      dialog.close();
    } else if (name === 'export') {
      const records = await requestPraxis(base+'data');
      const url = URL.createObjectURL(new Blob([JSON.stringify(records,null,2)],{type:'application/json'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'praxis-subscriptions.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),1000);
      return;
    } else return;
    await refresh();
    status.textContent = label('saved');
  } catch (error) {
    const message = dialog.open ? editorRoot.querySelector('[data-editor-status]') : status;
    message.textContent = errorText(error);
  } finally { control.disabled = false; }
}

root.addEventListener('click', event => {
  const link = event.target.closest('[data-watch-view]');
  if (link && state && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    setView(link.dataset.watchView,{focus:true});
  }
  const control = event.target.closest('[data-watch-action]');
  if (control) void command(control.dataset.watchAction,control.dataset.id,control);
  if (event.target.closest('[data-dialog-action="draft"]')) {
    try { fillDraft(editorRoot.querySelector('form'),state.subscriptions,editor?.item); }
    catch { editorRoot.querySelector('[data-editor-status]').textContent = label('saveError'); }
  }
});
root.addEventListener('input', event => {
  if (event.target.id !== 'watch-search') return;
  subscriptionQuery = event.target.value;
  const items = matchingSubscriptions();
  panel.querySelector('[data-watch-count]').textContent = subscriptionCount(items);
  panel.querySelector('[data-watch-subscriptions]').innerHTML = subscriptionCards(items);
});
root.addEventListener('change', event => {
  if (event.target.matches('[data-finance-currency]')) {
    currency = event.target.value;
    render();
    panel.querySelector('[data-finance-currency]')?.focus();
  }
  if (event.target.name === 'templateLanguage') draftOptions(event.target.form.elements.template,event.target.value);
});
root.addEventListener('submit', event => {
  event.preventDefault();
  void save(event.target);
});
requestPraxis('/api/praxis/v1/session').then(showOptionalViews).catch(() => {});
void load();

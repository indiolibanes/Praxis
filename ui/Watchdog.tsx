import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { label, lang } from '../web/praxis/watchdog-copy.mjs';
import { requestPraxis } from '../web/praxis/http.js';
import { adjacentMonth } from '../web/praxis/watchdog-finance.mjs';
import { action, empty, panels, type PanelState, type WatchData } from './WatchPanels';

export { label, lang };
const base = '/api/praxis-watchdog/v1/';
const views = ['overview', 'subscriptions', 'timeline', 'inbox', 'refunds', 'settings'];
function currentTab() {
  const key = new URLSearchParams(location.search).get('tab') ?? '';
  return views.includes(key) ? key : 'overview';
}
function href(key: string) {
  const query = new URLSearchParams(location.search);
  query.set('tab', key);
  return '?' + query;
}
async function read(): Promise<WatchData> {
  const [subscriptions, cases, ledger, alerts, settings, evidence, summary, push, digest] = await Promise.all(
    ['subscriptions', 'cases', 'ledger', 'alerts', 'settings', 'evidence', 'summary', 'push', 'digest']
      .map(path => requestPraxis(base + path)));
  return { subscriptions: subscriptions.items, cases: cases.items, ledger: ledger.items, alerts: alerts.items,
    settings, evidence: evidence.items, summary, push, digest };
}

// Keep navigation in one document. Each panel replacement resets native fields,
// while typing into the search box only updates the results and live count.
export function Watchdog() {
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef('');
  const [data, setData] = useState<WatchData>();
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<string>(label('load'));
  const [version, setVersion] = useState(0);
  const [panel, setPanel] = useState<PanelState>(() => ({
    view: currentTab(), currency: 'normalized', selected: null, query: '',
  }));
  const view = useRef(panel.view);
  function replace(changes: Partial<PanelState>, selector = '') {
    focus.current = selector;
    setPanel(previous => ({ ...previous, ...changes }));
    setVersion(n => n + 1);
  }
  useLayoutEffect(() => {
    if (focus.current) root.current?.querySelector<HTMLElement>(focus.current)?.focus();
    focus.current = '';
  }, [version]);
  async function sources() {
    const result = await requestPraxis(base + 'mail-sources').catch(() => ({ enabled: false, items: [] }));
    if (view.current === 'inbox') replace({ sources: result });
    else setPanel(previous => ({ ...previous, sources: result }));
  }
  function select(key: string, push = true) {
    if (push && key !== view.current) history.pushState(null, '', href(key));
    view.current = key;
    replace({ view: key }, '.watch-tabs [data-watch-view="' + key + '"]');
    if (key === 'inbox') void sources();
  }
  async function refresh() {
    setData(await read());
    replace({});
  }
  async function load() {
    setFailed(false);
    setStatus(label('load'));
    try {
      await refresh();
      if (view.current === 'inbox') void sources();
    } catch { setFailed(true); }
    setStatus('');
  }
  useLayoutEffect(() => { void load(); }, []);
  useLayoutEffect(() => {
    function back() { if (data) select(currentTab(), false); }
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [data]);

  function link(key: string, text: string, quiet = true) {
    return <a key={key} className={quiet ? 'watch-quiet-link' : ''} href={href(key)} data-watch-view={key}
      aria-current={!quiet && data && panel.view === key ? 'page' : undefined}
      onClick={event => {
        if (data && !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
          event.preventDefault();
          select(key);
        }
      }}>{text}</a>;
  }
  function click(event: MouseEvent<HTMLDivElement>) {
    const control = (event.target as Element).closest<HTMLButtonElement>('[data-watch-action]');
    if (!control || control.disabled) return;
    const { watchAction: name, id = '' } = control.dataset;
    if (name === 'retry') return void load();
    if (!data || !name) return;
    const month = data.summary.today.slice(0, 7);
    const target = '[data-watch-action="' + name + '"][data-id="' + id + '"]';
    if (name === 'calendar-day') replace({ selected: panel.selected === id ? null : id }, target);
    else if (name === 'calendar-today') replace({ month, selected: data.summary.today }, target);
    else if (name === 'previous-month' || name === 'next-month') {
      replace({ month: adjacentMonth(panel.month ?? month, name === 'next-month' ? 1 : -1), selected: null }, target);
    }
  }
  const busy = !failed && !data;
  let content: ReactNode = <div className="watch-skeleton" aria-hidden="true"><i /><i /><i /></div>;
  if (failed) content = empty('loadError', action('retry', 'retry'));
  else if (data) content = panels(data, panel, link, null);
  return <div className="watchdog" ref={root} onClick={click}
    onInput={event => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.id === 'watch-search') {
        const query = input.value;
        setPanel(previous => ({ ...previous, query }));
      }
    }}
    onChange={event => {
      const select = event.target;
      if (select instanceof HTMLSelectElement && select.hasAttribute('data-finance-currency')) {
        replace({ currency: select.value }, '[data-finance-currency]');
      }
    }}>
    <header className="watch-header"><div><h2>{label('title')}</h2><p>{label('subtitle')}</p></div>
      {action('add', 'add-subscription', '', true)}</header>
    <nav className="watch-tabs" aria-label={label('title')}>{views.map(key => link(key, label(key), false))}</nav>
    <p className="watch-status" data-watch-status="" role="status">{status}</p>
    <section key={version} data-watch-panel="" className="watch-panel" aria-busy={busy}>{content}</section>
  </div>;
}

import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { label, lang } from '../web/praxis/watchdog-copy.mjs';
import { requestPraxis } from './http';
import { evidenceDraft, matchService } from '../web/praxis/watchdog-inbox.mjs';
import { enablePush, disablePush } from '../web/praxis/watchdog-notifications.mjs';
import { adjacentMonth } from '../web/praxis/watchdog-finance.mjs';
import { action, empty, panels, type PanelState, type Sources, type WatchData } from './WatchPanels';

export { label, lang };
import { fillDraft, readCase, readLedger, readSettings, readSubscription } from '../web/praxis/watchdog-forms.mjs';
import { editorFields, settingsFields, type Editor } from './WatchForms';

const base = '/api/praxis-watchdog/v1/';
const mutate = <T = unknown,>(path: string, method: string, body: unknown) => requestPraxis<T>(base + path, {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});
function errorText(error: unknown) {
  return label((error as { code?: string })?.code === 'revision_conflict' ? 'conflict' : 'saveError');
}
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
    [
      requestPraxis<{items: WatchData['subscriptions']}>(base + 'subscriptions'),
      requestPraxis<{items: WatchData['cases']}>(base + 'cases'),
      requestPraxis<{items: WatchData['ledger']}>(base + 'ledger'),
      requestPraxis<{items: WatchData['alerts']}>(base + 'alerts'),
      requestPraxis<WatchData['settings']>(base + 'settings'),
      requestPraxis<{items: WatchData['evidence']}>(base + 'evidence'),
      requestPraxis<WatchData['summary']>(base + 'summary'),
      requestPraxis<WatchData['push']>(base + 'push'),
      requestPraxis<WatchData['digest']>(base + 'digest'),
    ]);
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
    const result = await requestPraxis<Sources>(base + 'mail-sources').catch(() => ({ enabled: false, items: [] }));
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [generation, setGeneration] = useState(0);
  const [message, setMessage] = useState('');
  const editorEpoch = useRef(0);
  function open(next: Editor) {
    editorEpoch.current++;
    setMessage('');
    setEditor(next);
    setGeneration(n => n + 1);
  }
  useLayoutEffect(() => {
    if (!editor || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    if (editor.type !== 'detail') dialog.current.querySelector<HTMLElement>('input,select')?.focus();
  }, [generation]);
  async function save(form: HTMLFormElement) {
    if (!data) return;
    const button = form.querySelector<HTMLButtonElement>('button:not([type]),button[type=submit]')!;
    if (button.disabled) return;
    button.disabled = true;
    const current = editor;
    const owner = editorEpoch.current;
    const ownsEditor = () => editorEpoch.current === owner && form.isConnected && dialog.current?.open;
    const feedback = dialog.current?.open ? dialog.current.querySelector('[data-editor-status]') : null;
    try {
      const values = new FormData(form);
      if (form.hasAttribute('data-settings')) {
        await mutate('settings', 'PUT', { revision: data.settings.revision, data: readSettings(values) });
      } else {
        if (!current || current.type === 'detail') return;
        const { type, id, item } = current;
        const kind = type === 'subscription' ? 'subscriptions' : type === 'case' ? 'cases' : 'ledger';
        const payload = type === 'subscription' ? await readSubscription(values, item)
          : type === 'case' ? readCase(values, item) : readLedger(values);
        if (item) await mutate(kind + '/' + id, 'PUT', { revision: item.revision, data: payload });
        else await mutate(kind, 'POST', { id, data: payload, ...(type === 'subscription' ? {} :
          { subscriptionId: type === 'ledger' ? current.subscriptionId : values.get('subscriptionId') }) });
        if (ownsEditor()) {
          dialog.current?.close();
          setEditor(undefined);
        }
      }
      await refresh();
      if (!form.hasAttribute('data-settings') && owner !== editorEpoch.current) {
        setStatus(label('saved'));
        return;
      }
      if (current?.type === 'subscription') {
        setPanel(previous => ({ ...previous, query: '' }));
        select('subscriptions');
      } else if (current?.type === 'case') select('refunds');
      setStatus(label('saved'));
    } catch (error) {
      (feedback?.isConnected && ownsEditor() ? setMessage : setStatus)(errorText(error));
    } finally { button.disabled = false; }
  }
  async function command(name: string, id: string, control: HTMLButtonElement) {
    if (!data) return;
    if (name === 'evidence-draft') {
      const evidence = data.evidence.find(row => row.id === id);
      if (!evidence) return;
      const item = matchService(data.subscriptions, evidence.senderDomain) ?? undefined;
      return open({ type: 'subscription', id: item?.id ?? crypto.randomUUID(), item, draft: evidenceDraft(evidence, item) });
    }
    control.disabled = true;
    try {
      if (name === 'push-enable') await enablePush(data.push, mutate);
      else if (name === 'push-disable') await disablePush(mutate);
      else if (name.startsWith('source-')) {
        const source = panel.sources!.items[Number(id)]!;
        const result = await mutate<Pick<Sources, 'items'>>('mail-sources', 'PUT', {
          mode: source.mode, mailboxId: source.mailbox_id, enabled: name !== 'source-disable', restart: name === 'source-restart',
          lookbackDays: Number(control.closest('li')?.querySelector('input')?.value ?? 30),
        });
        setPanel(previous => ({ ...previous, sources: { ...panel.sources!, items: result.items } }));
      } else if (name.startsWith('evidence-')) {
        await mutate('evidence/' + id, 'PATCH', { state: name.slice('evidence-'.length) });
      } else if (['snoozed', 'resolved', 'dismissed'].includes(name)) {
        const row = data.alerts[Number(id)]!;
        await mutate('alerts', 'PATCH', {
          action: name, subscriptionId: row.subscription_id, kind: row.kind, dueOn: row.due_on, offsetDays: row.offset_days,
          until: name === 'snoozed' ? new Date(Date.now() + 3600000).toISOString() : null,
        });
      } else if (name === 'erase' && confirm(label('eraseConfirm'))) {
        await mutate('data', 'DELETE', { confirm: 'erase_watchdog_data' });
      } else if (name === 'delete-subscription' && confirm(label('deleteConfirm'))) {
        const item = data.subscriptions.find(row => row.id === id)!;
        await mutate('subscriptions/' + id, 'DELETE', { revision: item.revision });
        dialog.current?.close();
      } else if (name === 'export') {
        const records = await requestPraxis(base + 'data');
        const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'praxis-subscriptions.json';
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      } else return;
      await refresh();
      setStatus(label('saved'));
    } catch (error) {
      (dialog.current?.open ? setMessage : setStatus)(errorText(error));
    } finally { control.disabled = false; }
  }
  function click(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as Element).closest('[data-dialog-action="draft"]') && data && editor?.type === 'case') {
      try { fillDraft(dialog.current!.querySelector('form'), data.subscriptions, editor.item); }
      catch { setMessage(label('saveError')); }
      return;
    }
    const control = (event.target as Element).closest<HTMLButtonElement>('[data-watch-action]');
    if (!control || control.disabled) return;
    const { watchAction: name, id = '' } = control.dataset;
    if (name === 'retry') return void load();
    if (!data || !name) return;
    const item = data.subscriptions.find(row => row.id === id);
    if (name === 'close-dialog') return dialog.current?.close();
    if (name === 'open-subscription' && item) return open({ type: 'detail', item });
    if (name === 'add-subscription' || name === 'edit-subscription') {
      return open({ type: 'subscription', item, id: item?.id ?? crypto.randomUUID() });
    }
    if (name === 'add-case' || name === 'edit-case') {
      const claim = data.cases.find(row => row.id === id);
      return open({ type: 'case', item: claim, id: claim?.id ?? crypto.randomUUID() });
    }
    if (name === 'add-ledger') return open({ type: 'ledger', id: crypto.randomUUID(), subscriptionId: id });
    const month = data.summary.today.slice(0, 7);
    const target = '[data-watch-action="' + name + '"][data-id="' + id + '"]';
    if (name === 'calendar-day') replace({ selected: panel.selected === id ? null : id }, target);
    else if (name === 'calendar-today') replace({ month, selected: data.summary.today }, target);
    else if (name === 'previous-month' || name === 'next-month') {
      replace({ month: adjacentMonth(panel.month ?? month, name === 'next-month' ? 1 : -1), selected: null }, target);
    } else void command(name, id, control);
  }
  const busy = !failed && !data;
  let content: ReactNode = <div className="watch-skeleton" aria-hidden="true"><i /><i /><i /></div>;
  if (failed) content = empty('loadError', action('retry', 'retry'));
  else if (data) content = panels(data, panel, link, settingsFields(data.settings));
  return <div className="watchdog" ref={root} onClick={click}
    onSubmit={event => {
      event.preventDefault();
      if (event.target instanceof HTMLFormElement) void save(event.target);
    }}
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
    <dialog ref={dialog} className="watch-dialog" aria-labelledby="watch-dialog-title">
      <div key={generation} data-watch-editor="">{data && editor && editorFields(editor, data, message)}</div>
    </dialog>
  </div>;
}

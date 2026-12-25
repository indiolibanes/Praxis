import { readOnly as mailReadOnly } from './mail-links';
import { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  s,
  lang,
  api,
  explain,
  code,
  signedOut,
  base,
  type Account,
  type Folder,
  type Row,
  type Message,
  type Draft,
} from './mail-copy';
import { MailReader, arrival } from './MailReader';
import { MailActions, folderRole } from './MailActions';
import { a } from './mail-actions-copy';
import { Icon, type IconName } from './MailIcon';
import type { MessageOperation } from '../src/domain/webmail-contract';
import { AccountsDialog, type AccountScreen } from './MailAccounts';
import { Composer, Review } from './MailCompose';
export { lang } from './mail-copy';
export const heading = s.heading;
type Screen = AccountScreen | { kind: 'compose' | 'review'; sender: Account; draft: Draft };
type Reading = Message | { uid: number; error?: string };
type Item = Row & { box?: string; validity?: string };
type Listing = { items: Row[]; pinned?: Row[]; uidValidity: string; next: number | null };
type Snapshot = { items: Item[]; folders: Folder[]; next: number | null; validity: string };
type Filter = 'all' | 'unread' | 'starred';
const removals = new Set<MessageOperation>(['archive', 'spam', 'inbox', 'trash', 'move', 'delete']);
const time = (item: Row) => Date.parse(item.date) || 0;
// Pinned first, then the latest arrival; equal times keep the order the server gave.
const ordered = (rows: Item[]) =>
  [...rows].sort((x, y) => Number(!!y.pinned) - Number(!!x.pinned) || time(y) - time(x));
// Rows returned for the first page: the newest ones plus older pinned ones.
const listed = (data: Listing): Item[] =>
  (data.items as Item[]).concat((data.pinned ?? []).filter((row) => data.items.every((item) => item.uid !== row.uid)));
const tones = 10;
// Which mailbox a folder is, for its color and icon.
const folderKind = (folder: Folder): IconName => {
  const use = (folder.specialUse?.slice(1) || folder.path).toLowerCase();
  if (use === 'inbox' || use === 'sent' || use === 'drafts' || use === 'trash') return use;
  if (use === 'junk' || use === 'spam') return 'spam';
  return use === 'archive' || use === 'all' ? 'archive' : 'folder';
};
const viewKey = 'praxis.mail.view';
const remembered = () => {
  try {
    return localStorage.getItem(viewKey) === 'all';
  } catch {
    return false;
  }
};
const remember = (all: boolean) => {
  try {
    localStorage.setItem(viewKey, all ? 'all' : '');
  } catch {
    /* The preference is optional. */
  }
};
const clock = (value: number) => new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(value);
const refreshEvery = 120_000;
const initial = () => ({
  accounts: [] as Account[],
  limit: 10,
  active: null as Account | null,
  folders: [] as Folder[],
  folder: 'INBOX',
  items: [] as Item[],
  unified: false,
  query: '',
  filter: 'all' as Filter,
  selected: new Set<string>(),
  acting: false,
  unread: {} as Record<string, number>,
  checkedAt: 0,
  stale: false,
  expired: false,
  failed: [] as string[],
  receipt: null as null | { account: Account; to: string; copy: boolean; at: number; rejected: string[] },
  next: null as number | null,
  validity: '',
  reading: null as Reading | null,
  listError: '',
  sidebarId: 0,
  refreshId: 0,
  readerId: 0,
  loading: false,
  phase: 'loading',
  notice: s.loading,
  noticeId: 0,
  error: false,
});
const folders: Record<string, string> = {
  '\\Sent': s.sent,
  '\\Drafts': s.drafts,
  '\\Junk': s.junk,
  '\\Trash': s.trash,
  '\\Archive': s.archive,
};
function Avatar({ value }: { value: string }) {
  return (
    <span className="mail-avatar" aria-hidden="true">
      {(value.trim()[0] ?? '•').toUpperCase()}
    </span>
  );
}
export function Webmail({access}:{access:import('./mail-links').Access}) {
  const state = useRef(initial()).current;
  const cache = useRef(new Map<string, Snapshot>()).current;
  const opened = useRef(new Map<string, Message>()).current;
  // Forgets everything read so far, after a change that would leave it out of date.
  const forget = () => {
    cache.clear();
    opened.clear();
  };
  const [, update] = useState(0),
    render = () => update((i) => i + 1);
  const [screen, show] = useState<Screen | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    shell = useRef<HTMLElement>(null);
  const [hidden, hide] = useState(false);
  // The feedback card leaves on its own, or on the next click or key press. Errors stay longer.
  const [dismissed, dismiss] = useState(-1);
  useEffect(() => {
    const id = state.noticeId,
      close = () => dismiss(id),
      timer = setTimeout(close, state.error ? 10000 : 3500);
    // Listen from the next tick, so the click that raised the message does not close it.
    const later = setTimeout(() => {
      document.addEventListener('pointerdown', close);
      document.addEventListener('keydown', close);
    });
    return () => {
      clearTimeout(timer);
      clearTimeout(later);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [state.noticeId]);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const section = (name: 'accounts' | 'folders', text: string) => (
    <button
      type="button"
      className="mail-toggle-section"
      aria-expanded={!closed[name]}
      onClick={() => setClosed({ ...closed, [name]: !closed[name] })}
    >
      {text}
    </button>
  );
  function notice(message: string, error = false) {
    state.notice = message;
    state.error = error;
    state.noticeId++;
    render();
  }
  const label = (folder?: Folder) =>
    folder?.path.toUpperCase() === 'INBOX' || (!folder && state.folder === 'INBOX')
      ? s.inbox
      : folders[folder?.specialUse || ''] || folder?.name || state.folder;
  const url = (path: string, query: Record<string, string> = {}) =>
    'accounts/' + state.active!.id + path + '?' + new URLSearchParams(query);
  const messageUrl = (uid: number, suffix = '') =>
    url('/messages/' + uid + suffix, { folder: state.folder, validity: state.validity });
  function resetReader() {
    state.readerId++;
    state.reading = null;
  }
  const count = (rows: Row[]) => rows.filter((row) => row.unread).length;
  // Every inbox is read separately; one failing account keeps its last rows and is named.
  async function refreshAll(operation: number) {
    const queue = [...state.accounts],
      failed: string[] = [];
    let running = 5;
    async function worker() {
      for (let account = queue.shift(); account; account = queue.shift()) {
        const box = account.id;
        try {
          const data = await api<Listing>(
            'accounts/' + box + '/messages?' + new URLSearchParams({ folder: 'INBOX', ...(state.query ? { q: state.query } : {}) }),
          );
          if (operation !== state.refreshId) return;
          if (
            state.active?.id === box &&
            state.reading &&
            state.items.some((x) => x.box === box && x.validity !== data.uidValidity)
          )
            resetReader();
          if (!state.query) state.unread[box] = count(data.items);
          state.items = state.items
            .filter((x) => x.box !== box)
            .concat(listed(data).map((item) => ({ ...item, box, validity: data.uidValidity })));
          render();
        } catch (e) {
          // Every other account would fail the same way: stop and say why once.
          if (signedOut(e)) {
            if (operation === state.refreshId) state.expired = true;
            queue.length = 0;
            return;
          }
          // A gateway with a lower limit per person: fewer readers, and this account waits its turn.
          if (code(e) === 'rate_limited' && running > 1) {
            running--;
            queue.push(account);
            return;
          }
          failed.push(account.email);
        }
      }
    }
    await Promise.all(Array.from({ length: running }, worker));
    if (operation !== state.refreshId) return;
    state.failed = failed;
    state.checkedAt = Date.now();
  }
  const viewId = () => (state.unified ? '*' : state.active!.id + '\n' + state.folder);
  // Lists already read stay in memory while the page is open, so switching back is immediate.
  function keep() {
    if (!state.query)
      cache.set(viewId(), { items: state.items, folders: state.folders, next: state.next, validity: state.validity });
  }
  function recall() {
    const saved = cache.get(viewId());
    if (!saved) return false;
    ({ items: state.items, folders: state.folders, next: state.next, validity: state.validity } = saved);
    return true;
  }
  async function refresh(withFolders: boolean, older = false, quiet = false) {
    const operation = ++state.refreshId;
    state.loading = true;
    state.expired = false;
    state.listError = '';
    render();
    try {
      if (state.unified) {
        await refreshAll(operation);
        if (operation === state.refreshId) {
          keep();
          if (!quiet) notice('');
        }
        return;
      }
      const read = () =>
        api<Listing>(
          url('/messages', {
            folder: state.folder,
            ...(state.query ? { q: state.query } : older ? { before: String(state.next), validity: state.validity } : {}),
          }),
        );
      const wanted = state.folder;
      // Folders and messages are asked for together: neither waits for the other.
      let pending = read();
      pending.catch(() => {});
      if (withFolders) {
        const result = await api<{items: Folder[]}>(url('/folders'));
        if (operation !== state.refreshId) return;
        state.folders = result.items;
        if (!state.folders.some((f) => f.path === state.folder))
          state.folder =
            state.folders.find((f) => f.path.toUpperCase() === 'INBOX')?.path ?? state.folders[0]?.path ?? 'INBOX';
        render();
        if (state.folder !== wanted) pending = read();
      }
      const data = await pending;
      if (operation !== state.refreshId) return;
      const same = !state.validity || state.validity === data.uidValidity;
      if (!older && !same) resetReader();
      // An automatic refresh keeps the older pages that were already loaded.
      const tail =
        quiet && same && data.next ? state.items.filter((x) => data.items.every((item) => x.uid < item.uid)) : [];
      state.validity = data.uidValidity;
      if (!tail.length) state.next = data.next;
      state.items = older
        ? state.items.concat(data.items.filter((item: Row) => !state.items.some((x) => x.uid === item.uid)))
        : listed(data).concat(tail.filter((x) => !(data.pinned ?? []).some((row) => row.uid === x.uid)));
      if (!older && !state.query && state.folder.toUpperCase() === 'INBOX')
        state.unread[state.active!.id] = count(data.items);
      state.stale = false;
      state.checkedAt = Date.now();
      keep();
      if (!quiet) notice('');
    } catch (e) {
      if (operation !== state.refreshId) return;
      if (signedOut(e)) state.expired = true;
      else if (quiet) state.stale = true;
      else state.listError = explain(e);
    } finally {
      if (operation === state.refreshId) {
        state.loading = false;
        render();
      }
    }
  }
  function reset() {
    state.sidebarId++;
    state.items = [];
    state.next = null;
    state.validity = '';
    state.stale = false;
    state.failed = [];
    state.selected = new Set();
    resetReader();
  }
  function choose(folder: string, account?: Account) {
    if (state.unified) {
      state.unified = false;
      remember(false);
    }
    if (account) {
      state.active = account;
      state.folders = [];
    }
    state.folder = folder;
    state.query = '';
    reset();
    reopen(!!account);
  }
  // Shows what was read before and brings it up to date behind it.
  function reopen(withFolders: boolean) {
    const known = recall();
    if (known) notice('');
    void refresh(withFolders, false, known);
  }
  function chooseAll() {
    state.unified = true;
    remember(true);
    state.active ??= state.accounts[0]!;
    state.folders = [];
    state.folder = 'INBOX';
    state.query = '';
    reset();
    reopen(false);
  }
  async function openSent(account: Account) {
    try {
      const { items } = await api<{ items: Folder[] }>('accounts/' + account.id + '/folders');
      choose(items.find((f) => f.specialUse === '\\Sent')?.path ?? 'INBOX', account);
    } catch (e) {
      notice(explain(e), true);
    }
  }
  function remove(account: Account) {
    state.accounts = state.accounts.filter((a) => a.id !== account.id);
    delete state.unread[account.id];
    forget();
    if (state.receipt?.account.id === account.id) state.receipt = null;
    if (state.unified) {
      if (state.accounts.length > 1) {
        state.active = state.accounts[0]!;
        return chooseAll();
      }
      state.unified = false;
      remember(false);
    }
    if (state.active?.id === account.id) {
      if (state.accounts[0]) return choose('INBOX', state.accounts[0]);
      state.refreshId++;
      state.loading = false;
      state.active = null;
      state.items = [];
      state.folders = [];
      state.next = null;
      state.validity = '';
      resetReader();
    }
    render();
  }
  async function open(item: Item) {
    if (item.box) {
      state.active = state.accounts.find((a) => a.id === item.box)!;
      state.validity = item.validity!;
    }
    const operation = ++state.readerId;
    const key = [state.active!.id, state.folder, state.validity, item.uid].join('\n');
    const known = opened.get(key);
    state.reading = known ?? { uid: item.uid };
    render();
    if (known) return;
    try {
      const result = await api<Message>(messageUrl(item.uid));
      if (operation !== state.readerId) return;
      state.reading = result;
      opened.set(key, result);
      if (opened.size > 30) opened.delete(opened.keys().next().value!);
    } catch (e) {
      if (operation !== state.readerId) return;
      state.reading = { uid: item.uid, error: explain(e) };
    }
    render();
  }
  const boxOf = (item: Item) => item.box ?? state.active!.id;
  const keyOf = (item: Item) => boxOf(item) + ':' + item.uid;
  // Filing shows its result at once; the server's answer then confirms or restores the list.
  async function act(operation: MessageOperation, targets: Item[], destination?: string) {
    if (!targets.length || state.acting) return;
    const folder = state.folder;
    const groups = new Map<string, { box: string; validity: string; uids: number[] }>();
    for (const item of targets) {
      const box = boxOf(item),
        validity = item.validity ?? state.validity;
      const group = groups.get(box) ?? { box, validity, uids: [] };
      group.uids.push(item.uid);
      groups.set(box, group);
    }
    const chosen = new Set(targets.map(keyOf));
    state.acting = true;
    state.refreshId++;
    state.loading = false;
    const current = state.reading && state.active!.id + ':' + state.reading.uid;
    if (removals.has(operation)) {
      state.items = state.items.filter((item) => !chosen.has(keyOf(item)));
      if (current && chosen.has(current)) resetReader();
    } else {
      const change: Partial<Row> =
        operation === 'read' || operation === 'unread' ? { unread: operation === 'unread' }
        : operation === 'star' || operation === 'unstar' ? { starred: operation === 'star' }
        : { pinned: operation === 'pin' };
      state.items = state.items.map((item) => (chosen.has(keyOf(item)) ? { ...item, ...change } : item));
      if (current && chosen.has(current) && state.reading && 'from' in state.reading)
        state.reading = { ...state.reading, ...change };
    }
    state.selected = new Set();
    notice(a.working);
    let failure = '';
    try {
      for (const { box, validity, uids } of groups.values())
        for (let start = 0; start < uids.length; start += 100)
          await api('accounts/' + box + '/messages?' + new URLSearchParams({ folder, validity }), 'PUT', {
            uids: uids.slice(start, start + 100),
            operation,
            ...(destination ? { destination } : {}),
          });
    } catch (e) {
      failure = explain(e);
    }
    state.acting = false;
    forget();
    await refresh(false, false, !failure);
    notice(failure || a.done, !!failure);
  }
  function search(query: string) {
    state.query = query.trim();
    state.items = [];
    state.next = null;
    state.selected = new Set();
    resetReader();
    if (state.query) void refresh(false);
    else reopen(false);
  }
  async function toggle(m: Message, button: HTMLButtonElement) {
    const operation = state.readerId;
    button.disabled = true;
    try {
      const { unread } = await api<{unread: boolean}>(messageUrl(m.uid), 'PUT', { read: m.unread });
      if (operation !== state.readerId) return;
      const box = state.active!.id;
      const row = state.items.find((x) => x.uid === m.uid && (!x.box || x.box === box));
      if (row && row.unread !== unread) {
        row.unread = unread;
        const total = state.unread[box];
        if (total !== undefined && state.folder.toUpperCase() === 'INBOX')
          state.unread[box] = Math.max(0, total + (unread ? 1 : -1));
      }
      state.reading = { ...m, unread };
      forget();
      render();
    } catch (e) {
      if (operation === state.readerId) notice(explain(e), true);
    } finally {
      button.disabled = false;
    }
  }
  async function start() {
    state.phase = 'loading';
    notice(s.loading);
    try {
      const result = await api<{items: Account[]; limit: number}>('accounts');
      state.accounts = result.items;
      state.limit = result.limit;
      state.phase = 'ready';
      if (state.accounts.length > 1 && remembered()) chooseAll();
      else if (state.accounts[0]) choose('INBOX', state.accounts[0]);
      else notice('');
    } catch (e) {
      if (['not_found', 'mail_unavailable'].includes(code(e))) {
        state.phase = 'offline';
        notice('');
        return;
      }
      if (signedOut(e))
        document.querySelector<HTMLElement>('[data-praxis-actions]')!.hidden = false;
      state.phase = 'failed';
      notice(explain(e), true);
    }
  }
  useLayoutEffect(() => {
    const clear = () => {
      dialog.current?.close();
      state.refreshId++;
      forget();
      resetReader();
      show(null);
      hide(true);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    // Refresh only while the tab is visible, and never over a request that is still running.
    const poll = (age: number) => {
      if (document.visibilityState !== 'visible' || state.phase !== 'ready' || !state.active || state.loading) return;
      if (state.query || state.acting) return;
      if (Date.now() - state.checkedAt >= age) void refresh(false, false, true);
    };
    const timer = setInterval(() => poll(refreshEvery - 1000), refreshEvery);
    const visible = () => poll(refreshEvery / 2);
    document.addEventListener('visibilitychange', visible);
    addEventListener('pagehide', clear);
    addEventListener('pageshow', restore);
    void start();
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      removeEventListener('pagehide', clear);
      removeEventListener('pageshow', restore);
    };
  }, []);
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el || !screen) return;
    if (!el.open) el.showModal();
    const target =
      screen.kind === 'add'
        ? '.mail-provider-list input'
        : screen.kind === 'compose'
          ? screen.draft.to
            ? 'textarea'
            : 'input'
          : null;
    if (target) el.querySelector<HTMLElement>(target)?.focus();
  }, [screen]);
  const { accounts, active, phase, reading, loading, items } = state;
  const ready = phase === 'ready',
    offline = phase === 'offline',
    waiting = reading && !('from' in reading) && !reading.error;
  const focusList = useRef(false);
  useLayoutEffect(() => {
    if (!focusList.current) return;
    focusList.current = false;
    shell.current?.querySelector<HTMLElement>('.mail-row')?.focus();
  });
  useLayoutEffect(() => {
    if (reading && !waiting)
      shell.current
        ?.querySelector<HTMLElement>(
          matchMedia('(max-width: 38rem)').matches ? '.mail-back' : '.mail-message-title',
        )
        ?.focus();
  }, [state.readerId, waiting]);
  const add = () => show({ kind: 'add' });
  const compose = (draft: Draft = { to: '', subject: '' }) => {
    if (active) show({ kind: 'compose', draft, sender: active });
  };
  const title = {
    add: s.add,
    manage: s.settings,
    remove: s.disconnectTitle,
    providers: s.availableProviders,
    compose: s.compose,
    review: s.review,
  };
  const close = () => dialog.current?.close();
  if (hidden) return null;
  const rows = ordered(items).filter((item) =>
    state.filter === 'unread' ? item.unread : state.filter === 'starred' ? item.starred : true,
  );
  const chosen = active ? rows.filter((item) => state.selected.has(keyOf(item))) : [];
  const role = state.unified ? 'inbox' : folderRole(state.folder, state.folders);
  const tone = (box?: string) => String(Math.max(0, accounts.findIndex((x) => x.id === box)) % tones);
  const openRow = active && reading ? items.find((item) => keyOf(item) === active.id + ':' + reading.uid) : undefined;
  const mark = (selected: Set<string>) => {
    state.selected = selected;
    render();
  };
  return (
    <section ref={shell} className="mail-shell" aria-labelledby="praxis-mail-title">
      <header className="mail-header">
        <div className="mail-title">
          <img className="mail-mark" src="/assets/mark.svg" alt="" />
          <h2 id="praxis-mail-title">{s.heading}</h2>
          {access==="reader" && !active && <p>{mailReadOnly}</p>}
        </div>
        <div className="mail-actions">
          <button type="button" className="mail-button mail-primary" disabled={!active} onClick={() => compose()}>
            <Icon name="compose" />
            {s.new}
          </button>
          <button
            type="button"
            aria-label={s.manage}
            className="mail-button mail-manage"
            disabled={!accounts.length}
            onClick={() => show({ kind: 'manage' })}
          >
            <Icon name="accounts" />
            {s.accounts}
          </button>
        </div>
      </header>
      {state.receipt && (
        <div className="mail-receipt" role="status">
          <p>
            <strong>{'✓ ' + s.sentReceipt}</strong>
            <span>
              {clock(state.receipt.at) + ' · ' + state.receipt.account.email + ' → ' + state.receipt.to}
            </span>
            <span>{state.receipt.copy ? s.copySaved : s.copyMissing}</span>
            {!!state.receipt.rejected.length && (
              <span className="mail-error">{s.refused + ' ' + state.receipt.rejected.join(', ')}</span>
            )}
          </p>
          <div className="mail-actions">
            <button type="button" className="mail-button" onClick={() => openSent(state.receipt!.account)}>
              {s.openSent}
            </button>
            <button
              type="button"
              className="mail-button"
              onClick={() => {
                state.receipt = null;
                render();
              }}
            >
              {s.dismiss}
            </button>
          </div>
        </div>
      )}
      <div
        className="mail-workspace"
        data-welcome={!active && (ready || offline) ? 'true' : undefined}
        data-reading={reading ? 'true' : undefined}
      >
        <aside key={state.sidebarId} className="mail-pane mail-sidebar">
          {ready && (
            <>
              <div className="mail-section-top">
                <h3>{section('accounts', s.accounts)}</h3>
                <small>{accounts.length + ' / ' + state.limit}</small>
              </div>
              <div className="mail-account-tabs" hidden={closed.accounts}>
                {accounts.length > 1 && (
                  <button type="button" className="mail-account mail-all" aria-pressed={state.unified} onClick={chooseAll}>
                    <Avatar value="∗" />
                    <span className="mail-account-text">
                      <strong>{s.all}</strong>
                    </span>
                  </button>
                )}
                {accounts.map((account) => (
                  <button
                    type="button"
                    key={account.id}
                    className="mail-account"
                    data-tone={tone(account.id)}
                    aria-pressed={!state.unified && active?.id === account.id}
                    onClick={() => choose('INBOX', account)}
                  >
                    <Avatar value={account.label} />
                    <span className="mail-account-text">
                      <strong>{account.label}</strong>
                      {account.label !== account.email && <small>{account.email}</small>}
                    </span>
                    {!!state.unread[account.id] && (
                      <span className="mail-badge" title={state.unread[account.id] + ' ' + s.unreadRecent}>
                        {state.unread[account.id]}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {accounts.length < state.limit && (
                <button type="button" className="mail-button mail-add" onClick={add}>
                  {'+ ' + s.add}
                </button>
              )}
              {!!state.folders.length && (
                <>
                  <h3 className="mail-folders-title">{section('folders', s.folders)}</h3>
                  <div className="mail-folders" hidden={closed.folders}>
                    {state.folders.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        className="mail-folder"
                        data-kind={folderKind(f)}
                        aria-pressed={state.folder === f.path}
                        onClick={() => choose(f.path)}
                      >
                        <Icon name={folderKind(f)} />
                        {label(f)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </aside>
        <section className="mail-pane mail-list">
          {phase === 'failed' && (
            <button type="button" className="mail-button" onClick={start}>
              {s.refresh}
            </button>
          )}
          {!active && (ready || offline) && (
            <div className="mail-empty">
              <span className="mail-welcome-icon" aria-hidden="true">
                ✉
              </span>
              <h3>{ready ? s.emptyAccounts : s.offlineAccounts}</h3>
              <p>{s.accountsHint}</p>
              {offline && <p className="mail-availability">{s.offlineHint}</p>}
              <button
                type="button"
                className="mail-button mail-primary"
                onClick={ready ? add : start}
              >
                {ready ? s.add : s.refresh}
              </button>
              {offline && (
                <button type="button" className="mail-button" onClick={() => show({ kind: 'providers' })}>
                  {s.viewProviders}
                </button>
              )}
            </div>
          )}
          {active && (
            <>
              <header className="mail-list-top">
                <h3>{state.unified ? s.all : label(state.folders.find((f) => f.path === state.folder))}</h3>
                <button
                  type="button"
                  className="mail-button mail-icon"
                  aria-label={s.refresh}
                  title={s.refresh}
                  disabled={loading}
                  onClick={() => refresh(!state.unified)}
                >
                  ↻
                </button>
              </header>
              <form
                key={viewId()}
                className="mail-search"
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  search(new FormData(e.currentTarget).get('q') as string);
                }}
              >
                <input type="search" name="q" maxLength={200} defaultValue={state.query} aria-label={a.search} placeholder={a.searchHint} />
                <button type="submit" className="mail-button mail-do-search">
                  <Icon name="search" />
                  {a.search}
                </button>
                {state.query && (
                  <button
                    type="button"
                    className="mail-button mail-search-clear"
                    onClick={(e) => {
                      e.currentTarget.form!.reset();
                      search('');
                    }}
                  >
                    <Icon name="close" />
                    {a.searchClear}
                  </button>
                )}
              </form>
              <div className="mail-list-tools">
                <label className="mail-check">
                  <input
                    type="checkbox"
                    className="mail-select-all"
                    disabled={!rows.length}
                    checked={!!rows.length && chosen.length === rows.length}
                    ref={(box) => {
                      if (box) box.indeterminate = !!chosen.length && chosen.length < rows.length;
                    }}
                    onChange={(e) => mark(new Set(e.target.checked ? rows.map(keyOf) : []))}
                  />
                  {chosen.length ? a.selected + ': ' + chosen.length : a.selectAll}
                </label>
                <select
                  className="mail-button mail-filter"
                  aria-label={a.filter}
                  value={state.filter}
                  onChange={(e) => {
                    state.filter = e.target.value as Filter;
                    mark(new Set());
                  }}
                >
                  <option value="all">{a.filterAll}</option>
                  <option value="unread">{a.filterUnread}</option>
                  <option value="starred">{a.filterStarred}</option>
                </select>
              </div>
              {!!chosen.length && (
                <div className="mail-bulk" data-tone={state.unified ? undefined : tone(active.id)}>
                  <div className="mail-actions">
                    <button type="button" className="mail-button mail-do-read" disabled={state.acting} onClick={() => act('read', chosen)}>
                      <Icon name="read" />
                      {a.read}
                    </button>
                    <button type="button" className="mail-button mail-do-unread" disabled={state.acting} onClick={() => act('unread', chosen)}>
                      <Icon name="unread" />
                      {a.unread}
                    </button>
                    <button type="button" className="mail-button mail-do-clear" onClick={() => mark(new Set())}>
                      <Icon name="close" />
                      {a.clear}
                    </button>
                  </div>
                  <MailActions
                    key={viewId()}
                    role={role}
                    folder={state.folder}
                    folders={state.unified ? [] : state.folders}
                    starred={chosen.every((item) => item.starred)}
                    pinned={chosen.every((item) => item.pinned)}
                    disabled={state.acting}
                    act={(operation, destination) => void act(operation, chosen, destination)}
                  />
                </div>
              )}
              {state.expired && (
                <div className="mail-placeholder mail-error" role="alert">
                  <p>{s.expired}</p>
                  <button type="button" className="mail-button" onClick={() => location.reload()}>
                    {s.signInAgain}
                  </button>
                </div>
              )}
              {state.stale && <p className="mail-placeholder mail-error">{s.stale + ' ' + clock(state.checkedAt)}</p>}
              {!!state.failed.length && (
                <p className="mail-placeholder mail-error">{s.partialAll + ' ' + state.failed.join(', ')}</p>
              )}
              {state.listError ? (
                <p className="mail-placeholder mail-error">{state.listError}</p>
              ) : (
                !rows.length && (
                  <p className="mail-placeholder">
                    {loading ? s.loading : items.length ? a.noneFiltered : state.query ? a.noResults : s.emptyFolder}
                  </p>
                )
              )}
              <div className="mail-rows">
                {rows.map((item) => {
                  const from = item.from[0]?.name || item.from[0]?.address || s.unknown;
                  const box = item.box && accounts.find((x) => x.id === item.box);
                  const key = keyOf(item);
                  return (
                    <div
                      key={(item.box ?? '') + item.uid}
                      className={'mail-item' + (state.selected.has(key) ? ' mail-item-selected' : '')}
                      data-tone={tone(boxOf(item))}
                    >
                      <input
                        type="checkbox"
                        className="mail-select"
                        aria-label={a.select + ': ' + (item.subject || s.noSubject)}
                        checked={state.selected.has(key)}
                        onChange={(e) => {
                          const next = new Set(state.selected);
                          if (e.target.checked) next.add(key);
                          else next.delete(key);
                          mark(next);
                        }}
                      />
                      <button
                        type="button"
                        className={'mail-row' + (item.unread ? ' mail-row-unread' : '')}
                        aria-pressed={reading?.uid === item.uid && (!item.box || item.box === active.id)}
                        onClick={() => open(item)}
                      >
                        <Avatar value={from} />
                        <span className="mail-row-text">
                          <strong>{from}</strong>
                          <span>{(item.pinned ? '📌 ' : '') + (item.subject || s.noSubject)}</span>
                          {box && <small>{box.email}</small>}
                        </span>
                        <time>{arrival(item.date)}</time>
                      </button>
                      <button
                        type="button"
                        className="mail-star"
                        aria-pressed={!!item.starred}
                        aria-label={(item.starred ? a.unstar : a.star) + ': ' + (item.subject || s.noSubject)}
                        title={item.starred ? a.unstar : a.star}
                        disabled={state.acting}
                        onClick={() => act(item.starred ? 'unstar' : 'star', [item])}
                      >
                        {item.starred ? '★' : '☆'}
                      </button>
                    </div>
                  );
                })}
              </div>
              {!!state.next && (
                <button
                  type="button"
                  className="mail-button mail-more"
                  disabled={loading}
                  onClick={() => refresh(false, true)}
                >
                  {s.more}
                </button>
              )}
            </>
          )}
        </section>
        <article className="mail-pane mail-reader" aria-busy={waiting || undefined}>
          {reading ? (
            <>
              <button
                type="button"
                className="mail-button mail-back"
                onClick={() => {
                  resetReader();
                  // The list is hidden on narrow screens while a message is open: focus it after React commits it.
                  focusList.current = true;
                  render();
                }}
              >
                {'← ' + s.back}
              </button>
              {'from' in reading ? (
                <MailReader
                  key={state.readerId + String(reading.unread)}
                  access={access} mailbox={active?.id} message={reading}
                  url={(suffix) => base + messageUrl(reading.uid, suffix)}
                  compose={compose}
                  toggle={(button) => toggle(reading, button)}
                  own={active?.email ?? ''}
                  junk={role === 'junk'}
                  filing={
                    openRow && (
                      <MailActions
                        key={state.readerId}
                        role={role}
                        folder={state.folder}
                        folders={state.unified ? [] : state.folders}
                        starred={!!openRow.starred}
                        pinned={!!openRow.pinned}
                        disabled={state.acting}
                        act={(operation, destination) => void act(operation, [openRow], destination)}
                      />
                    )
                  }
                />
              ) : waiting ? (
                <p>{s.loading}</p>
              ) : (
                <p className="mail-error">{reading.error}</p>
              )}
            </>
          ) : (
            ready && <p className="mail-placeholder">{s.emptyReader}</p>
          )}
        </article>
      </div>
      {createPortal(
        <p className={'mail-status' + (state.error ? ' mail-error' : '')} role="status" data-gone={dismissed === state.noticeId ? 'true' : undefined}>
        {state.notice}
      </p>,
        document.body,
      )}
      <dialog
        className="mail-dialog"
        ref={dialog}
        aria-labelledby="praxis-mail-dialog-title"
        onClose={(e) => {
          if (!e.currentTarget.open) show(null);
        }}
      >
        {screen && (
          <>
            <header key={"title-" + screen.kind} className="mail-dialog-head">
              <h3 id="praxis-mail-dialog-title">{title[screen.kind]}</h3>
              <button type="button" aria-label={s.close} className="mail-button mail-icon" onClick={close}>
                ×
              </button>
            </header>
            <div className="mail-dialog-content" key={screen.kind}>
              {screen.kind === 'compose' ? (
                <Composer
                  {...screen}
                  accounts={accounts}
                  from={(sender) => show({ ...screen, sender })}
                  review={(draft) => show({ ...screen, kind: 'review', draft })}
                />
              ) : screen.kind === 'review' ? (
                <Review
                  {...screen}
                  edit={() => show({ ...screen, kind: 'compose' })}
                  close={close}
                  notice={notice}
                  sent={(to, copy, rejected) => {
                    state.receipt = { account: screen.sender, to, copy, rejected, at: Date.now() };
                    render();
                  }}
                />
              ) : (
                <AccountsDialog
                  screen={screen as AccountScreen}
                  accounts={accounts}
                  limit={state.limit}
                  show={show}
                  close={close}
                  remove={remove}
                  tone={tone}
                  renamed={(saved) => {
                    state.accounts = state.accounts.map((x) => (x.id === saved.id ? saved : x));
                    if (state.active?.id === saved.id) state.active = saved;
                    if (state.receipt?.account.id === saved.id) state.receipt.account = saved;
                    render();
                  }}
                  added={(a) => {
                    state.accounts.push(a);
                    if (state.unified) chooseAll();
                    else choose('INBOX', a);
                  }}
                />
              )}
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

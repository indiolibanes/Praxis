import { readOnly as mailReadOnly } from './mail-links';
import { useLayoutEffect, useState, useRef } from 'react';
import {
  s,
  lang,
  api,
  explain,
  code,
  base,
  type Account,
  type Folder,
  type Row,
  type Message,
  type Draft,
} from './mail-copy';
import { MailReader, date } from './MailReader';
import { AccountsDialog, type AccountScreen } from './MailAccounts';
import { Composer, Review } from './MailCompose';
export { lang } from './mail-copy';
export const heading = s.heading;
type Screen = AccountScreen | { kind: 'compose' | 'review'; sender: Account; draft: Draft };
type Reading = Message | { uid: number; error?: string };
type Item = Row & { box?: string; validity?: string };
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
  unread: {} as Record<string, number>,
  checkedAt: 0,
  stale: false,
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
  const [, update] = useState(0),
    render = () => update((i) => i + 1);
  const [screen, show] = useState<Screen | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    shell = useRef<HTMLElement>(null);
  const [hidden, hide] = useState(false);
  function notice(message: string, error = false) {
    state.notice = message;
    state.error = error;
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
    async function worker() {
      for (let account = queue.shift(); account; account = queue.shift()) {
        const box = account.id;
        try {
          const data = await api<{ items: Row[]; uidValidity: string }>(
            'accounts/' + box + '/messages?' + new URLSearchParams({ folder: 'INBOX' }),
          );
          if (operation !== state.refreshId) return;
          if (
            state.active?.id === box &&
            state.reading &&
            state.items.some((x) => x.box === box && x.validity !== data.uidValidity)
          )
            resetReader();
          state.unread[box] = count(data.items);
          state.items = state.items
            .filter((x) => x.box !== box)
            .concat(data.items.map((item) => ({ ...item, box, validity: data.uidValidity })))
            .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
          render();
        } catch {
          failed.push(account.email);
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (operation !== state.refreshId) return;
    state.failed = failed;
    state.checkedAt = Date.now();
  }
  async function refresh(withFolders: boolean, older = false, quiet = false) {
    const operation = ++state.refreshId;
    state.loading = true;
    state.listError = '';
    render();
    try {
      if (state.unified) {
        await refreshAll(operation);
        if (operation === state.refreshId && !quiet) notice('');
        return;
      }
      if (withFolders) {
        const result = await api<{items: Folder[]}>(url('/folders'));
        if (operation !== state.refreshId) return;
        state.folders = result.items;
        if (!state.folders.some((f) => f.path === state.folder))
          state.folder =
            state.folders.find((f) => f.path.toUpperCase() === 'INBOX')?.path ?? state.folders[0]?.path ?? 'INBOX';
        render();
      }
      const data = await api<{items: Row[]; uidValidity: string; next: number | null}>(
        url('/messages', {
          folder: state.folder,
          ...(older ? { before: String(state.next), validity: state.validity } : {}),
        }),
      );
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
        : (data.items as Item[]).concat(tail);
      if (!older && state.folder.toUpperCase() === 'INBOX') state.unread[state.active!.id] = count(data.items);
      state.stale = false;
      state.checkedAt = Date.now();
      if (!quiet) notice('');
    } catch (e) {
      if (operation !== state.refreshId) return;
      if (quiet) state.stale = true;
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
    reset();
    void refresh(!!account);
  }
  function chooseAll() {
    state.unified = true;
    remember(true);
    state.active ??= state.accounts[0]!;
    state.folders = [];
    state.folder = 'INBOX';
    reset();
    void refresh(false);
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
    state.reading = { uid: item.uid };
    render();
    try {
      const result = await api<Message>(messageUrl(item.uid));
      if (operation !== state.readerId) return;
      state.reading = result;
    } catch (e) {
      if (operation !== state.readerId) return;
      state.reading = { uid: item.uid, error: explain(e) };
    }
    render();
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
      if (['authentication_required', 'invalid_session', 'session_expired'].includes(code(e)))
        document.querySelector<HTMLElement>('[data-praxis-actions]')!.hidden = false;
      state.phase = 'failed';
      notice(explain(e), true);
    }
  }
  useLayoutEffect(() => {
    const clear = () => {
      dialog.current?.close();
      state.refreshId++;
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
            {s.new}
          </button>
          <button
            type="button"
            aria-label={s.manage}
            className="mail-button"
            disabled={!accounts.length}
            onClick={() => show({ kind: 'manage' })}
          >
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
                <h3>{s.accounts}</h3>
                <small>{accounts.length + ' / ' + state.limit}</small>
              </div>
              <div className="mail-account-tabs">
                {accounts.length > 1 && (
                  <button type="button" className="mail-account mail-all" aria-pressed={state.unified} onClick={chooseAll}>
                    <Avatar value="∗" />
                    <span className="mail-account-text">
                      <strong>{s.all}</strong>
                    </span>
                  </button>
                )}
                {accounts.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    className="mail-account"
                    aria-pressed={!state.unified && active?.id === a.id}
                    onClick={() => choose('INBOX', a)}
                  >
                    <Avatar value={a.label} />
                    <span className="mail-account-text">
                      <strong>{a.label}</strong>
                      {a.label !== a.email && <small>{a.email}</small>}
                    </span>
                    {!!state.unread[a.id] && (
                      <span className="mail-badge" title={state.unread[a.id] + ' ' + s.unreadRecent}>
                        {state.unread[a.id]}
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
                  <h3 className="mail-folders-title">{s.folders}</h3>
                  <div className="mail-folders">
                    {state.folders.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        className="mail-folder"
                        aria-pressed={state.folder === f.path}
                        onClick={() => choose(f.path)}
                      >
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
              {state.stale && <p className="mail-placeholder mail-error">{s.stale + ' ' + clock(state.checkedAt)}</p>}
              {!!state.failed.length && (
                <p className="mail-placeholder mail-error">{s.partialAll + ' ' + state.failed.join(', ')}</p>
              )}
              {state.listError ? (
                <p className="mail-placeholder mail-error">{state.listError}</p>
              ) : (
                !items.length && <p className="mail-placeholder">{loading ? s.loading : s.emptyFolder}</p>
              )}
              <div className="mail-rows">
                {items.map((item) => {
                  const from = item.from[0]?.name || item.from[0]?.address || s.unknown;
                  const box = item.box && accounts.find((a) => a.id === item.box);
                  return (
                    <button
                      type="button"
                      key={(item.box ?? '') + item.uid}
                      className={'mail-row' + (item.unread ? ' mail-row-unread' : '')}
                      aria-pressed={reading?.uid === item.uid && (!item.box || item.box === active.id)}
                      onClick={() => open(item)}
                    >
                      <Avatar value={from} />
                      <span className="mail-row-text">
                        <strong>{from}</strong>
                        <span>{item.subject || s.noSubject}</span>
                        {box && <small>{box.email}</small>}
                      </span>
                      <time>{date(item.date)}</time>
                    </button>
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
      <p className={'mail-status' + (state.error ? ' mail-error' : '')} role="status">
        {state.notice}
      </p>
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

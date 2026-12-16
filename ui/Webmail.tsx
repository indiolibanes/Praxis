import { readOnly as mailReadOnly } from './mail-links';
import { useLayoutEffect, useState, useRef } from 'react';
import {
  s,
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
const initial = () => ({
  accounts: [] as Account[],
  limit: 5,
  active: null as Account | null,
  folders: [] as Folder[],
  folder: 'INBOX',
  items: [] as Row[],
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
  async function refresh(withFolders: boolean, older = false) {
    const operation = ++state.refreshId;
    state.loading = true;
    state.listError = '';
    render();
    try {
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
      if (!older && state.validity && state.validity !== data.uidValidity) resetReader();
      state.validity = data.uidValidity;
      state.next = data.next;
      state.items = older
        ? state.items.concat(data.items.filter((item: Row) => !state.items.some((x) => x.uid === item.uid)))
        : data.items;
      notice('');
    } catch (e) {
      if (operation === state.refreshId) state.listError = explain(e);
    } finally {
      if (operation === state.refreshId) {
        state.loading = false;
        render();
      }
    }
  }
  function choose(folder: string, account?: Account) {
    if (account) {
      state.active = account;
      state.folders = [];
    }
    state.sidebarId++;
    state.folder = folder;
    state.items = [];
    state.next = null;
    state.validity = '';
    resetReader();
    void refresh(!!account);
  }
  function remove(account: Account) {
    state.accounts = state.accounts.filter((a) => a.id !== account.id);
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
  async function open(item: Row) {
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
      const row = state.items.find((x) => x.uid === m.uid);
      if (row) row.unread = unread;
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
      if (state.accounts[0]) choose('INBOX', state.accounts[0]);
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
    addEventListener('pagehide', clear);
    addEventListener('pageshow', restore);
    void start();
    return () => {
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
                {accounts.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    className="mail-account"
                    aria-pressed={active?.id === a.id}
                    onClick={() => choose('INBOX', a)}
                  >
                    <Avatar value={a.label} />
                    <span className="mail-account-text">
                      <strong>{a.label}</strong>
                      {a.label !== a.email && <small>{a.email}</small>}
                    </span>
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
                <h3>{label(state.folders.find((f) => f.path === state.folder))}</h3>
                <button
                  type="button"
                  className="mail-button mail-icon"
                  aria-label={s.refresh}
                  title={s.refresh}
                  disabled={loading}
                  onClick={() => refresh(true)}
                >
                  ↻
                </button>
              </header>
              {state.listError ? (
                <p className="mail-placeholder mail-error">{state.listError}</p>
              ) : (
                !items.length && <p className="mail-placeholder">{loading ? s.loading : s.emptyFolder}</p>
              )}
              <div className="mail-rows">
                {items.map((item) => {
                  const from = item.from[0]?.name || item.from[0]?.address || s.unknown;
                  return (
                    <button
                      type="button"
                      key={item.uid}
                      className={'mail-row' + (item.unread ? ' mail-row-unread' : '')}
                      aria-pressed={reading?.uid === item.uid}
                      onClick={() => open(item)}
                    >
                      <Avatar value={from} />
                      <span className="mail-row-text">
                        <strong>{from}</strong>
                        <span>{item.subject || s.noSubject}</span>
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
                <Composer {...screen} review={(draft) => show({ ...screen, kind: 'review', draft })} />
              ) : screen.kind === 'review' ? (
                <Review
                  {...screen}
                  edit={() => show({ ...screen, kind: 'compose' })}
                  close={close}
                  notice={notice}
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
                    accounts.push(a);
                    choose('INBOX', a);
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

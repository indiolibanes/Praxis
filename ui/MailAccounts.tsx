import { useRef, useState } from 'react';
import { mailConnection, providerNames } from '../src/domain/mail-providers';
import { s, providers, api, explain, type Account } from './mail-copy';
import { a as words } from './mail-actions-copy';
import { Icon } from './MailIcon';
export type AccountScreen = { kind: 'providers' | 'manage' | 'add' } | { kind: 'remove'; account: Account };
type Props = {
  screen: AccountScreen;
  accounts: Account[];
  limit: number;
  show: (screen: AccountScreen) => void;
  close: () => void;
  remove: (account: Account) => void;
  added: (account: Account) => void;
  renamed: (account: Account) => void;
  tone: (id: string) => string;
};
function ManageRow({ account, tone, show, renamed }: Pick<Props, 'show' | 'renamed'> & { account: Account; tone: string }) {
  const [status, report] = useState(''),
    [busy, lock] = useState(false);
  return (
    <div className="mail-manage-row" data-tone={tone}>
      <div className="mail-account-text">
        <strong>{account.email}</strong>
        <small>
          {providerNames[account.provider as keyof typeof providerNames] ||
            (account.provider === 'custom' ? s.custom : providerNames.purelymail)}
        </small>
      </div>
      <form
        className="mail-rename"
        onSubmit={async (e) => {
          e.preventDefault();
          const field = e.currentTarget.querySelector('input')!;
          lock(true);
          report(s.loading);
          try {
            const saved = await api<Account>('accounts/' + account.id, 'PUT', { label: field.value });
            field.value = saved.label;
            renamed(saved);
            report(words.renamed);
          } catch (e) {
            report(explain(e));
          } finally {
            lock(false);
          }
        }}
      >
        <input maxLength={40} defaultValue={account.label} aria-label={words.nickname + ': ' + account.email} />
        <button type="submit" className="mail-button mail-rename-save" disabled={busy}>
          <Icon name="rename" />
          {words.rename}
        </button>
      </form>
      <p className="mail-rename-status" role="status">{status}</p>
      <button type="button" className="mail-button mail-disconnect" onClick={() => show({ kind: 'remove', account })}>
        <Icon name="close" />
        {s.disconnect}
      </button>
    </div>
  );
}
function Cards({ select }: { select?: (value: string) => void }) {
  const Container = select ? 'fieldset' : 'ul',
    Card = select ? 'label' : 'li';
  return (
    <Container className="mail-provider-list">
      {select && <legend>{s.provider}</legend>}
      {providers.map(({ id, name, hint, unavailable }) => (
        <Card className="mail-provider-card" key={id}>
          {select && (
            <input
              type="radio"
              name="provider"
              value={id}
              required={!unavailable}
              disabled={!!unavailable}
              aria-label={name}
              aria-describedby={'mail-provider-hint-' + id}
              onChange={() => select(id)}
            />
          )}
          <span className="mail-provider-mark" aria-hidden={id === 'custom' || undefined}>
            {id === 'custom' ? '✉︎' : <img src={'/assets/mail-' + id + '.png'} alt="" width={32} height={32} />}
          </span>
          <span className="mail-provider-copy">
            <strong>{name}</strong>
            <small id={select ? 'mail-provider-hint-' + id : undefined}>{hint}</small>
          </span>
        </Card>
      ))}
    </Container>
  );
}
export function AccountsDialog({ screen, accounts, limit, show, close, remove, added, renamed, tone }: Props) {
  const [provider, set] = useState(''),
    [status, error] = useState(''),
    [busy, lock] = useState(false),
    [done, confirm] = useState('');
  const another = useRef(false);
  const [server, choose] = useState('purelymail');
  const preset = provider === 'custom' && server === 'purelymail',
    manual = provider === 'custom' && !preset,
    config = preset ? mailConnection('purelymail') : provider && !manual ? mailConnection(provider) : null;
  const feedback = (
    <p className="mail-error" role="status">
      {status}
    </p>
  );
  if (screen.kind === 'providers') return <Cards />;
  if (screen.kind === 'manage')
    return (
      <>
        {accounts.map((account) => (
          <ManageRow key={account.id} account={account} tone={tone(account.id)} show={show} renamed={renamed} />
        ))}
        {accounts.length < limit && (
          <button type="button" className="mail-button mail-primary" onClick={() => show({ kind: 'add' })}>
            {s.add}
          </button>
        )}
      </>
    );
  if (screen.kind === 'remove')
    return (
      <>
        <strong>{screen.account.email}</strong>
        <p>{s.disconnectHint}</p>
        {feedback}
        <button
          type="button"
          className="mail-button mail-primary mail-disconnect"
          disabled={busy}
          onClick={async (e) => {
            const button = e.currentTarget;
            lock(true);
            try {
              await api('accounts/' + screen.account.id, 'DELETE');
              if (button.isConnected) close();
              remove(screen.account);
            } catch (e) {
              error(explain(e));
            } finally {
              lock(false);
            }
          }}
        >
          {s.disconnect}
        </button>
      </>
    );
  return (
    <>
      <p>{s.accountsHint}</p>
      <form
        className="mail-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!provider || busy) return;
          const again = another.current;
          another.current = false;
          const form = e.currentTarget;
          const [email, name, password, imapHost, smtpHost, sent, imapUser, smtpUser, smtpPassword] = Array.from(
            form.querySelectorAll<HTMLInputElement>('.mail-credentials input'),
          );
          const [imapPort, smtpPort] = Array.from(form.querySelectorAll<HTMLSelectElement>('.mail-servers select'));
          const data = {
            email: email!.value,
            label: name!.value,
            provider,
            password: password!.value,
            imapUser: imapUser!.value.trim(),
            smtpUser: smtpUser!.value.trim(),
            smtpPassword: smtpPassword!.value,
            ...(manual
              ? {
                  imap: { host: imapHost!.value, port: Number(imapPort!.value) },
                  smtp: { host: smtpHost!.value, port: Number(smtpPort!.value) },
                  serverSavesSent: sent!.checked,
                }
              : preset && config
                ? {
                    imap: { host: config.imap.host, port: config.imap.port },
                    smtp: { host: config.smtp.host, port: config.smtp.port },
                    serverSavesSent: false,
                  }
                : {}),
          };
          password!.value = smtpPassword!.value = '';
          lock(true);
          confirm('');
          error(s.loading);
          try {
            const a = await api<Account>('accounts', 'POST', data);
            added(a);
            if (!form.isConnected) return;
            if (!again) return close();
            email!.value = name!.value = imapUser!.value = smtpUser!.value = '';
            error('');
            confirm(s.added + ' ' + a.email);
            email!.focus();
          } catch (e) {
            error(explain(e));
          } finally {
            lock(false);
          }
        }}
      >
        <Cards select={set} />
        <fieldset className="mail-form mail-credentials" hidden={!provider} disabled={!provider}>
          {provider === 'custom' && (
            <label className="mail-field">
              {s.server}
              <select className="mail-server-preset" value={server} onChange={(e) => choose(e.target.value)}>
                <option value="purelymail">{providerNames.purelymail}</option>
                <option value="manual">{s.otherServer}</option>
              </select>
            </label>
          )}
          {preset && <p>{s.purelymailHint}</p>}
          <p className="mail-provider-summary" hidden={!config}>
            {config
              ? config.imap.host + ':' + config.imap.port + ' · ' + config.smtp.host + ':' + config.smtp.port
              : ''}
          </p>
          <label className="mail-field">
            {s.address}
            <input type="email" required maxLength={254} autoComplete="off" />
          </label>
          <label className="mail-field">
            {s.label}
            <input maxLength={40} />
          </label>
          <label className="mail-field">
            {s.password}
            <input type="password" required maxLength={256} autoComplete="new-password" />
          </label>
          <fieldset className="mail-form mail-servers" hidden={!manual} disabled={!manual}>
            <label className="mail-field">
              {s.imapHost}
              <input required maxLength={253} placeholder="imap.example.com" autoCapitalize="none" />
            </label>
            <label className="mail-field">
              {s.imapPort}
              <select aria-label={s.imapPort}>
                <option value="993">TLS · 993</option>
                <option value="143">STARTTLS · 143</option>
              </select>
            </label>
            <label className="mail-field">
              {s.smtpHost}
              <input required maxLength={253} placeholder="smtp.example.com" autoCapitalize="none" />
            </label>
            <label className="mail-field">
              {s.smtpPort}
              <select aria-label={s.smtpPort}>
                <option value="465">TLS · 465</option>
                <option value="587">STARTTLS · 587</option>
              </select>
            </label>
            <label className="mail-check">
              <input type="checkbox" />
              {' ' + s.serverSavesSent}
            </label>
          </fieldset>
          <details className="mail-login">
            <summary>{s.loginOptions}</summary>
            <p>{provider === 'icloud' ? s.icloudLogin : s.defaultLogin}</p>
            <label className="mail-field">
              {s.imapUser}
              <input type="text" maxLength={256} autoComplete="off" autoCapitalize="none" />
            </label>
            <label className="mail-field">
              {s.smtpUser}
              <input type="text" maxLength={256} autoComplete="off" autoCapitalize="none" />
            </label>
            <label className="mail-field">
              {s.smtpPassword}
              <input type="password" maxLength={256} autoComplete="new-password" />
            </label>
          </details>
          {feedback}
          {done && (
            <p className="mail-success" role="status">
              {done}
            </p>
          )}
          <button type="submit" className="mail-button mail-primary" disabled={busy}>
            {s.connect}
          </button>
          <button
            type="button"
            className="mail-button mail-add-another"
            disabled={busy}
            onClick={(e) => {
              const form = e.currentTarget.form!;
              another.current = form.checkValidity();
              form.requestSubmit();
            }}
          >
            {s.addAnother}
          </button>
        </fieldset>
      </form>
    </>
  );
}

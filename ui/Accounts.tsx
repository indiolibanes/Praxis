import { useLayoutEffect, useRef, useState } from 'react';
import { message, personal } from './personal-api';
import { PersonalProfile } from './Profile';
import { settle } from '../web/share/src/scripts/praxis-motion.js';

interface Account {
  id: string;
  display_name?: string;
  email: string;
  role: 'owner' | 'member';
  status: 'active' | 'invited' | 'disabled';
}
const roles = { owner: 'Responsável', member: 'Membro' };
const states = { active: 'Ativa', invited: 'Convite pendente', disabled: 'Pausada' };
const failures = {
  already_invited: 'Este e-mail já tem um convite ou uma conta.',
  invalid_input: 'Confira o e-mail digitado.',
  owner_only: 'Só a pessoa responsável pode convidar.',
  read_only: 'A gestão de contas não está habilitada neste ambiente.',
};

function Row({ account, refresh, highlight }: { account: Account; refresh: () => Promise<void>; highlight: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pause = account.status !== 'disabled';
  const label = account.display_name || account.email;
  async function toggle() {
    if (pause && !confirm('Pausar o acesso de ' + label + '? Os registros dessa pessoa ficam guardados.')) return;
    setBusy(true);
    try {
      await personal('accounts/' + encodeURIComponent(account.id), 'PATCH', { status: pause ? 'disabled' : 'active' });
      await refresh();
    } catch { setFailed(true); setBusy(false); }
  }
  return <li className={'praxis-account' + (highlight ? ' praxis-account--new' : '')}>
    <div className="praxis-account__who"><strong>{label}</strong>
      {account.display_name && <span className="praxis-account__email">{account.email}</span>}</div>
    <div className="praxis-account__chips">
      <span className="praxis-chip">{roles[account.role] || account.role}</span>
      <span className={'praxis-chip praxis-chip--' + account.status}>{states[account.status] || account.status}</span>
    </div>
    {account.role !== 'owner' && <button type="button" className="praxis-button" disabled={busy} onClick={toggle}>
      {failed ? 'Não foi possível alterar. Tentar de novo' : pause ? 'Pausar acesso' : 'Restaurar acesso'}
    </button>}
  </li>;
}

type Props = { section: HTMLElement; writer?: boolean; fail: (reason: unknown) => void };
function Invitations({ section, fail }: Pick<Props, 'section' | 'fail'>) {
  const email = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [list, setList] = useState({ items: [] as Account[], generation: 0, created: false });
  async function refresh(created = false) {
    const { items } = await personal<{items: Account[]}>('accounts');
    if (!Array.isArray(items) || items.some(item => !item)) throw new Error('Invalid accounts');
    setList(previous => ({ items, generation: previous.generation + 1, created }));
  }
  useLayoutEffect(() => { void refresh().then(() => settle(section), fail); }, [section, fail]);
  async function invite(form: HTMLFormElement) {
    const input = email.current!;
    if (!input.checkValidity()) { setStatus(failures.invalid_input); input.focus(); return; }
    setBusy(true);
    setStatus('Criando convite…');
    try {
      const display = name.current!.value;
      const { account } = await personal<{account: Account}>('accounts', 'POST',
        { email: input.value, ...(display.trim() && { display_name: display }) });
      setStatus('Convite criado para ' + account.email + '. Avise a pessoa: o acesso começa no primeiro login.');
      form.reset();
      await refresh(true);
    } catch (error) { setStatus(message(error, failures, 'Não foi possível criar o convite agora.')); }
    finally { setBusy(false); }
  }
  return <>
    <h3 className="praxis-subheading" id="praxis-invitations">Convidar alguém</h3>
    <p className="control-hint">Use o e-mail com que a pessoa vai entrar. O acesso só funciona depois que o mesmo e-mail estiver liberado no Cloudflare Access.</p>
    <form className="praxis-form praxis-invite" onSubmit={event => { event.preventDefault(); void invite(event.currentTarget); }}>
      <label>E-mail<input type="email" ref={email} maxLength={320} required autoComplete="off" /></label>
      <label>Nome (opcional)<input type="text" ref={name} maxLength={120} /></label>
      <button type="submit" className="praxis-button praxis-button--primary" disabled={busy}>Enviar convite</button>
      <p className="praxis-feedback" role="status">{status}</p>
    </form>
    <ul className="praxis-accounts">{list.items.map((account, index) =>
      <Row key={list.generation + ':' + account.id} account={account} refresh={refresh}
        highlight={list.created && index === list.items.length - 1} />)}</ul>
  </>;
}

// As in the legacy view, the account record decides who manages invitations; the session only gates the route.
export function Accounts({ section, writer = false, fail }: Props) {
  const [me, setMe] = useState<Account>();
  useLayoutEffect(() => {
    document.title = 'Minha conta · Praxis';
    void personal<{account: Account}>('me').then(({ account }) => {
      if (!account?.email) throw new Error('Missing account');
      setMe(account);
      if (!(writer && account.role === 'owner')) settle(section);
    }).catch(fail);
  }, [section, writer, fail]);
  // The stored account decides who manages invitations; a session role without self-service writes never does.
  const manage = writer && me?.role === 'owner';
  return <>
    <h2 className="praxis-heading">Minha conta</h2>
    {me && <>
      <section className="praxis-account-card">
        <p className="overline">E-mail de acesso</p>
        <strong className="praxis-account-card__name">{me.email}</strong>
        <p className="control-hint">O Cloudflare Access pode usar um código por e-mail. Se você usa um provedor com senha, altere-a no próprio provedor.</p>
        {manage && <a className="praxis-back" href="#praxis-invitations">Gerenciar convites</a>}
      </section>
      {writer && <PersonalProfile />}
      {manage ? <Invitations section={section} fail={fail} /> :
        <p>Candidaturas, respostas, oportunidades e pacotes do “Abrir com o Gemini” são só seus. A pessoa responsável pela instalação gerencia os convites, mas não vê o seu conteúdo pela interface.</p>}
    </>}
  </>;
}

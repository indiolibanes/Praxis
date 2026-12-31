import { Integrations } from './Integrations';
import { Documents } from './Documents';
import { Knowledge } from './Knowledge';
import { History } from './History';
import { getVaultSession, type Session } from './session';
import { requestPraxis } from './http';
import { failure } from "./failure";
import { enter } from './motion';
import { Overview, records, type Application } from './Overview';
import { memo, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Boundary } from './Boundary';
import { Install } from './Install';

// Hydrate the static fallback, including its formatting text nodes.
const line = (spaces: number) => '\n' + ' '.repeat(spaces);

const Navigation = memo(function Navigation({ watch, mail, updates, freelance }: { updates: boolean; freelance?: boolean | undefined; mail: string | undefined; watch?: typeof import('./Watchdog') | undefined }) {
  const [expanded, setExpanded] = useState(false);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    if (!watch) return;
    const media = matchMedia('(max-width: 40rem)');
    const sync = () => setNarrow(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [watch]);
  const menu = useRef<HTMLDetailsElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useLayoutEffect(() => {
    const element = menu.current!;
    // A person may open the native menu before hydration finishes.
    setMenuOpen(element.open);
    function outside(event: MouseEvent) {
      if (element.open && event.target instanceof Node && !element.contains(event.target)) element.open = false;
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !element.open || !element.contains(document.activeElement)) return;
      element.open = false;
      element.querySelector('summary')?.focus();
      event.preventDefault();
    }
    document.addEventListener('click', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  // The legacy session adapter owns optional visibility after hydration.
  return <>
    {watch && <button type="button" className="watch-global-toggle" hidden={!narrow} aria-expanded={expanded}
      aria-controls="watch-global-nav" onClick={() => setExpanded(open => !open)}>{watch.label('praxisNav')}</button>}
    <nav id={watch ? 'watch-global-nav' : undefined} hidden={!!watch && narrow && !expanded} data-praxis-nav="" aria-label="Navegação da Praxis">
    {line(8)}<a href="/app"><span aria-hidden="true">⌂</span>Visão geral</a>
    {line(8)}<details className="praxis-career-menu" data-career-menu="" ref={menu}
      onToggle={event => setMenuOpen(event.currentTarget.open)}
      onBlur={event => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}>
      {line(10)}<summary><span aria-hidden="true">✦</span>Vagas</summary>
      {line(10)}<div className="praxis-career-links">
        {line(12)}<a href="/?view=opportunities">Oportunidades</a>
        {freelance && <>{line(12)}<a href="/?view=freelance" aria-current={view === 'freelance' ? 'page' : undefined}>{params.get('lang') === 'en' ? 'Freelance queue' : params.get('lang') === 'it' ? 'Coda freelance' : 'Fila freelance'}</a></>}
        {line(12)}<a href="/?view=applications">Candidaturas</a>
        {line(12)}<a href="/?view=radar" data-praxis-radar="" hidden>Radar Pessoal</a>
        {line(12)}<a href="/?view=history">Histórico de candidaturas</a>
        {line(12)}<a href="/?view=resume">Currículo</a>
        {line(12)}<a href="/?view=knowledge">Banco de respostas</a>
        {line(12)}<a href="/?view=documents">Documentos</a>
        {menuOpen && <>{line(12)}<a href="/?view=limits" aria-current={view === 'limits' ? 'page' : undefined}>
          {params.get('lang') === 'en' ? 'Limits Lab' : params.get('lang') === 'it' ? 'Laboratorio dei limiti' : 'Laboratório de limites'}
        </a></>}
        {line(10)}
      </div>
      {line(8)}
    </details>
    {line(8)}<a href="/subscriptions" data-praxis-watchdog="" hidden={!watch} aria-current={watch ? 'page' : undefined}><span aria-hidden="true">◷</span>Assinaturas</a>
    {updates && <>{line(8)}<a href="/?view=updates" aria-current={view === 'updates' ? 'page' : undefined}><span aria-hidden="true">↻</span>Apps</a></>}
    {line(8)}<a href="/webmail" aria-current={mail ? "page" : undefined}><span aria-hidden="true">✉</span>{mail || 'Correio'}</a>
    {line(8)}<a href="/?view=integrations"><span aria-hidden="true">⇄</span>Integrações</a>
    {line(6)}
  </nav></>;
});

const params = new URLSearchParams(location.search);
const requested = params.get('view') || 'overview';
// Unrecognized views have always opened the overview.
const view = ['history', 'knowledge', 'documents', 'integrations', 'applications', 'opportunities',
  'limits', 'accounts', 'resume', 'radar', 'mail', 'updates', 'freelance'].includes(requested) ? requested : 'overview';
const selected = params.get('app');
// Self-service writes follow the role, not the global readOnly flag: an owner or member edits their own profile,
// photo and résumé; a reader or an unknown role gets no write control (owner decision, stage 6).
const writer = (session: { roles: { praxis?: string } }) => session.roles.praxis === 'owner' || session.roles.praxis === 'member';
const subscriptions = location.pathname === '/subscriptions';
const webmail = location.pathname === "/webmail" || (location.pathname === "/app" && view === "mail");

const radar = view === 'radar';
type RadarModule = typeof import('./Radar');

// Each section has its own browser-tab icon; the overview keeps the brand mark.
const tabIcon = webmail ? 'mail' : subscriptions ? 'subscriptions' : view === 'integrations' ? 'integrations'
  : view === 'updates' ? 'apps' : view === 'overview' || view === 'accounts' ? '' : 'jobs';
if (tabIcon) document.querySelector('link[rel="icon"]')?.setAttribute('href', '/assets/tab-' + tabIcon + '.svg');

function Shell({ host }: { host: HTMLElement }) {
  const [page, setPage] = useState<{
    session: Session;
    items: Application[];
    section: HTMLElement;
    applicationRoutes: typeof import('./ApplicationRoutes') | undefined;
    opportunities: typeof import('./Opportunities') | undefined;
    freelance: typeof import('./FreelanceQueue') | undefined;
    limits: typeof import('./LimitsLab') | undefined;
    accounts: typeof import('./Accounts') | undefined;
    resume: typeof import('./Resume') | undefined;
    updates: typeof import('./Updates') | undefined;
    radarPage?: { module: RadarModule; data: Awaited<ReturnType<RadarModule['loadRadar']>> };
    detail: unknown;
  }>();
  const [access, setAccess] = useState<"writer"|"reader">();
  const [mail, setMail] = useState<typeof import("./Webmail")>();
  const [watch, setWatch] = useState<typeof import('./Watchdog')>();
  const [writable, setWritable] = useState(false);
  const [updates, setUpdates] = useState(false);
  const [error, setError] = useState('');
  const fail = useCallback((reason: unknown) => {
    host.querySelector('[data-praxis-results]')?.classList.remove('praxis-enter');
    setError(failure(reason));
  }, [host]);
  // The legacy Radar document leaves both the account pill and mode empty.
  const email = radar ? undefined : page?.session.account?.email;
  const denied = radar && page && !page.radarPage;
  const notice = denied ? 'O Radar Pessoal está disponível para contas convidadas no piloto.' : '';
  useLayoutEffect(() => {
    if (webmail) {
      import('./Webmail').then(module => {
        document.documentElement.dataset.mailView = 'true';
        document.title = module.heading + ' · Praxis';
        setMail(module);
        void getVaultSession().then(session => {
          if (session.updates) setUpdates(true);
          if (session.mailLinks) setAccess(writer(session) ? "writer" : "reader");
        }).catch(() => {});
      }).catch(fail);
      return;
    }
    if (subscriptions) {
      import('./Watchdog').then(module => {
        document.body.classList.add('watchdog-page');
        document.documentElement.lang = module.lang;
        document.title = module.label('title') + ' · Praxis';
        void getVaultSession().then(session => { if (session.updates) setUpdates(true); }).catch(() => {});
        setWatch(module);
      }).catch(fail);
      return;
    }
    const section = host.querySelector<HTMLElement>('[data-praxis-results]')!;
    if (!radar) {
      enter(section);
      for (const anchor of host.querySelectorAll<HTMLAnchorElement>('[data-praxis-nav] a')) {
        const url = new URL(anchor.href);
        // Subscriptions and webmail are separate pages: without this they read as the overview.
        if (url.pathname !== '/' && url.pathname !== '/app') continue;
        const target = url.searchParams.get('view') || 'overview';
        if (target === view) anchor.setAttribute('aria-current', selected ? 'location' : 'page');
        else if (view === 'history' && target === 'applications') anchor.setAttribute('aria-current', 'location');
        else continue;
        if (view !== 'overview') document.title = anchor.textContent.trim() + ' · Praxis';
      }
    }
    const isApplications = view === 'applications';
    const data = view === 'overview' || (isApplications && !selected) ? records() : Promise.resolve([]);
    const detailRequest = isApplications && selected
      ? requestPraxis('/api/praxis/v1/applications/' + encodeURIComponent(selected)) : Promise.resolve(null);
    const sessionRequest = getVaultSession();
    const routeModule = isApplications ? import('./ApplicationRoutes') : Promise.resolve(undefined);
    const opportunitiesModule = view === 'opportunities' ? import('./Opportunities') : Promise.resolve(undefined);
    const freelanceModule = view === 'freelance' ? import('./FreelanceQueue') : Promise.resolve(undefined);
    const limitsModule = view === 'limits' ? import('./LimitsLab') : Promise.resolve(undefined);
    const accountsModule = view === 'accounts' ? import('./Accounts') : Promise.resolve(undefined);
    const resumeModule = view === 'resume' ? import('./Resume') : Promise.resolve(undefined);
    const updatesModule = view === 'updates' ? import('./Updates') : Promise.resolve(undefined);
    const radarModule = radar ? import('./Radar') : Promise.resolve(undefined);
    Promise.all([sessionRequest, data, detailRequest, routeModule, opportunitiesModule, limitsModule, accountsModule, resumeModule, radarModule, updatesModule, freelanceModule]).then(
      async ([session, items, detail, applicationRoutes, opportunities, limits, accounts, resume, module, updates, freelance]) => {
        if (!session.roles.praxis) throw { code: 'collection_denied' };
        if (session.updates) {
          setUpdates(true);
          if (view === 'updates') document.title = 'Atualizações · Praxis';
        }
        const base = { session, items, section, applicationRoutes, opportunities, limits, accounts, resume, updates, freelance, detail };
        if (module && session.personalRadar === true && session.roles.praxis === 'member') {
          document.title = 'Radar Pessoal · Praxis';
          host.querySelector('[data-praxis-radar]')!.setAttribute('aria-current', 'page');
          try {
            const data = await module.loadRadar();
            setPage({ ...base, radarPage: { module, data } });
          } catch (error) { setError(module.explain(error)); }
        } else setPage(base);
      }).catch(fail);
  }, [host, fail]);

  return <>
    {line(4)}<header className="praxis-hero">
      {line(6)}<div className="praxis-brand">
        {line(8)}<img src="/assets/mark.svg" width="56" height="56" alt="" />
        {line(8)}<div>
          {line(10)}<p className="overline" lang="en">Personal Career Observatory</p>
          {line(10)}<h1>Praxis</h1>
          {line(10)}<p data-praxis-mode="">{page && !radar && (writable ? 'Sessão autenticada · edição de oportunidades habilitada' : page.session.readOnly ? 'Sessão autenticada · somente leitura' : 'Sessão autenticada · ambiente de teste')}</p>
          {line(8)}
        </div>
        {line(6)}
      </div>
      {line(6)}<a className="praxis-account-pill" href="/?view=accounts" data-praxis-account="" hidden={!email} title={email || undefined}
        aria-current={email && view === 'accounts' ? 'page' : undefined}>
        {line(8)}<span className="praxis-account-pill__initial" data-praxis-account-initial="" aria-hidden="true">{email?.slice(0, 1).toUpperCase()}</span>
        {line(8)}<span data-praxis-account-label="">{email ? 'Minha conta' : 'Conta'}</span>
        {line(6)}
      </a>
      {line(4)}
    </header>
    {line(4)}<div className="praxis-body">
      {line(6)}<Navigation mail={mail?.heading} watch={watch} updates={updates} freelance={page?.session.freelance} />
      {line(6)}<p data-praxis-message="" role="status" hidden={(!!mail || !!watch) && !error}>{error || notice || (page ? '' : 'Consultando a Praxis…')}</p>
      {line(6)}<div data-praxis-actions="" hidden={radar || !error}><a href="/cdn-cgi/access/logout">Renovar sessão</a> · <a href="">Tentar novamente</a></div>
      {line(6)}<section data-praxis-results="" lang={mail?.lang} className={page?.radarPage ? 'praxis-radar' : undefined} aria-label="Conteúdo da Praxis">
        {mail && <Boundary fail={fail}><mail.Webmail access={access} /></Boundary>}
        {watch && <Boundary fail={fail}><watch.Watchdog /></Boundary>}
        {page && <Boundary fail={fail}>
          {denied && <a href="/app" rel="noreferrer">Voltar para a Praxis</a>}
          {page.radarPage && <page.radarPage.module.Radar data={page.radarPage.data} email={page.session.account!.email!} />}
          {page.applicationRoutes && <page.applicationRoutes.ApplicationRoutes selected={selected} items={page.items}
            access={page.session.mailLinks ? writer(page.session) ? 'writer' : 'reader' : undefined} detail={page.detail} section={page.section} fail={fail} />}
          {page.opportunities && <page.opportunities.Opportunities selected={params.get('opportunity')}
            history={params.get('history') === '1'} section={page.section} fail={fail} onWritable={setWritable} />}
          {page.freelance && (page.session.freelance && page.session.roles.praxis === 'owner'
            ? <page.freelance.FreelanceQueue section={page.section} />
            : <p>Fila freelance indisponível para esta conta.</p>)}
          {page.limits && (writer(page.session) ? <page.limits.LimitsLab section={page.section} />
            : <page.limits.LimitsReadOnly section={page.section} />)}
          {page.accounts && <page.accounts.Accounts section={page.section} writer={writer(page.session)} fail={fail} />}
          {page.resume && <page.resume.Resume section={page.section} writer={writer(page.session)} fail={fail} />}
          {page.updates && (page.session.updates && page.session.account?.email
            ? <page.updates.Updates section={page.section} account={page.session.account.email} />
            : <p>Atualizações não estão habilitadas para esta conta.</p>)}
          {view === 'overview' && <Overview items={page.items} section={page.section} />}
          {view === 'history' && <History section={page.section} fail={fail} />}
          {view === 'integrations' && <Integrations section={page.section} owner={page.session.roles.praxis === 'owner'} fail={fail} />}
          {view === 'documents' && <Documents section={page.section} writer={writer(page.session)} />}
          {view === 'knowledge' && <Knowledge section={page.section} fail={fail} />}
        </Boundary>}
      </section>
      {line(6)}<Install />
      {line(6)}<noscript><p>Ative o JavaScript para consultar os registros.</p></noscript>
      {line(4)}
    </div>
    {line(2)}
  </>;
}

const main = document.querySelector('main.praxis-workspace');
if (!(main instanceof HTMLElement)) throw new Error('Missing Praxis workspace');
hydrateRoot(main, <Shell host={main} />);

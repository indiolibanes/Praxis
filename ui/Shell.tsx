import { memo, useLayoutEffect, useRef } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Install } from './Install';
import { LegacyMount } from './LegacyMount';

// Hydrate the static fallback, including its formatting text nodes.
const line = (spaces: number) => '\n' + ' '.repeat(spaces);

const Navigation = memo(function Navigation() {
  const menu = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const element = menu.current!;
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
  return <nav data-praxis-nav="" aria-label="Navegação da Praxis">
    {line(8)}<a href="/"><span aria-hidden="true">⌂</span>Visão geral</a>
    {line(8)}<details className="praxis-career-menu" data-career-menu="" ref={menu}
      onBlur={event => {
        if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}>
      {line(10)}<summary><span aria-hidden="true">✦</span>Vagas</summary>
      {line(10)}<div className="praxis-career-links">
        {line(12)}<a href="/?view=opportunities">Oportunidades</a>
        {line(12)}<a href="/?view=applications">Candidaturas</a>
        {line(12)}<a href="/?view=radar" data-praxis-radar="" hidden>Radar Pessoal</a>
        {line(12)}<a href="/?view=history">Histórico de candidaturas</a>
        {line(12)}<a href="/?view=resume">Currículo</a>
        {line(12)}<a href="/?view=knowledge">Banco de respostas</a>
        {line(12)}<a href="/?view=documents">Documentos</a>
        {line(12)}<a href="/?view=handoff">Abrir com o Gemini</a>
        {line(10)}
      </div>
      {line(8)}
    </details>
    {line(8)}<a href="/subscriptions" data-praxis-watchdog="" hidden><span aria-hidden="true">◷</span>Assinaturas</a>
    {line(8)}<a href="/webmail"><span aria-hidden="true">✉</span>Correio</a>
    {line(8)}<a href="/?view=integrations"><span aria-hidden="true">⇄</span>Integrações</a>
    {line(6)}
  </nav>;
});

function Shell({ host }: { host: HTMLElement }) {
  return <>
    {line(4)}<header className="praxis-hero">
      {line(6)}<div className="praxis-brand">
        {line(8)}<img src="/assets/mark.svg" width="56" height="56" alt="" />
        {line(8)}<div>
          {line(10)}<p className="overline" lang="en">Personal Career Observatory</p>
          {line(10)}<h1>Praxis</h1>
          {line(10)}<p data-praxis-mode="" />
          {line(8)}
        </div>
        {line(6)}
      </div>
      {line(6)}<a className="praxis-account-pill" href="/?view=accounts" data-praxis-account="" hidden>
        {line(8)}<span className="praxis-account-pill__initial" data-praxis-account-initial="" aria-hidden="true" />
        {line(8)}<span data-praxis-account-label="">Conta</span>
        {line(6)}
      </a>
      {line(4)}
    </header>
    {line(4)}<div className="praxis-body">
      {line(6)}<Navigation />
      {line(6)}<p data-praxis-message="" role="status">Consultando a Praxis…</p>
      {line(6)}<div data-praxis-actions="" hidden><a href="/cdn-cgi/access/logout">Renovar sessão</a> · <a href="">Tentar novamente</a></div>
      {line(6)}<section data-praxis-results="" aria-label="Conteúdo da Praxis"><LegacyMount host={host} /></section>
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

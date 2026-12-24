import { useCallback, useEffect, useLayoutEffect, useState, type FormEvent } from 'react';
import { appPage, batchLimit, parseAppLink, updatesPath, validProject, type Release, type WatchedSource } from '../src/domain/updates';
import { messages, requestPraxis } from './http';
import { settle } from './motion';

type App = { id: string; source: WatchedSource; project: string; name: string; installed: string | null };
type Result = Release | { error: string };

export const appLimit = 40;
const sources = { github: 'GitHub', gitlab: 'GitLab', codeberg: 'Codeberg', play: 'Play Store' };
const problems: Record<string, string> = {
  no_release: 'Este projeto não tem uma versão estável publicada.',
  source_limited: 'A fonte limitou as consultas. Tente novamente mais tarde.',
  source_unavailable: 'Não foi possível consultar a fonte agora.',
};

// The list lives in this browser only, one per account.
function read(key: string): App[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(list)) return [];
    return (list as App[]).filter(app => app && validProject(app.source, app.project) && typeof app.name === 'string')
      .slice(0, appLimit);
  } catch { return []; }
}

export function Updates({ section, account }: { section: HTMLElement; account: string }) {
  const key = 'praxis-updates:' + account;
  const [apps, setApps] = useState<App[]>(() => read(key));
  const [results, setResults] = useState<Record<string, Result>>({});
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');
  useLayoutEffect(() => { settle(section); }, [section]);

  const store = (next: App[]) => {
    setApps(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { setNotice('Este navegador não permitiu salvar a lista.'); }
  };

  const check = useCallback(async (list: App[]) => {
    const ids = list.filter(app => app.source !== 'play').map(app => app.id);
    if (!ids.length) return;
    setChecking(true);
    setNotice('');
    try {
      for (let start = 0; start < ids.length; start += batchLimit) {
        const query = new URLSearchParams(ids.slice(start, start + batchLimit).map(id => ['app', id]));
        const answer = await requestPraxis<{ results: Record<string, Result> }>(updatesPath + '?' + query);
        setResults(previous => ({ ...previous, ...answer.results }));
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      setNotice(code && Object.hasOwn(messages, code) ? messages[code as keyof typeof messages]
        : 'Não foi possível verificar as versões.');
    } finally { setChecking(false); }
  }, []);
  useEffect(() => { void check(read(key)); }, [check, key]);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const parsed = parseAppLink(String(data.get('link')));
    if (!parsed) return setNotice('Use um link do GitHub, GitLab, Codeberg ou da Play Store.');
    const id = parsed.source + ':' + parsed.project;
    if (apps.some(app => app.id === id)) return setNotice('Este aplicativo já está na lista.');
    if (apps.length >= appLimit) return setNotice('A lista aceita até ' + appLimit + ' aplicativos.');
    const name = String(data.get('name')).trim() || parsed.project.split(/[/.]/).pop()!;
    const app = { id, ...parsed, name, installed: null };
    setNotice('');
    store([...apps, app]);
    form.reset();
    void check([app]);
  }

  const pending = apps.filter(app => {
    const result = results[app.id];
    return result && 'version' in result && app.installed !== null && app.installed !== result.version;
  }).length;

  return <>
    <h2 className="praxis-heading">Atualizações</h2>
    <p>Acompanhe as versões dos seus aplicativos na fonte. A Praxis não lê o celular nem instala nada: você baixa, instala e marca aqui.</p>
    <p className="control-hint">A lista fica salva somente neste navegador. A ideia vem do <a
      href="https://github.com/ImranR98/Obtainium" target="_blank" rel="noreferrer">Obtainium</a>, de ImranR98.</p>
    <form onSubmit={add}>
      <p><label>Link do aplicativo <input name="link" type="url" required maxLength={400} /></label></p>
      <p><label>Nome (opcional) <input name="name" maxLength={60} /></label></p>
      <div className="praxis-actions">
        <button className="praxis-button" type="submit">Adicionar</button>
        <button className="praxis-button" type="button" disabled={checking || !apps.length}
          onClick={() => void check(apps)}>Verificar agora</button>
      </div>
    </form>
    <p role="status">{notice || (checking ? 'Verificando…' : !apps.length ? 'Nenhum aplicativo na lista.'
      : pending === 1 ? '1 atualização pendente.' : pending ? pending + ' atualizações pendentes.' : '')}</p>
    <ul>
      {apps.map(app => {
        const result = results[app.id];
        const release = result && 'version' in result ? result : null;
        return <li key={app.id}>
          <h3 className="praxis-subheading">{app.name}</h3>
          <p>{sources[app.source]} · {app.project}</p>
          {app.source === 'play' ? <p>A Play Store cuida das atualizações deste aplicativo.</p>
            : release ? <p>{'Última versão: ' + release.version + '. ' + (app.installed === null ? 'Informe se você está em dia.'
              : app.installed === release.version ? 'Em dia.' : 'Atualização disponível (a sua é ' + app.installed + ').')}</p>
            : <p>{result && 'error' in result ? problems[result.error] ?? 'Não foi possível verificar.' : 'Ainda não verificado.'}</p>}
          {release && app.installed !== release.version && release.files.length > 0 && <ul>
            {release.files.map(file => <li key={file.url}><a href={file.url} rel="noreferrer">Baixar {file.name}</a></li>)}
          </ul>}
          <div className="praxis-actions">
            <a className="praxis-button" href={appPage(app.source, app.project)} target="_blank" rel="noreferrer">
              {app.source === 'play' ? 'Abrir na Play Store' : 'Ver a versão'}</a>
            {release && app.installed !== release.version && <button className="praxis-button" type="button"
              onClick={() => store(apps.map(item => item.id === app.id ? { ...item, installed: release.version } : item))}>
              {app.installed === null ? 'Estou em dia' : 'Já atualizei'}</button>}
            <button className="praxis-button" type="button" aria-label={'Remover ' + app.name}
              onClick={() => store(apps.filter(item => item.id !== app.id))}>Remover</button>
          </div>
        </li>;
      })}
    </ul>
  </>;
}

import { useEffect, useLayoutEffect, useState } from 'react';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { requestPraxis } from '../web/praxis/http.js';
import { displayDate, opportunityApi } from './opportunity-data';
import type { FeedStatus } from './opportunity-data';

interface Props {
  section: HTMLElement;
  owner: boolean;
  fail: (error: unknown) => void;
}

const runLabels: Record<string, string> = { running: 'Em andamento', complete: 'Concluída', partial: 'Parcial', failed: 'Falhou' };

export function Integrations({ section, owner, fail }: Props) {
  const [status, setStatus] = useState<FeedStatus>();
  useEffect(() => {
    let active = true;
    void requestPraxis(opportunityApi + 'status').then(value => {
      if (active) setStatus(value);
    }).catch(error => { if (active) fail(error); });
    return () => { active = false; };
  }, [fail]);
  useLayoutEffect(() => { if (status) settle(section); }, [status, section]);

  const last = status?.items[0];
  const complete = status?.items.find(run => run.status === 'complete');
  return <>
    <h2 className="praxis-heading">Integrações</h2>
    <p>Área prevista para conectar assistentes e levar seus registros ao Obsidian.</p>
    <p className="control-hint">Abra uma candidatura e escolha “Baixar Markdown para o Obsidian”. Use o plugin Praxis em um chat com a conexão autorizada para consultar ou gravar no mesmo banco.</p>
    <div className="praxis-actions">
      <a href="?view=knowledge" className="praxis-button">Banco de respostas</a>
      <a href="?view=history" className="praxis-button">Histórico de candidaturas</a>
    </div>
    <h2 className="praxis-heading">Praxis — GPT Curator</h2>
    {status && <>
      <p>{status.configured ? 'Integração configurada. A atividade é registrada abaixo.' : 'Integração aguardando configuração. Nenhuma sincronização é presumida.'}</p>
      {last ? <>
        <p>{'Última tentativa: ' + displayDate(last.completed_at || last.started_at) + ' · Última sincronização bem-sucedida: ' + (complete ? displayDate(complete.completed_at) : 'nenhuma')}</p>
        <ol className="praxis-timeline">{status.items.map((run, index) => <li key={index}>
          {[displayDate(run.completed_at || run.started_at), runLabels[run.status] ?? run.status, run.received + ' recebidas',
            run.created + ' novas', run.duplicates + ' duplicadas', run.rejected + ' rejeitadas', run.errors + ' erros'].join(' · ')}
        </li>)}</ol>
      </> : <p>Nenhuma sincronização registrada.</p>}
      {owner && <div className="praxis-actions"><a className="praxis-button" href="/api/praxis/v1/diagnostics">Diagnóstico da Praxis</a></div>}
    </>}
  </>;
}

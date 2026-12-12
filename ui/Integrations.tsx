import { useLayoutEffect, useState } from 'react';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { dateLabel } from '../web/share/src/scripts/praxis-refresh.js';
import { requestPraxis } from '../web/praxis/http.js';
import type { FeedStatus } from './opportunity-data';

interface Props {
  section: HTMLElement;
  owner: boolean;
  fail: (error: unknown) => void;
}

const runLabels: Record<string, string> = {
  running: 'Em andamento', complete: 'Concluída', partial: 'Parcial', failed: 'Falhou',
};
const date = (value?: string | null) => dateLabel(value) || 'Não informada';

export function Integrations({ section, owner, fail }: Props) {
  const [status, setStatus] = useState<FeedStatus>();
  useLayoutEffect(() => {
    let active = true;
    void requestPraxis('/api/praxis-opportunities/v1/status').then((data: FeedStatus) => {
      if (!data || !Array.isArray(data.items) || data.items.some(run => !run)) throw new TypeError('Invalid feed status');
      if (active) setStatus(data);
    }).catch(error => { if (active) fail(error); });
    return () => { active = false; };
  }, [fail]);
  useLayoutEffect(() => { if (status) settle(section); }, [section, status]);

  const last = status?.items[0];
  const lastSuccess = status?.items.find(run => run.status === 'complete');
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
        <p>{'Última tentativa: ' + date(last.completed_at || last.started_at) + ' · Última sincronização bem-sucedida: ' + (lastSuccess ? date(lastSuccess.completed_at) : 'nenhuma')}</p>
        <ol className="praxis-timeline">{status.items.map((run, index) => <li key={index}>{
          date(run.completed_at || run.started_at) + ' · ' + (runLabels[run.status] || run.status) + ' · ' +
          run.received + ' recebidas · ' + run.created + ' novas · ' + run.duplicates + ' duplicadas · ' +
          run.rejected + ' rejeitadas · ' + run.errors + ' erros'
        }</li>)}</ol>
      </> : <p>Nenhuma sincronização registrada.</p>}
      {owner && <div className="praxis-actions">
        <a href="/api/praxis/v1/diagnostics" className="praxis-button">Diagnóstico da Praxis</a>
      </div>}
    </>}
  </>;
}

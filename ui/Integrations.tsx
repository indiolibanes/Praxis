import { useLayoutEffect } from 'react';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { mountOnce } from './lifetime';

interface Props {
  section: HTMLElement;
  owner: boolean;
  fail: (error: unknown) => void;
}

export function Integrations({ section, owner, fail }: Props) {
  useLayoutEffect(() => mountOnce(section, async () => {
    try {
      // The unchanged helper appends siblings after the fixed React shortcuts.
      const path = './integration.js';
      const island: { integration(parent: HTMLElement): Promise<void> } = await import(path);
      await island.integration(section);
      if (owner) {
        const actions = document.createElement('div');
        actions.className = 'praxis-actions';
        const link = document.createElement('a');
        link.href = '/api/praxis/v1/diagnostics';
        link.className = 'praxis-button';
        link.textContent = 'Diagnóstico da Praxis';
        actions.append(link);
        section.append(actions);
      }
      settle(section);
    } catch (error) { fail(error); }
  }), [section, owner, fail]);

  return <>
    <h2 className="praxis-heading">Integrações</h2>
    <p>Área prevista para conectar assistentes e levar seus registros ao Obsidian.</p>
    <p className="control-hint">Abra uma candidatura e escolha “Baixar Markdown para o Obsidian”. Use o plugin Praxis em um chat com a conexão autorizada para consultar ou gravar no mesmo banco.</p>
    <div className="praxis-actions">
      <a href="?view=knowledge" className="praxis-button">Banco de respostas</a>
      <a href="?view=history" className="praxis-button">Histórico de candidaturas</a>
    </div>
  </>;
}

import { useLayoutEffect } from 'react';
import { settle } from '../web/share/src/scripts/praxis-motion.js';

function Roadmap() {
  const entries = [
    ['Abrir com o Gemini', 'Disponível: pacote único com arquivos e pedido, sem segredos.'],
    ['Correio', 'Leitura do histórico completo, respostas ligadas às candidaturas e rascunhos.'],
    ['Perfil e currículos', 'Um perfil-mestre que gera currículos e cartas por trilha, em português, inglês e italiano.'],
    ['Radar de vagas', 'Vagas criativas de software, design, animação, QA, escrita e roteiro, com nota de aderência.'],
    ['Burocracia', 'Documentos, prazos, conversões de arquivo e cadastros preenchidos.'],
    ['Recreio', 'Conquistas, pequenas animações e microjogos para desestressar, com modo sério para desligar.'],
  ] as const;
  return <>
    <h3 className="praxis-subheading">O que vem por aí</h3>
    <ul className="praxis-roadmap">
      {entries.map(([title, text]) => <li key={title}><strong>{title}</strong>{text}</li>)}
    </ul>
  </>;
}

export function Documents({ section }: { section: HTMLElement }) {
  useLayoutEffect(() => { settle(section); }, [section]);
  return <>
    <h2 className="praxis-heading">Documentos</h2>
    <p>Espaço previsto para currículos por trilha, cartas, certidões e prazos de renovação, com lembretes antes de vencer.</p>
    <p className="control-hint">O envio e a consulta de arquivos ainda estão em preparação.</p>
    <div className="praxis-actions"><a href="?view=applications" className="praxis-button">Abrir candidaturas</a></div>
    <Roadmap />
  </>;
}

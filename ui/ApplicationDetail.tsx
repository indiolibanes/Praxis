import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { money } from '../web/share/src/scripts/praxis-format.js';
import { settle } from '../web/share/src/scripts/praxis-motion.js';
import { applicationStatus, date, labels } from './Overview';
import { ApplicationFeedback } from './ApplicationFeedback';
import { safeOriginal } from './application-data';
import type { ApplicationRecord, QuestionOption } from './application-data';

interface Version {
  id: string;
  version_number: number;
  content: string;
  verification_status: string;
}
export interface DetailQuestion extends QuestionOption {
  question_verification: string;
  versions: Version[];
}

interface DetailAnswer {
  item: ApplicationRecord;
  questions: DetailQuestion[];
  events: { event_at: string; new_status: string; event_type?: string; source?: string; description?: string }[];
  merged_records?: ApplicationRecord[];
  truncated: boolean;
}

interface Props {
  data: unknown;
  section: HTMLElement;
  fail: (error: unknown) => void;
  renderEditor: (item: ApplicationRecord, questions: DetailQuestion[]) => ReactNode;
}

const verification: Record<string, string> = {
  draft: 'Rascunho', reviewed: 'Última versão revisada', submitted_confirmed: 'Texto enviado confirmado',
  submitted_exact_text_unverified: 'Envio registrado, texto sem confirmação',
  recovered_summary: 'Síntese recuperada', unknown: 'Informação não confirmada',
};
const editorSlot = Symbol();
const feedbackSlot = Symbol();
const postSubmission = new Set(['submitted', 'screening', 'interview', 'technical_assessment',
  'offer', 'rejected', 'withdrawn', 'hired', 'closed_without_response']);
const referenceNumber = (value: number) => String(value).padStart(3, '0');
const text = (value: unknown) => value == null ? '' : String(value);

function CopyVersion({ content }: { content: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setMessage('Texto copiado.');
    } catch {
      setMessage('Não foi possível copiar. Selecione o texto para copiá-lo.');
    }
  }
  return <div className="praxis-actions">
    <button type="button" className="praxis-button" onClick={() => void copy()}>Copiar resposta</button>
    <span className="praxis-feedback" role="status">{message}</span>
  </div>;
}

export function OriginalLink({ url, button = false }: {
  url: string | null | undefined;
  button?: boolean;
}) {
  return url ? <a href={url} rel="noreferrer" className={button ? 'praxis-button' : undefined}>Vaga original</a> : null;
}

export function ApplicationDetail({ data, section, fail, renderEditor }: Props) {
  const [content, setContent] = useState<{ nodes: (ReactNode | typeof editorSlot | typeof feedbackSlot)[]; complete: boolean }>();
  const [editable, setEditable] = useState<{ item: ApplicationRecord; questions: DetailQuestion[] }>();
  useLayoutEffect(() => {
    const nodes: (ReactNode | typeof editorSlot | typeof feedbackSlot)[] = [];
    let complete = false;
    try {
      const { item, questions, events, truncated, merged_records = [] } = data as DetailAnswer;
      nodes.push(<a key="back" className="praxis-back" href="?view=applications">← Candidaturas</a>);
      nodes.push(<h2 key="heading" className="praxis-heading">{text(item.role)}</h2>);
      document.title = item.role + ' · Praxis';
      const facts = [
        ['Referência', '#' + referenceNumber(item.reference_number)],
        ['Empresa', item.company_name],
        ['Plataforma', item.platform_name],
        ['Situação', labels[applicationStatus(item)]],
        ['Enviada em', date(item.submitted_at ?? '')],
      ];
      if (item.requested_salary != null) facts.push(['Pretensão informada', money(item.requested_salary, item.currency)]);
      nodes.push(<dl key="facts" className="praxis-facts">{facts.map(([key, value]) => <div key={key}>
        <dt>{key}</dt><dd>{text(value || 'Não informada')}</dd>
      </div>)}</dl>);
      const href = safeOriginal(item.job_url);
      const markdown = '/api/praxis/v1/applications/' + encodeURIComponent(item.id) + '/markdown';
      nodes.push(<div key="actions" className="praxis-actions">
        <OriginalLink url={href} button />
        <a className="praxis-button" href={markdown} download="">Baixar Markdown para o Obsidian</a>
        <a className="praxis-button" href="#praxis-application-history">Consultar histórico</a>
      </div>);
      const sections = [
        ['Descrição', item.job_description], ['Observações', item.notes],
        ['Apresentação profissional', item.professional_intro], ['Carta de apresentação', item.cover_letter],
        ['Competências', JSON.parse(item.selected_skills_json || '[]').join(' · ')],
        ['Evidências de envio', JSON.parse(item.submission_evidence_json || '[]').join(' · ')],
      ];
      for (const [heading, value] of sections) {
        if (!value) continue;
        nodes.push(<h3 key={'title:' + heading} className="praxis-subheading">{heading}</h3>,
          <p key={'section:' + heading} className="praxis-answer">{text(value)}</p>);
      }
      nodes.push(<h3 key="answers" className="praxis-subheading">Perguntas e respostas</h3>, editorSlot);
      void lifecycle(undefined, undefined).then(({ enabled }) => {
        if (enabled) setEditable({ item, questions });
      }).catch(() => {});

      // Keep the content the dispatcher had reached when a malformed field makes the read fail.
      if (!questions.length) nodes.push(<p key="no-questions">Nenhuma pergunta registrada.</p>);
      for (const [index, question] of questions.entries()) {
        const children: ReactNode[] = [];
        nodes.push(<article key={'question:' + index} className="praxis-entry">{children}</article>);
        children.push(<h4 key="question">{text(question.question_text)}</h4>,
          <p key="verification" className="control-hint">{text(verification[question.question_verification] || 'Redação original sem confirmação')}</p>);
        for (const [v, version] of question.versions.entries()) {
          let open = false;
          const pieces: ReactNode[] = [];
          try {
            open = version.id === question.submitted_version_id || version.id === question.current_version_id;
            const heading = 'Versão ' + version.version_number + ' · ' + (verification[version.verification_status] || 'Informação não confirmada');
            pieces.push(<summary key="version">{heading}</summary>);
            const answer = text(version.content);
            pieces.push(<p key="answer" className="praxis-answer">{answer}</p>, <CopyVersion key="copy" content={answer} />);
          } finally {
            children.push(<details key={v} open={open}>{pieces}</details>);
          }
        }
        if (!question.versions.length) children.push(<p key="no-versions">Nenhuma resposta registrada.</p>);
      }
      nodes.push(<h3 key="history" className="praxis-subheading" id="praxis-application-history">Histórico</h3>, feedbackSlot);
      for (const [index, source] of merged_records.entries()) {
        const pieces: ReactNode[] = [];
        try {
          pieces.push(<summary key="record">{'Registro incorporado #' + referenceNumber(source.reference_number)}</summary>);
          pieces.push(<p key="description">{[source.company_name, source.role, date(source.submitted_at ?? ''), source.notes].filter(Boolean).join(' · ')}</p>);
          pieces.push(<OriginalLink key="original" url={safeOriginal(source.job_url)} />);
        } finally {
          nodes.push(<details key={'source:' + index}>{pieces}</details>);
        }
      }
      if (events.length) {
        const eventNodes: ReactNode[] = [];
        nodes.push(<ol key="timeline" className="praxis-timeline">{eventNodes}</ol>);
        for (const [index, event] of events.entries()) {
          const feedback = event.event_type === 'recruiter_feedback';
          const channel = event.source === 'email' ? 'E-mail' : 'Outro canal';
          eventNodes.push(<li key={index}>
            {date(event.event_at) + ' · ' + (labels[event.new_status] || 'Atualização') + (feedback ? ' · ' + channel : '')}
            {feedback && <p className="praxis-answer">{event.description}</p>}
          </li>);
        }
      } else nodes.push(<p key="no-events">Nenhum evento registrado.</p>);
      if (truncated) nodes.push(<p key="truncated" className="control-hint">Há versões ou eventos mais antigos disponíveis pela API.</p>);
      complete = true;
    } catch (reason) {
      fail(reason);
    }
    setContent({ nodes, complete });
  }, [data, fail]);

  useLayoutEffect(() => { if (content?.complete) settle(section); }, [content, section]);

  return <>{content?.nodes.map(node => {
    if (node === editorSlot) return <div key="editor">{editable && renderEditor(editable.item, editable.questions)}</div>;
    if (node === feedbackSlot) {
      const item = editable?.item;
      return item && item.status !== 'archived' && (item.submitted_at || postSubmission.has(item.status))
        ? <ApplicationFeedback key={item.id} item={item} />
        : null;
    }
    return node;
  })}</>;
}

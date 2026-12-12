import { useLayoutEffect, useRef, useState } from 'react';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { answerIdentity, applicationLocation, communicationFailure, prepareQuestions, safeOriginal, saveLifecycle, writeKey } from './application-data';
import type { ApplicationRecord, QuestionOption, WriteArguments } from './application-data';
import { OriginalLink } from './ApplicationDetail';
import type { DetailQuestion } from './ApplicationDetail';
import { FormFeedback, FormInput, FormText } from './ApplicationFormFields';
import { switchSubmission } from './Applications';
import { date } from './Overview';
import { draftSkills, SubmissionForm } from './SubmissionForm';

interface Match {
  id: string;
  revision: number;
  reference: number;
  description: string;
  url?: string;
  exact: boolean;
}

interface SubmissionState {
  id: number;
  draft: boolean;
  questions: QuestionOption[];
  skills: string[];
}

const operationFailed = 'A operação não foi concluída. Recarregue se o registro tiver mudado.';

function SaveControl({ label, tool, payload, message }: {
  label: string;
  tool: string;
  payload: () => WriteArguments | undefined;
  message: (value: string) => void;
}) {
  const [keyFor] = useState(writeKey);
  async function save(control: HTMLButtonElement) {
    const values = payload();
    if (!values) return;
    const key = keyFor(values);
    control.disabled = true;
    try {
      const data = await saveLifecycle(tool, key, values);
      if (data.error) message(operationFailed);
      else window.location.assign(applicationLocation(data.id));
    } catch {
      message(communicationFailure);
    } finally {
      control.disabled = false;
    }
  }
  return <button type="button" className="praxis-button" onClick={event => void save(event.currentTarget)}>{label}</button>;
}

function EditAnswers({ item, questions, message }: {
  item: ApplicationRecord;
  questions: DetailQuestion[];
  message: (value: string) => void;
}) {
  const select = useRef<HTMLSelectElement>(null);
  const question = useRef<HTMLInputElement>(null);
  const answer = useRef<HTMLTextAreaElement>(null);
  const unverified = useRef<HTMLInputElement>(null);
  const [existing, setExisting] = useState(false);
  useLayoutEffect(() => { select.current!.focus(); }, []);

  function selectQuestion(id: string) {
    try {
      const current = questions.find(value => value.id === id);
      setExisting(Boolean(current));
      answer.current!.value = current?.versions.find(version => version.id === current.current_version_id)?.content || '';
    } catch {
      message(communicationFailure);
    }
  }

  function payload() {
    const content = answer.current!.value;
    const newQuestion = question.current!.value;
    const id = select.current!.value;
    if (!content.trim() || (!id && !newQuestion.trim())) {
      message('Preencha a pergunta e a resposta.');
      return;
    }
    return { id: item.id, revision: item.revision, answers: [{
      ...answerIdentity(questions.find(value => value.id === id), newQuestion),
      content, state: unverified.current!.checked ? 'unverified' : 'draft',
    }] };
  }

  return <>
    <select aria-label="Pergunta" ref={select} onChange={event => selectQuestion(event.currentTarget.value)}>
      <option value="">Nova pergunta</option>
      {questions.map((entry, index) => <option key={index} value={entry.id}>{entry.question_text}</option>)}
    </select>
    <label hidden={existing}>Nova pergunta<input type="text" ref={question} maxLength={1000} /></label>
    <FormText label="Nova versão da resposta" maxLength={20000} ref={answer} />
    <FormInput label=" Texto enviado sem confirmação da versão exata" type="checkbox" ref={unverified} />
    <SaveControl label="Salvar versão" tool="save_application_answers" payload={payload} message={message} />
  </>;
}

function Duplicate({ match, item, message }: {
  match: Match;
  item: ApplicationRecord;
  message: (value: string) => void;
}) {
  function payload() {
    if (window.confirm('Incorporar a candidatura #' + match.reference + ' nesta candidatura?')) {
      return { source_id: match.id, target_id: item.id, source_revision: match.revision,
        target_revision: item.revision, confirmed: true };
    }
  }
  return <>
    <p>{match.description}</p>
    <OriginalLink url={match.url} />
    {match.exact ? <SaveControl label={'Incorporar #' + match.reference} tool="merge_duplicates"
      payload={payload} message={message} />
      : <p>Empresa e cargo semelhantes. Falta confirmar a identidade da vaga.</p>}
  </>;
}

export function ApplicationEditor({ item, questions }: { item: ApplicationRecord; questions: DetailQuestion[] }) {
  const [submission, setSubmission] = useState<SubmissionState>();
  const [answerEditor, setAnswerEditor] = useState<{ id: number; questions: DetailQuestion[] }>();
  const [matches, setMatches] = useState<Match[]>([]);
  const [message, setMessage] = useState('');
  const nextControl = useRef(0);

  function open(draft: boolean) {
    if (submission && !window.confirm(switchSubmission)) return;
    try {
      setSubmission({ id: ++nextControl.current, draft, questions: prepareQuestions(questions),
        skills: draft ? draftSkills(item) : [] });
    } catch {
      setSubmission(undefined);
      setMessage(communicationFailure);
    }
  }

  function edit() {
    setMatches([]);
    setMessage('');
    try {
      setAnswerEditor({ id: ++nextControl.current, questions: questions.map(question => ({
        ...question, id: String(question.id), question_text: String(question.question_text ?? ''),
      })) });
    } catch {
      setAnswerEditor(undefined);
      setMessage(communicationFailure);
    }
  }

  async function findDuplicates() {
    setAnswerEditor(undefined);
    setMatches([]);
    setMessage('Buscando possíveis duplicatas…');
    try {
      const { items = [] } = await lifecycle('find_duplicates', { id: item.id });
      setMessage(items.length
        ? 'Esta candidatura será mantida. Confira a vaga e a data antes de incorporar outro registro.'
        : 'Nenhuma possível duplicata encontrada.');
      for (const match of items) {
        const entry: Match = {
          id: match.id, revision: match.revision, reference: match.reference_number,
          description: '#' + match.reference_number + ' · ' + match.company_name + ' · ' + match.role + ' · ' + date(match.submitted_at ?? ''),
          exact: match.evidence === 'job_identity',
        };
        const url = safeOriginal(match.job_url);
        if (url) entry.url = url;
        setMatches(current => [...current, entry]);
      }
    } catch {
      setMessage('Não foi possível consultar duplicatas.');
    }
  }

  return <>
    <button type="button" className="praxis-button" onClick={() => open(false)}>
      {item.submitted_at || item.status === 'submitted' ? 'Completar registro de envio' : 'Candidatura enviada'}
    </button>
    <div>{submission && <SubmissionForm key={submission.id} draft={submission.draft} record={item}
      questions={submission.questions} savedSkills={submission.skills} cancel={() => setSubmission(undefined)} />}</div>
    {item.status === 'preparing' && <button type="button" className="praxis-button" onClick={() => open(true)}>Editar rascunho</button>}
    <button type="button" className="praxis-button" onClick={edit}>Editar respostas</button>
    <button type="button" className="praxis-button" onClick={() => void findDuplicates()}>Mesclar duplicatas</button>
    <div className="praxis-form">
      {answerEditor && <EditAnswers key={answerEditor.id} item={item} questions={answerEditor.questions} message={setMessage} />}
      {matches.map((match, index) => <Duplicate key={index} match={match} item={item} message={setMessage} />)}
    </div>
    <FormFeedback>{message}</FormFeedback>
  </>;
}

import { createRef, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import { FormFeedback, FormInput, FormText } from './ApplicationFormFields';
import { DraftSuggestion } from './DraftSuggestion';
import { answerIdentity, applicationLocation, communicationFailure, prepareQuestions, saveLifecycle, writeKey } from './application-data';
import type { ApplicationRecord, QuestionOption, Revision, WriteArguments } from './application-data';

interface Props {
  draft: boolean;
  record?: ApplicationRecord;
  opportunity?: { id: string; revision: number; role: string };
  questions?: QuestionOption[];
  savedSkills?: string[];
  cancel: () => void;
}

interface AnswerInputs {
  selection: RefObject<HTMLSelectElement | null>;
  question: RefObject<HTMLInputElement | null>;
  content: RefObject<HTMLTextAreaElement | null>;
  exact: RefObject<HTMLInputElement | null>;
  previousSelection: string;
}

function AnswerRow({ row, index, questions, draft }: {
  row: AnswerInputs;
  index: number;
  questions: QuestionOption[];
  draft: boolean;
}) {
  const [selected, setSelected] = useState<QuestionOption>();
  useLayoutEffect(() => { row.selection.current!.value = row.previousSelection; }, [questions, row]);
  useLayoutEffect(() => { row.question.current!.focus(); }, [row]);

  function select(id: string) {
    const current = questions.find(question => question.id === id);
    setSelected(current);
    if (row.exact.current && current?.submitted_version_id) row.exact.current.checked = false;
  }

  return <div>
    <label hidden={!questions.length}>Pergunta existente<select ref={row.selection}
      onChange={event => select(event.currentTarget.value)}>
      <option value="">Nova pergunta</option>
      {questions.map((question, i) => <option key={question.id + ':' + i} value={question.id}>{question.question_text}</option>)}
    </select></label>
    <label hidden={Boolean(selected)}>Pergunta {index}<input type="text" maxLength={1000} ref={row.question} /></label>
    <FormText label="Resposta" maxLength={20000} ref={row.content} />
    {!draft && <FormInput label=" O texto corresponde exatamente ao enviado" type="checkbox" ref={row.exact}
      disabled={Boolean(selected?.submitted_version_id)} />}
  </div>;
}

const noQuestions: QuestionOption[] = [];
const noSkills: string[] = [];

export function draftSkills(record: ApplicationRecord) {
  const stored: unknown = JSON.parse(record.selected_skills_json || '[]');
  return Array.isArray(stored) ? stored.map(value => value == null ? '' : String(value)) : [];
}

export function SubmissionForm({ draft, record, opportunity, questions: startingQuestions = noQuestions, savedSkills = noSkills, cancel }: Props) {
  const company = useRef<HTMLInputElement>(null);
  const role = useRef<HTMLInputElement>(null);
  const platform = useRef<HTMLInputElement>(null);
  const jobUrl = useRef<HTMLInputElement>(null);
  const date = useRef<HTMLInputElement>(null);
  const intro = useRef<HTMLTextAreaElement>(null);
  const letter = useRef<HTMLTextAreaElement>(null);
  const evidence = useRef<HTMLInputElement>(null);
  const salary = useRef<HTMLInputElement>(null);
  const currency = useRef<HTMLInputElement>(null);
  const period = useRef<HTMLInputElement>(null);
  const skills = useRef<HTMLTextAreaElement>(null);
  const confirmed = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const existing = useRef<Partial<Revision>>(record ? { id: record.id, revision: record.revision } : {});
  const [keyFor] = useState(writeKey);
  const [questions, setQuestions] = useState(startingQuestions);
  const [rows, setRows] = useState<AnswerInputs[]>([]);
  const [identityLocked, setIdentityLocked] = useState(false);
  const [message, setMessage] = useState('');

  useLayoutEffect(() => {
    if (date.current) date.current.value = record?.submitted_at ?? '';
    if (draft) {
      intro.current!.value = record?.professional_intro ?? '';
      letter.current!.value = record?.cover_letter ?? '';
      skills.current!.value = savedSkills.join('\n');
    }
    (company.current ?? date.current ?? add.current)?.focus();
  }, [draft, record, savedSkills]);

  function addAnswer() {
    setRows(current => [...current, {
      selection: createRef<HTMLSelectElement>(), question: createRef<HTMLInputElement>(),
      content: createRef<HTMLTextAreaElement>(), exact: createRef<HTMLInputElement>(),
      previousSelection: '',
    }]);
  }

  async function save(control: HTMLButtonElement) {
    if (!draft && !confirmed.current?.checked) { setMessage('Confirme que a candidatura já foi enviada.'); return; }
    const identity = record || opportunity ? undefined : {
      company: company.current!, role: role.current!, platform: platform.current!, job_url: jobUrl.current!,
    };
    if (identity && (!identity.company.value.trim() || !identity.role.value.trim() || !identity.job_url.checkValidity())) {
      setMessage('Informe empresa, cargo e, se disponível, um link válido da vaga.');
      return;
    }
    const used = rows.map(row => ({
      selected: row.selection.current!.value, question: row.question.current!.value, content: row.content.current!.value,
      exact: row.exact.current?.checked,
    })).filter(row => row.selected || row.question || row.content);
    if (used.some(row => (!row.selected && !row.question.trim()) || !row.content.trim())) {
      setMessage('Preencha a pergunta e a resposta em cada linha usada.');
      return;
    }
    const values: WriteArguments = { ...existing.current, answers: used.map(row => ({
      ...answerIdentity(questions.find(question => question.id === row.selected), row.question),
      content: row.content, state: draft ? 'draft' : row.exact ? 'submitted' : 'unverified',
    })) };
    if (opportunity) Object.assign(values, {
      opportunity_id: opportunity.id, opportunity_revision: opportunity.revision,
    });
    if (identity && !existing.current.id) {
      for (const [name, input] of Object.entries(identity)) if (input.value.trim()) values[name] = input.value.trim();
    }
    if (draft && !existing.current.id) values.status = 'preparing';
    if (!draft) Object.assign(values, { confirmed: true, submitted_at: date.current!.value || null });
    const introduction = intro.current!.value;
    if (introduction.trim()) values.professional_intro = introduction;
    else if (draft && record?.professional_intro) values.professional_intro = null;
    const letterText = letter.current!.value;
    if (letterText.trim()) values.cover_letter = letterText;
    else if (draft && record?.cover_letter) values.cover_letter = null;
    const receipt = evidence.current!.value;
    if (receipt.trim()) values.submission_evidence = [receipt];
    const amount = salary.current!;
    const money = currency.current!.value.trim();
    const interval = period.current!.value.trim();
    if (amount.value) {
      if (!amount.checkValidity() || !/^[A-Za-z]{3}$/.test(money) || !interval) {
        setMessage('Informe valor, moeda e periodicidade válidos.');
        return;
      }
      Object.assign(values, { requested_salary: amount.valueAsNumber, currency: money.toUpperCase(), salary_period: interval });
    }
    const skillText = skills.current!.value;
    if (skillText.trim()) values.selected_skills = skillText.split(/\r?\n/).map(skill => skill.trim()).filter(Boolean);
    else if (savedSkills.length) values.selected_skills = [];

    const key = keyFor(values);
    control.disabled = true;
    setMessage('Salvando…');
    try {
      const data = await saveLifecycle(draft ? 'upsert_application' : 'confirm_application', key, values);
      if (data.error === 'existing_application') {
        const current = await lifecycle('get_application', { id: data.id });
        if (!current.item) {
          setMessage('Abra a candidatura existente antes de continuar.');
          return;
        }
        existing.current = { id: current.item.id, revision: current.item.revision };
        if (identity) setIdentityLocked(true);
        const updated = prepareQuestions(current.questions);
        for (const row of rows) row.previousSelection = row.selection.current?.value ?? '';
        setQuestions(updated);
        if (date.current && !date.current.value) date.current.value = current.item.submitted_at ?? '';
        setMessage('Já existe uma candidatura para esta vaga. Revise as perguntas e salve no registro existente.');
      } else if (data.error === 'submission_date_conflict') {
        setMessage('A data informada difere da registrada. Confira a data antes de salvar.');
      } else if (data.error) {
        setMessage(draft
          ? 'Não foi possível salvar o rascunho. Recarregue a página se o registro tiver mudado.'
          : 'Não foi possível registrar o envio. Recarregue a página se o registro tiver mudado.');
      } else window.location.assign(applicationLocation(data.id));
    } catch {
      setMessage(communicationFailure);
    } finally {
      control.disabled = false;
    }
  }

  return <div className="praxis-form" data-praxis-submission="">
    {!record && !opportunity && <>
      <FormInput label="Empresa" type="text" maxLength={300} ref={company} disabled={identityLocked} />
      <FormInput label="Cargo" type="text" maxLength={300} ref={role} disabled={identityLocked} />
      <FormInput label="Plataforma (opcional)" type="text" maxLength={300} ref={platform} disabled={identityLocked} />
      <FormInput label="Link original da vaga (opcional)" type="url" maxLength={4096} ref={jobUrl} disabled={identityLocked} />
    </>}
    {!draft && <FormInput label="Data de envio (opcional)" type="date" ref={date} />}
    {draft && <DraftSuggestion role={() => opportunity?.role ?? record?.role ?? role.current?.value ?? ''} intro={intro} skills={skills} />}
    <FormText label="Apresentação profissional (opcional)" maxLength={20000} ref={intro} />
    <FormText label="Carta de apresentação (opcional)" maxLength={20000} ref={letter} />
    <FormInput label="Evidência do envio (opcional)" type="text" maxLength={1500} ref={evidence} />
    <FormInput label="Pretensão salarial (opcional)" type="number" min="0" max="1000000000" step="0.01" ref={salary} />
    <FormInput label="Moeda (ex.: BRL)" type="text" maxLength={3} ref={currency} />
    <FormInput label="Periodicidade (ex.: mensal)" type="text" maxLength={40} ref={period} />
    <FormText label="Competências (uma por linha)" maxLength={3200} ref={skills} />
    {rows.map((row, index) => <AnswerRow key={index} row={row} index={index + 1} questions={questions} draft={draft} />)}
    <button type="button" className="praxis-button" ref={add} disabled={rows.length >= 20} onClick={addAnswer}>Adicionar pergunta e resposta</button>
    {!draft && <FormInput label=" Confirmo que já enviei esta candidatura" type="checkbox" ref={confirmed} />}
    <button type="button" className="praxis-button" onClick={event => void save(event.currentTarget)}>{draft ? 'Salvar rascunho' : 'Registrar envio'}</button>
    <button type="button" className="praxis-button" onClick={cancel}>Cancelar</button>
    <FormFeedback>{message}</FormFeedback>
  </div>;
}

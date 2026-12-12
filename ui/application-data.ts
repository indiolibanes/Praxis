import { lifecycle } from '../web/share/src/scripts/praxis-editor.js';
import type { Application } from './Overview';

export interface Revision {
  id: string;
  revision: number;
}

export interface ApplicationRecord extends Application, Revision {
  job_url?: string | null;
  job_description?: string | null;
  notes?: string | null;
  professional_intro?: string | null;
  cover_letter?: string | null;
  selected_skills_json?: string | null;
  submission_evidence_json?: string | null;
  requested_salary?: number | null;
  currency?: string | null;
}

export interface QuestionOption {
  id: string;
  question_text: string;
  current_version_id?: string | null;
  submitted_version_id?: string | null;
}

export type WriteArguments = Record<string, unknown>;

export function writeKey() {
  let previous: string | undefined;
  let key = '';
  return (values: WriteArguments) => {
    const fingerprint = JSON.stringify(values);
    if (fingerprint !== previous) {
      key = crypto.randomUUID();
      previous = fingerprint;
    }
    return key;
  };
}

export const communicationFailure = 'Falha na comunicação. Tente novamente.';

export function applicationLocation(id: string) {
  return '?view=applications&app=' + encodeURIComponent(id);
}

export function prepareQuestions(value: QuestionOption[]): QuestionOption[] {
  return value.map(question => ({
    id: String(question.id),
    question_text: String(question.question_text),
    current_version_id: question.current_version_id ?? null,
    submitted_version_id: question.submitted_version_id ?? null,
  }));
}

export function answerIdentity(question: QuestionOption | undefined, text: string) {
  return question ? { question_id: question.id, expected_version_id: question.current_version_id ?? null } : { question: text };
}

export function saveLifecycle(tool: string, key: string, values: WriteArguments) {
  return lifecycle(tool, { key, ...values });
}

export function safeOriginal(value: string | null | undefined) {
  try {
    const url = new URL(value ?? '');
    if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.href;
  } catch { /* The API omits the original URL for some records. */ }
}

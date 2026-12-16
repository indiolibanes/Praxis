import type { ApplicationRecord, QuestionOption, WriteArguments } from './application-data';

const endpoint = '/api/praxis/v1/lifecycle';

export type WriteTool = 'save_application_answers' | 'merge_duplicates' | 'confirm_application' | 'upsert_application';
type Duplicate = Pick<ApplicationRecord, 'id' | 'revision' | 'reference_number' | 'company_name' | 'role' | 'submitted_at' | 'job_url'> & { evidence: string };
type WriteResult =
  | {id: string; error?: never}
  | {error: 'existing_application'; id: string}
  | {error: 'submission_date_conflict' | 'possible_duplicate' | 'not_found' | 'revision_conflict'
      | 'conflict_or_duplicate' | 'idempotency_conflict' | 'job_identity_mismatch' | 'opportunity_requires_review'
      | 'opportunity_link_conflict' | 'invalid_input' | 'write_denied' | 'service_unavailable'};

export function lifecycle(tool?: undefined, args?: undefined): Promise<{enabled: boolean}>;
export function lifecycle(tool: 'find_duplicates', args: {id: string}): Promise<{items?: Duplicate[]}>;
export function lifecycle(tool: 'get_application', args: {id: string}): Promise<{item: ApplicationRecord; questions: QuestionOption[]} | {item?: never}>;
export function lifecycle(tool: WriteTool, args: WriteArguments & {key: string}): Promise<WriteResult>;
export async function lifecycle(tool?: string, args?: WriteArguments): Promise<unknown> {
  const request: RequestInit & { headers: Record<string, string> } = { credentials:'same-origin', headers:{Accept:'application/json'} };
  if (tool) {
    request.method = 'POST';
    request.headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify({tool:'praxis_' + tool, arguments:args});
  }
  const response = await fetch(endpoint, request);
  const data = await response.json();
  if (!response.ok && !data.error) throw new Error('Request failed');
  return data;
}

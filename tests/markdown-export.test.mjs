import assert from 'node:assert/strict';
import { test } from 'node:test';
import YAML from 'yaml';
import { applicationMarkdown } from '../src/markdown-export.mjs';

test('Obsidian export preserves safe YAML, uncertain versions and submitted pointers', () => {
  const text = applicationMarkdown({
    item: { id: 'synthetic', reference_number: 7, company_name: 'Example: Co', role: 'Role\n---\nshare: true', status: 'submitted' },
    questions: [{
      question_text: 'Example question?', question_verification: 'recovered_summary', current_version_id: 'b', submitted_version_id: 'a',
      versions: [
        { id: 'b', version_number: 2, verification_status: 'draft', content: 'Later draft' },
        { id: 'a', version_number: 1, verification_status: 'submitted_confirmed', content: 'Exact submitted text' },
      ],
    }],
    events: [{ event_at: '2026-01-02', event_type: 'submitted', new_status: 'submitted' }],
  });
  const frontmatter = text.split('---\n')[1];
  const data = YAML.parse(frontmatter);
  assert.equal(data.role, 'Role\n---\nshare: true');
  assert.equal(data.share, undefined);
  assert.equal(data.requested_salary, null);
  assert.equal(data.company, 'Example: Co');
  assert.match(text, /Verificação da pergunta: "recovered_summary"/);
  assert.match(text, /Versão atual: true\n- Versão submetida: false/);
  assert.match(text, /Versão atual: false\n- Versão submetida: true/);
  assert.match(text, /> Exact submitted text/);
  assert.match(text, /event_type|Tipo: "submitted"/);
});

test('application export route returns a private markdown attachment and refuses partial history', async () => {
  const { onRequest } = await import('../web/share/functions/api/praxis/v1/[[path]].js');
  const item = { id: 'synthetic', reference_number: 7, company_name: 'Example Co', role: 'Example role', status: 'submitted' };
  const makeDb = count => ({
    prepare: () => ({ bind: () => ({ first: async () => ({ id:item.id }) }) }),
    batch: async () => [{ results: [item] }, { results: Array.from({ length: count }, () => ({
      id: 'q', question_text: 'Question?', question_verification: 'unknown',
    })) }, { results: [] }, { results: [] }],
  });
  const request = new Request('https://example.test/api/praxis/v1/applications/synthetic/markdown');
  const context = { request, env: { PRAXIS_DB: makeDb(0) }, params: { path: ['applications', 'synthetic', 'markdown'] }, data: { share: { account: 'acct_owner', role: 'owner' } } };
  const ok = await onRequest(context);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('Content-Type'), /^text\/markdown/);
  assert.match(ok.headers.get('Cache-Control'), /no-store/);
  assert.match(ok.headers.get('Content-Disposition'), /praxis-007\.md/);
  assert.match(await ok.text(), /reference_number: 7/);
  const partial = await onRequest({ ...context, env: { PRAXIS_DB: makeDb(1001) } });
  assert.equal(partial.status, 409);
  assert.equal((await partial.json()).error, 'export_incomplete');
});

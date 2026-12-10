import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { mailRequest, mailboxLimit, readMailConfig } from './config.mjs';
import { readImap, readJmap } from './adapters.mjs';

function reply(response, status, value) {
  response.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store, private'});
  response.end(JSON.stringify(value));
}

async function requestBody(request) {
  const chunks = [];
  let count = 0;
  for await (const chunk of request) {
    count += chunk.length;
    if (count > 8192) throw new TypeError('Mail request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createMailServer(config, adapters = { imap:readImap, jmap:readJmap }) {
  const expected = Buffer.from('Bearer ' + config.token);
  const running = new Map();
  let total = 0;
  return createServer({requestTimeout:20_000, headersTimeout:5000}, async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/v1/mail') return reply(response,404,{error:'not_found'});
    const authorization = Buffer.from(request.headers.authorization || '');
    if (authorization.length !== expected.length || !timingSafeEqual(authorization,expected)) {
      return reply(response,401,{error:'authentication_required'});
    }
    if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
      return reply(response,415,{error:'invalid_input'});
    }
    let query;
    try { query = mailRequest(await requestBody(request)); }
    catch { return reply(response,400,{error:'invalid_input'}); }
    const allowed = config.accounts.get(query.account) || [];
    if (query.action === 'accounts') {
      return reply(response,200,{items:allowed.map(({id,address,protocol}) => ({id,address,protocol})), limit:mailboxLimit});
    }
    const box = allowed.find(item => item.id === query.connection);
    if (!box) return reply(response,404,{error:'not_found'});
    const count = running.get(query.account) || 0;
    if (count >= 3 || total >= 24) return reply(response,429,{error:'rate_limited'});
    running.set(query.account,count + 1);
    total++;
    try {
      const result = await adapters[box.protocol](box,query);
      if (query.action === 'message' && !result.item) return reply(response,404,{error:'not_found'});
      return reply(response,200,result);
    } catch {
      return reply(response,502,{error:'mail_provider_unavailable'});
    } finally {
      const remaining = running.get(query.account) - 1;
      if (remaining) running.set(query.account,remaining);
      else running.delete(query.account);
      total--;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = createMailServer(readMailConfig(process.env));
    server.listen(Number(process.env.PORT || 8080), '0.0.0.0');
  } catch {
    process.stderr.write('Praxis mail gateway configuration is invalid.\n');
    process.exitCode = 1;
  }
}

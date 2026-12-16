type MailboxConfig = {
  id: string; address: string; protocol: string; secretBinding: string;
  host?: unknown; login?: unknown; oauth?: unknown; sessionUrl?: string; apiOrigin?: string;
};
export type Connection = { id: string; address: string; secret: string } & (
  { protocol: 'imap'; host: string; user: string; oauth: boolean } |
  { protocol: 'jmap'; sessionUrl: string; apiOrigin: string }
);
type MailRequest = {
  account: string; action: string; connection?: string | null; folder?: unknown;
  id?: unknown; offset?: number; since?: unknown; before?: unknown; cursor?: unknown;
};

import { scanQuery } from '../../src/domain/watchdog/mail-contract';

const key = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const praxisAccount = /^acct_[\w-]{1,120}$/;
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const dnsName = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
const httpsProvider = (url: URL) => url.protocol === 'https:' && dnsName.test(url.hostname)
  && !url.port && !url.username && !url.password && !url.hash;

export const mailboxLimit = 5;
export const pageSize = 25;
export const bodyLimit = 64 * 1024;
export const mailRoutes = new Set(['accounts', 'folders', 'messages', 'message', 'watchdog-scan']);

export function readMailConfig(env: Record<string, string | undefined>) {
  const token = env.PRAXIS_MAIL_GATEWAY_TOKEN;
  if (typeof token !== 'string' || token.length < 32) throw new Error('Mail gateway token is missing');
  const entries = JSON.parse(env.PRAXIS_MAIL_ACCOUNTS || '{}');
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new TypeError('Invalid mail accounts');
  const accounts = new Map<string, Connection[]>();
  for (const [principal, boxes] of Object.entries(entries)) {
    if (!praxisAccount.test(principal) || !Array.isArray(boxes) || boxes.length > mailboxLimit) {
      throw new TypeError('Invalid Praxis account or mailbox limit exceeded');
    }
    const ids = new Set<string>();
    const addresses = new Set<string>();
    accounts.set(principal, boxes.map((box: MailboxConfig): Connection => {
      const { id, address, protocol, host, sessionUrl, secretBinding, login, oauth } = box;
      if (!key.test(id) || ids.has(id) || typeof address !== 'string' || address.length > 254
          || !email.test(address) || addresses.has(address.toLowerCase())
          || !/^[A-Z][A-Z0-9_]{2,63}$/.test(secretBinding || '') || !env[secretBinding]) {
        throw new TypeError('Invalid mailbox configuration');
      }
      ids.add(id);
      addresses.add(address.toLowerCase());
      const result = { id, address, protocol, secret:env[secretBinding]! };
      if (protocol === 'imap' && typeof host === 'string' && dnsName.test(host)) {
        const user = login ?? address;
        if (typeof user !== 'string' || !user || user.length > 254 || /[\r\n\0]/.test(user)) {
          throw new TypeError('Invalid IMAP login');
        }
        return { ...result as typeof result & { protocol: 'imap' }, host, user, oauth:oauth === true };
      }
      if (protocol === 'jmap') {
        const url = new URL(sessionUrl!);
        const api = box.apiOrigin ? new URL(box.apiOrigin) : url;
        if (httpsProvider(url) && httpsProvider(api) && (!box.apiOrigin || api.href === api.origin + '/')) {
          return { ...result as typeof result & { protocol: 'jmap' }, sessionUrl:url.href, apiOrigin:api.origin };
        }
      }
      throw new TypeError('Invalid mail provider configuration');
    }));
  }
  return { token, accounts };
}

const opaque = (value: unknown, max = 512): value is string => typeof value === 'string' && value.length > 0
  && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);

export function mailRequest(input: MailRequest) {
  if (!input || !praxisAccount.test(input.account || '') || !mailRoutes.has(input.action)) throw new TypeError('Invalid mail request');
  const { account, action, connection, folder, id, offset = 0 } = input;
  if (action === 'accounts') return { account, action } as const;
  if (typeof connection !== 'string' || !key.test(connection)) throw new TypeError('Invalid connection');
  if (action === 'folders') return { account, action, connection } as const;
  if (action === 'watchdog-scan') return {account,action,connection,...scanQuery(input)} as const;
  if (!opaque(folder)) throw new TypeError('Invalid folder');
  if (action === 'message') {
    if (!opaque(id, 200)) throw new TypeError('Invalid message');
    return { account, action, connection, folder, id } as const;
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw new TypeError('Invalid offset');
  return { account, action: action as 'messages', connection, folder, offset };
}

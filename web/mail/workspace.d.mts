import type { mailboxInput } from '../../src/domain/webmail-contract';
import type { workerSmtpTransport } from './worker-transport.mjs';

export function approvedPairs(value?: string): Set<string>;
export function publicAddress(host: string): Promise<string>;
export function createWorkspaceMail(options?: { pairs: Set<string>; requireImplicitTls?: never; resolve?: never; smtp?: never } | {
  pairs: Set<string>;
  requireImplicitTls: true;
  resolve: (host: string) => Promise<string>;
  smtp: typeof workerSmtpTransport;
}): (action: string, box: ReturnType<typeof mailboxInput>, query: object) => Promise<object | Response>;

// Subset consumed by the mail adapters. Keep Node stream types out of the Worker project.
import type { scanImap } from './watchdog-scan.mjs';

export type Address = { name?: string; address?: string; email?: string };
export type Part = { type: string; disposition?: string; childNodes?: Part[]; part?: string };
export type Row = {
  uid: number; internalDate?: Date | string; flags?: Set<string>; bodyStructure?: Part;
  envelope?: { from?: Address[]; to?: Address[]; replyTo?: Address[]; subject?: string; date?: Date; messageId?: string };
};
export type Options = {
  host: string; port: 993; secure: true; tls: { rejectUnauthorized: true };
  auth: { user: string; pass?: string; accessToken?: string };
  logger: false; disableAutoIdle: true; connectionTimeout: number; greetingTimeout: number; socketTimeout: number;
};
type Summary = { uid: true; envelope: true; flags: true; internalDate: true };
export interface Client {
  on(event: 'error', handler: (error: Error) => void): void;
  close(): void;
  connect(): Promise<unknown>;
  list(): Promise<{ path: string; name?: string; flags: Set<string>; specialUse?: string }[]>;
  mailboxOpen(folder: string, options: { readOnly: true }): Promise<Parameters<typeof scanImap>[1] & { exists: number }>;
  search: Parameters<typeof scanImap>[0]['search'];
  fetchAll(range: string, fields: Summary): Promise<Row[]>;
  fetchOne(uid: number, fields: Summary & { bodyStructure: true }, options: { uid: true }): Promise<Row | false>;
  download(uid: number, part: string, options: { uid: true; maxBytes: number }): Promise<{
    meta?: { contentType?: string }; content?: AsyncIterable<Uint8Array>;
  }>;
}

export type WorkspaceOptions = Omit<Options,'port'|'secure'|'auth'> & {
  servername: string; port: number; secure: boolean; doSTARTTLS: boolean; auth: { user: string; pass: string };
};
type Flags = (uid: number, flags: string[], options: {uid: true}) => Promise<boolean>;
export interface WorkspaceClient extends Client {
  mailbox: Awaited<ReturnType<Client['mailboxOpen']>>;
  getMailboxLock(path: string, options: {readOnly: boolean}): Promise<{release(): void}>;
  fetchOne(uid: number, fields: Summary & {bodyStructure: true}, options: {uid: true}): Promise<Row | false>;
  fetchOne(uid: number, fields: Summary & {size: true}, options: {uid: true}): Promise<(Row & {size: number}) | false>;
  fetchOne(uid: number, fields: {source: {maxLength: number}}, options: {uid: true}): Promise<{source?: Uint8Array} | false>;
  fetchOne(uid: number, fields: {uid: true}, options: {uid: true}): Promise<{seq: number} | false>;
  messageFlagsAdd: Flags;
  messageFlagsRemove: Flags;
  append(path: string, message: Uint8Array, flags: string[]): Promise<object | false>;
}
export const ImapFlow: {
  new (options: Options): Client;
  new (options: WorkspaceOptions): WorkspaceClient;
};

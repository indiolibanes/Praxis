// Subset consumed by the read-only adapter. Keep Node stream types out of the Worker project.
import type { scanImap } from './watchdog-scan.mjs';

export type Address = { name?: string; address?: string; email?: string };
export type Part = { type: string; disposition?: string; childNodes?: Part[]; part?: string };
export type Row = {
  uid: number; internalDate?: Date | string; flags?: Set<string>; bodyStructure?: Part;
  envelope?: { from?: Address[]; to?: Address[]; subject?: string; date?: Date; messageId?: string };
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
  list(): Promise<{ path: string; flags: Set<string>; specialUse?: string }[]>;
  mailboxOpen(folder: string, options: { readOnly: true }): Promise<Parameters<typeof scanImap>[1] & { exists: number }>;
  search: Parameters<typeof scanImap>[0]['search'];
  fetchAll(range: string, fields: Summary): Promise<Row[]>;
  fetchOne(uid: number, fields: Summary & { bodyStructure: true }, options: { uid: true }): Promise<Row | false>;
  download(uid: number, part: string, options: { uid: true; maxBytes: number }): Promise<{
    meta?: { contentType?: string }; content?: AsyncIterable<Uint8Array>;
  }>;
}
export const ImapFlow: new (options: Options) => Client;

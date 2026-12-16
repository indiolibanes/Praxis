import type { Database } from '../../src/persistence-types';

type Mailbox = { id: string; email: string; provider: string; credentials: string };
export function mailKey(value?: string): Promise<CryptoKey> | null;
export function openMailbox(key: CryptoKey, account: string, row: Mailbox): Promise<object>;
export function listMailboxes(db: Database, account: string): Promise<Pick<Mailbox, 'id' | 'email'>[]>;
export function findMailbox(db: Database, account: string, id: string): Promise<Mailbox | null>;

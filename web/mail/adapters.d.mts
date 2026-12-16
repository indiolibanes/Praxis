import type { mailRequest, Connection } from './config.mjs';

type Reader = (box: Connection, query: ReturnType<typeof mailRequest>) => Promise<object & { item?: unknown }>;
export const readImap: Reader;
export const readJmap: Reader;

import type { Database } from '../../src/persistence-types';
export const freelanceDailyLimit: number;
export function freelanceDay(now?: Date): string;
export function prepareFreelanceDay(db: Database, account: string, now?: Date): Promise<string>;

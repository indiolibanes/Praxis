import { scanPageSize } from '../../src/domain/watchdog/mail-contract';
import { mailEvidence } from '../../src/domain/watchdog/recognition';

import type { scanQuery } from '../../src/domain/watchdog/mail-contract';

type Selection = { uid: string; since?: Date; before?: Date };
type Client = { search(selection: Selection, options: { uid: true }): Promise<number[] | false> };
type Mailbox = { uidValidity: bigint | number | string; uidNext: number };
type Message = Parameters<typeof mailEvidence>[0] & { date: string };
type Query = Pick<ReturnType<typeof scanQuery>, 'since'> & Partial<ReturnType<typeof scanQuery>>;

export async function scanImap(client: Client, mailbox: Mailbox, query: Readonly<Query>,
  read: (uid: number, validity: string) => Promise<Message | null>) {
  const validity = String(mailbox.uidValidity);
  const ceiling = Number(mailbox.uidNext) - 1;
  if (!/^[1-9]\d{0,19}$/.test(validity) || !Number.isSafeInteger(ceiling) || ceiling < 0 || ceiling > 0xffffffff) {
    throw new Error('mail_scan_invalid_uid');
  }
  const existing = query.cursor?.protocol === 'imap' && query.cursor.validity === validity;
  const uid = existing ? query.cursor.uid : 0;
  if (ceiling <= uid) return {entries:[],cursor:{protocol:'imap' as const,validity,uid},more:false};
  const selection: Selection = {uid:`${uid+1}:${ceiling}`};
  if (!existing) selection.since = new Date(query.since);
  if (query.before) selection.before = new Date(Date.parse(query.before)+86_400_000);
  const matches = await client.search(selection,{uid:true});
  if (!Array.isArray(matches)) throw new Error('mail_scan_search_failed');
  const ids = matches.filter(value => Number.isInteger(value) && value > uid && value <= ceiling).sort((a,b) => a-b);
  const page = ids.slice(0,scanPageSize);
  const entries = [];
  for (const item of page) {
    const message = await read(item,validity);
    if (!message || (query.before && message.date >= query.before)) continue;
    const evidence = await mailEvidence(message);
    if (evidence) entries.push(evidence);
  }
  const more = ids.length > page.length;
  return {entries,cursor:{protocol:'imap' as const,validity,uid:more ? page.at(-1)! : ceiling},more};
}

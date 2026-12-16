// Generated from web/mail/watchdog-scan.mts by scripts/mail-runtime.mjs.
import { scanPageSize } from "../../src/watchdog/mail-contract.mjs";
import { mailEvidence } from "../../src/watchdog/recognition.mjs";
export async function scanImap(client, mailbox, query, read) {
  const validity = String(mailbox.uidValidity);
  const ceiling = Number(mailbox.uidNext) - 1;
  if (!/^[1-9]\d{0,19}$/.test(validity) || !Number.isSafeInteger(ceiling) || ceiling < 0 || ceiling > 4294967295) {
    throw new Error("mail_scan_invalid_uid");
  }
  const existing = query.cursor?.protocol === "imap" && query.cursor.validity === validity;
  const uid = existing ? query.cursor.uid : 0;
  if (ceiling <= uid) return { entries: [], cursor: { protocol: "imap", validity, uid }, more: false };
  const selection = { uid: `${uid + 1}:${ceiling}` };
  if (!existing) selection.since = new Date(query.since);
  if (query.before) selection.before = new Date(Date.parse(query.before) + 864e5);
  const matches = await client.search(selection, { uid: true });
  if (!Array.isArray(matches)) throw new Error("mail_scan_search_failed");
  const ids = matches.filter((value) => Number.isInteger(value) && value > uid && value <= ceiling).sort((a, b) => a - b);
  const page = ids.slice(0, scanPageSize);
  const entries = [];
  for (const item of page) {
    const message = await read(item, validity);
    if (!message || query.before && message.date >= query.before) continue;
    const evidence = await mailEvidence(message);
    if (evidence) entries.push(evidence);
  }
  const more = ids.length > page.length;
  return { entries, cursor: { protocol: "imap", validity, uid: more ? page.at(-1) : ceiling }, more };
}

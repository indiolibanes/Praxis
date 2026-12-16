type Cursor = { protocol: 'imap'; validity: string; uid: number }
  | { protocol: 'jmap'; at: string; anchor: string };
type ScanResult = {
  more: boolean;
  cursor?: Cursor | null;
  entries: { id: string; contentKey: string; data: object }[];
};

const utc = /^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const timestamp = (value: unknown): value is string => typeof value === 'string' && utc.test(value) && Number.isFinite(Date.parse(value));
const opaque = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export const scanPageSize = 8;

export function scanQuery(input: {since?: unknown; before?: unknown; cursor?: unknown} | null) {
  const since = input?.since;
  const cursor = input?.cursor ?? null;
  const before = input?.before ?? null;
  if (!timestamp(since) || (before != null && (!timestamp(before) || before < since)) || (cursor != null && !validCursor(cursor))) throw new TypeError('invalid_scan_position');
  return {since,before,cursor};
}
function validCursor(value: unknown): value is Cursor {
  const cursor = value as Record<string, unknown>;
  if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) return false;
  if (cursor.protocol === 'imap') {
    return typeof cursor.validity === 'string' && /^[1-9]\d{0,19}$/.test(cursor.validity)
      && typeof cursor.uid === 'number' && Number.isInteger(cursor.uid) && cursor.uid >= 0 && cursor.uid <= 0xffffffff;
  }
  return cursor.protocol === 'jmap' && timestamp(cursor.at) && opaque(cursor.anchor);
}

export function scanResult(input: {more?: unknown; entries?: unknown; cursor?: unknown} | null, cursor: Cursor | null) {
  if (!input || typeof input.more !== 'boolean' || !Array.isArray(input.entries) || input.entries.length > scanPageSize
      || (input.cursor != null && !validCursor(input.cursor)) || (input.cursor == null && (cursor || input.entries.length || input.more))) {
    throw new TypeError('invalid_scan_response');
  }
  if (input.more && JSON.stringify(input.cursor) === JSON.stringify(cursor)) throw new TypeError('stalled_scan');
  for (const evidence of input.entries) {
    if (!evidence || typeof evidence.id !== 'string' || !/^[a-f0-9]{64}$/.test(evidence.id)
      || typeof evidence.contentKey !== 'string' || !/^[a-f0-9]{64}$/.test(evidence.contentKey)
      || !evidence.data || typeof evidence.data !== 'object' || JSON.stringify(evidence.data).length > 1600) {
      throw new TypeError('invalid_scan_evidence');
    }
  }
  return input as ScanResult;
}

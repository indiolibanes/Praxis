export const recordsPath = '/api/praxis-limits/v1/records';
export const validId = (value: unknown) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

export function limitsWrite(method: string, path: string) {
  if (method === 'POST') return path === recordsPath;
  return ['PUT', 'DELETE'].includes(method) && path.startsWith(recordsPath + '/') &&
    validId(path.slice(recordsPath.length + 1));
}

export const outcomes = ['pending', 'accepted', 'truncated', 'refused', 'rate_limited', 'unknown'];
export const metrics = ['characters', 'bytes', 'files', 'skipped', 'redactions'];
export function validMetrics(data: Record<string,number>) {
  return metrics.every(key => Number.isInteger(data[key]!) && data[key]! >= 0 && data[key]! <= 10800000)
    && data.characters! <= 3600000 && data.bytes! >= data.characters! && data.bytes! <= 3 * data.characters!;
}

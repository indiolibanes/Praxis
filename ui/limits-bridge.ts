import { destinations } from '../browser/praxis-handoff-core';
import { metrics, validMetrics } from '../src/domain/limits-contract';

export type PackageSize = {
  provider: keyof typeof destinations;
  characters: number;
  bytes: number;
  files: number;
  skipped: number;
  redactions: number;
};
export const bridgeKey = 'praxis.limits.v1';

export function recent(): PackageSize | null {
  try {
    const raw = sessionStorage.getItem(bridgeKey);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const age = Date.now() - data?.at;
    if (data && Number.isSafeInteger(data.at) && age >= 0 && age < 1800000 &&
        typeof data.provider === 'string' && Object.hasOwn(destinations, data.provider) &&
        Object.keys(data).every(k => ['at', 'provider', ...metrics].includes(k)) && validMetrics(data)) {
      const { at, ...size } = data;
      return size;
    }
    sessionStorage.removeItem(bridgeKey);
  } catch { /* Storage can be disabled. */ }
  return null;
}

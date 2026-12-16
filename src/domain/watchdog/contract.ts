export const watchdogPrefix = '/api/praxis-watchdog/v1/';
export const recordId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{12,80}$/.test(value);
const writePaths: Record<string, RegExp> = {
  POST:/^(subscriptions|cases|ledger)$/,
  PUT:/^(settings|push|mail-sources|(?:subscriptions|cases)\/[A-Za-z0-9_-]{12,80})$/,
  PATCH:/^(alerts|evidence\/[a-f0-9]{64})$/,
  DELETE:/^(data|push|subscriptions\/[A-Za-z0-9_-]{12,80})$/,
};
export function watchdogWrite(method: string, path: string) {
  return Boolean(writePaths[method]?.test(path));
}

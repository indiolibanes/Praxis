export const watchdogPrefix = '/api/praxis-watchdog/v1/';
export const recordId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{12,80}$/.test(value);
const writePaths = {
  POST:/^(subscriptions|cases|ledger)$/,
  PUT:/^(settings|(?:subscriptions|cases)\/[A-Za-z0-9_-]{12,80})$/,
  PATCH:/^alerts$/,
  DELETE:/^(data|subscriptions\/[A-Za-z0-9_-]{12,80})$/,
};
export function watchdogWrite(method, path) {
  return Boolean(writePaths[method]?.test(path));
}

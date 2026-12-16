// Generated from src/domain/watchdog/contract.ts by scripts/domain-runtime.mjs.
export const watchdogPrefix = "/api/praxis-watchdog/v1/";
export const recordId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{12,80}$/.test(value);
const writePaths = {
  POST: /^(subscriptions|cases|ledger)$/,
  PUT: /^(settings|push|mail-sources|(?:subscriptions|cases)\/[A-Za-z0-9_-]{12,80})$/,
  PATCH: /^(alerts|evidence\/[a-f0-9]{64})$/,
  DELETE: /^(data|push|subscriptions\/[A-Za-z0-9_-]{12,80})$/
};
export function watchdogWrite(method, path) {
  return Boolean(writePaths[method]?.test(path));
}

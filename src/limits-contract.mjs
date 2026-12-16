// Generated from src/domain/limits-contract.ts by scripts/domain-runtime.mjs.
export const recordsPath = "/api/praxis-limits/v1/records";
export const validId = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export function limitsWrite(method, path) {
  if (method === "POST") return path === recordsPath;
  return ["PUT", "DELETE"].includes(method) && path.startsWith(recordsPath + "/") && validId(path.slice(recordsPath.length + 1));
}
export const outcomes = ["pending", "accepted", "truncated", "refused", "rate_limited", "unknown"];
export const metrics = ["characters", "bytes", "files", "skipped", "redactions"];
export function validMetrics(data) {
  return metrics.every((key) => Number.isInteger(data[key]) && data[key] >= 0 && data[key] <= 108e5) && data.characters <= 36e5 && data.bytes >= data.characters && data.bytes <= 3 * data.characters;
}

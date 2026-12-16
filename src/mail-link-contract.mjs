// Generated from src/domain/mail-link-contract.ts by scripts/domain-runtime.mjs.
export const linkBase = "/api/praxis-mail-links/v1/";
export const uuid = (value) => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export const mailStatuses = ["screening", "interview", "technical_assessment", "offer", "rejected", "closed_without_response"];
export const activeStatuses = ["submitted", "screening", "interview", "technical_assessment", "offer"];
export function linkWrite(method, path) {
  if (!path.startsWith(linkBase)) return false;
  const parts = path.slice(linkBase.length).split("/");
  if (parts.length === 1) return method === "POST" && ["lookup", "links"].includes(parts[0]);
  if (parts[0] !== "links" || !uuid(parts[1])) return false;
  return parts.length === 2 && method === "DELETE" || parts.length === 3 && parts[2] === "events" && method === "POST";
}

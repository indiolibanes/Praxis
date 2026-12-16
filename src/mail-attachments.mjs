// Generated from src/domain/mail-attachments.ts by scripts/domain-runtime.mjs.
export const maxMailFiles = 8;
export const maxMailFileBytes = 2 * 1024 * 1024;
export const maxMailFilesBytes = 3 * 1024 * 1024;
export const maxSendRequestBytes = Math.ceil(maxMailFilesBytes * 4 / 3) + 768 * 1024;
export const inlineImageTypes = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export function attachmentName(value) {
  return String(value ?? "").slice(0, 180).replace(/[\u0000-\u001f\u007f/\\\u202a-\u202e\u2066-\u2069]/g, "_").toWellFormed().trim() || "attachment";
}
export function base64FileSize(value) {
  if (typeof value !== "string" || !value.length || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return 0;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length * 3 / 4 - padding;
}
export function rasterImageType(bytes) {
  const at = (signature, offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (at([137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (at([255, 216, 255])) return "image/jpeg";
  if (at([71, 73, 70, 56, 55, 97]) || at([71, 73, 70, 56, 57, 97])) return "image/gif";
  if (at([82, 73, 70, 70]) && at([87, 69, 66, 80], 8)) return "image/webp";
  return null;
}

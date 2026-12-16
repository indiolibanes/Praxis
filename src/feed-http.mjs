// Generated from src/domain/feed-http.ts by scripts/domain-runtime.mjs.
export const feedHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export const feedJson = (data, status = 200) => Response.json(data, { status, headers: feedHeaders });
export async function feedBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") || "")) throw new TypeError("Expected JSON");
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError("Missing body");
  let size = 0;
  const parts = [];
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 131072) {
      await reader.cancel();
      throw new TypeError("Body too large");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  let input;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new TypeError("Invalid JSON");
  }
  return input;
}

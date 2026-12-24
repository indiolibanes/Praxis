// Generated from web/praxis/radar-api.mts by scripts/mail-runtime.mjs.
import { unzipSync } from "fflate";
import { feedBody, feedJson } from "../../src/feed-http.mjs";
import { radarMatches, radarStatus } from "../../src/radar-catalog.mjs";
import { personalRadarEnabled, readRadarProfile, saveRadarProfile } from "../../src/radar-profile.mjs";
const maxResumeBytes = 5 * 1024 * 1024;
const resumeTypes = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};
export async function readResume(request) {
  const name = decodeURIComponent(request.headers.get("X-Praxis-Filename") || "");
  const extension = /\.(pdf|docx)$/i.exec(name)?.[1].toLowerCase();
  if (!extension || name.length > 140 || /[\u0000-\u001f\u007f/\\]/.test(name) || request.headers.get("Content-Type") !== resumeTypes[extension] || !request.body) throw new TypeError("Invalid resume");
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxResumeBytes) {
      void reader.cancel().catch(() => {
      });
      throw new RangeError("Resume too large");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  if (extension === "pdf") {
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") throw new TypeError("Invalid PDF");
  } else {
    let document = false;
    try {
      unzipSync(bytes, { filter(entry) {
        if (entry.name === "word/document.xml" && entry.originalSize <= 4e6) document = true;
        return false;
      } });
    } catch {
      throw new TypeError("Invalid DOCX");
    }
    if (!document) throw new TypeError("Invalid DOCX");
  }
  return { bytes, name, type: resumeTypes[extension] };
}
export async function radarApi(request, env, identity, path, now = /* @__PURE__ */ new Date()) {
  if (!personalRadarEnabled(env, identity)) return feedJson({ error: "not_found" }, 404);
  const account = identity.account;
  const db = env.PRAXIS_DB;
  const bucket = env.PRAXIS_RADAR_RESUMES;
  const resumeKey = "personal-radar/" + account + "/resume";
  try {
    if (path === "profile" && request.method === "GET") {
      const [profile, file, status] = await Promise.all([
        readRadarProfile(db, account),
        bucket.head(resumeKey),
        radarStatus(db, now)
      ]);
      const listings = profile.revision ? await radarMatches(db, profile, now) : [];
      return feedJson({
        profile,
        resume: file ? { name: file.customMetadata.name, size: file.size } : null,
        items: listings.slice(0, 60),
        total: listings.length,
        ...status
      });
    }
    if (path === "profile" && request.method === "PUT") {
      const profile = await saveRadarProfile(db, account, await feedBody(request), now);
      return profile ? feedJson({ profile }) : feedJson({ error: "radar_conflict" }, 409);
    }
    if (path === "resume" && request.method === "PUT") {
      const { bytes, name, type } = await readResume(request);
      const stored = await bucket.put(resumeKey, bytes, { customMetadata: { name }, httpMetadata: { contentType: type } });
      return feedJson({ resume: { name, size: stored.size } });
    }
    if (path === "resume" && request.method === "GET") {
      const stored = await bucket.get(resumeKey);
      if (!stored) return feedJson({ error: "not_found" }, 404);
      const name = encodeURIComponent(stored.customMetadata.name).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
      return new Response(stored.body, { headers: {
        "Content-Disposition": "attachment; filename*=UTF-8''" + name,
        "Content-Type": stored.httpMetadata.contentType
      } });
    }
    if (path === "resume" && request.method === "DELETE") {
      await bucket.delete(resumeKey);
      return feedJson({ resume: null });
    }
    return feedJson({ error: "not_found" }, 404);
  } catch (error) {
    if (error instanceof RangeError) return feedJson({ error: "radar_file_size" }, 413);
    if (error instanceof TypeError || error instanceof URIError) return feedJson({ error: "radar_invalid" }, 400);
    return feedJson({ error: "service_unavailable" }, 503);
  }
}

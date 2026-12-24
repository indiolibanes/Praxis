// Generated from web/praxis/updates-api.mts by scripts/mail-runtime.mjs.
import { feedJson } from "../../src/feed-http.mjs";
import { appPage, batchLimit, updatesPath, validProject } from "../../src/updates.mjs";
const error = (status, code) => feedJson({ error: code }, status);
function endpoint(source, project) {
  if (source === "github") return "https://api.github.com/repos/" + project + "/releases/latest";
  if (source === "codeberg") return "https://codeberg.org/api/v1/repos/" + project + "/releases/latest";
  return "https://gitlab.com/api/v4/projects/" + encodeURIComponent(project) + "/releases/permalink/latest";
}
function files(source, assets) {
  const list = source === "gitlab" ? assets?.links : assets;
  if (!Array.isArray(list)) return [];
  return list.flatMap((asset) => {
    const name = asset?.name;
    const url = asset?.browser_download_url ?? asset?.direct_asset_url ?? asset?.url;
    if (typeof name !== "string" || typeof url !== "string" || !url.startsWith("https://")) return [];
    return /\.apk$/i.test(name) || /\.apk$/i.test(url) ? [{ name: name.slice(0, 160), url }] : [];
  }).slice(0, 12);
}
async function latest(env, source, project) {
  const headers = { Accept: "application/json", "User-Agent": "praxis-updates" };
  if (source === "github" && env.PRAXIS_UPDATES_GITHUB_TOKEN) {
    headers.Authorization = "Bearer " + env.PRAXIS_UPDATES_GITHUB_TOKEN;
  }
  try {
    const response = await fetch(endpoint(source, project), {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(8e3)
    });
    if (response.status === 404) return { error: "no_release" };
    if (response.status === 403 || response.status === 429) return { error: "source_limited" };
    if (!response.ok) return { error: "source_unavailable" };
    const data = await response.json();
    if (typeof data.tag_name !== "string" || !data.tag_name.trim()) return { error: "no_release" };
    const published = data.published_at ?? data.released_at;
    return {
      version: data.tag_name.trim().slice(0, 80),
      page: appPage(source, project),
      publishedAt: typeof published === "string" ? published : null,
      files: files(source, data.assets)
    };
  } catch {
    return { error: "source_unavailable" };
  }
}
export async function updatesApi(request, env, identity) {
  if (env.PRAXIS_UPDATES_ENABLED !== "true") return error(503, "service_unavailable");
  if (!identity?.account || !["owner", "member"].includes(identity.role)) return error(403, "account_required");
  const { origin, pathname, searchParams } = new URL(request.url);
  if (origin !== "https://praxis.indiolibanes.dev") return error(403, "environment_denied");
  if (request.method !== "GET" || pathname !== updatesPath) return error(404, "not_found");
  const wanted = searchParams.getAll("app");
  if (!wanted.length || wanted.length > batchLimit || [...searchParams.keys()].some((key) => key !== "app")) {
    return error(400, "invalid_request");
  }
  const apps = [];
  for (const id of wanted) {
    const split = id.indexOf(":");
    const source = id.slice(0, split);
    const project = id.slice(split + 1);
    if (split < 1 || source === "play" || !validProject(source, project)) return error(400, "invalid_request");
    apps.push({ id, source, project });
  }
  const results = await Promise.all(apps.map(async (app) => [app.id, await latest(env, app.source, app.project)]));
  return feedJson({ results: Object.fromEntries(results) });
}

// Generated from src/domain/updates.ts by scripts/domain-runtime.mjs.
export const updatesPath = "/api/praxis-updates/v1/latest";
export const batchLimit = 20;
const hosts = { "github.com": "github", "gitlab.com": "gitlab", "codeberg.org": "codeberg" };
const segment = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const packageName = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
export function validProject(source, project) {
  if (typeof project !== "string" || project.length > 200) return false;
  if (source === "play") return packageName.test(project);
  if (source !== "github" && source !== "gitlab" && source !== "codeberg") return false;
  const parts = project.split("/");
  return (source === "gitlab" ? parts.length >= 2 : parts.length === 2) && parts.every((part) => segment.test(part));
}
export function parseAppLink(link) {
  let url;
  try {
    url = new URL(link.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname === "play.google.com") {
    const id = url.pathname === "/store/apps/details" ? url.searchParams.get("id") : null;
    return validProject("play", id) ? { source: "play", project: id } : null;
  }
  const source = Object.hasOwn(hosts, url.hostname) ? hosts[url.hostname] : null;
  if (!source) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const end = source === "gitlab" ? parts.includes("-") ? parts.indexOf("-") : parts.length : 2;
  const project = parts.slice(0, end).join("/").replace(/\.git$/, "");
  return validProject(source, project) ? { source, project } : null;
}
export function appPage(source, project) {
  if (source === "play") return "https://play.google.com/store/apps/details?id=" + encodeURIComponent(project);
  const host = Object.keys(hosts).find((name) => hosts[name] === source);
  return "https://" + host + "/" + project + (source === "gitlab" ? "/-/releases" : "/releases");
}

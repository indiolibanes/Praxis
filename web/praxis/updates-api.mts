import { feedJson } from '../../src/domain/feed-http';
import { appPage, batchLimit, updatesPath, validProject } from '../../src/domain/updates';

import type { Release, ReleaseSource } from '../../src/domain/updates';

type Environment = { PRAXIS_UPDATES_ENABLED?: string; PRAXIS_UPDATES_GITHUB_TOKEN?: string };
type Identity = { account: string | null; role: string };
type Payload = {
  tag_name?: unknown;
  published_at?: unknown;
  released_at?: unknown;
  assets?: unknown;
};
type Asset = { name?: unknown; url?: unknown; browser_download_url?: unknown; direct_asset_url?: unknown };

const error = (status: number, code: string) => feedJson({ error: code }, status);

function endpoint(source: ReleaseSource, project: string) {
  if (source === 'github') return 'https://api.github.com/repos/' + project + '/releases/latest';
  if (source === 'codeberg') return 'https://codeberg.org/api/v1/repos/' + project + '/releases/latest';
  return 'https://gitlab.com/api/v4/projects/' + encodeURIComponent(project) + '/releases/permalink/latest';
}

function files(source: ReleaseSource, assets: unknown) {
  const list: unknown = source === 'gitlab' ? (assets as { links?: unknown } | null)?.links : assets;
  if (!Array.isArray(list)) return [];
  return (list as Asset[]).flatMap(asset => {
    const name = asset?.name;
    const url = asset?.browser_download_url ?? asset?.direct_asset_url ?? asset?.url;
    if (typeof name !== 'string' || typeof url !== 'string' || !url.startsWith('https://')) return [];
    return /\.apk$/i.test(name) || /\.apk$/i.test(url) ? [{ name: name.slice(0, 160), url }] : [];
  }).slice(0, 12);
}

async function latest(env: Environment, source: ReleaseSource, project: string): Promise<Release | { error: string }> {
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'praxis-updates' };
  // The token raises GitHub's anonymous allowance and is sent to GitHub only.
  if (source === 'github' && env.PRAXIS_UPDATES_GITHUB_TOKEN) {
    headers.Authorization = 'Bearer ' + env.PRAXIS_UPDATES_GITHUB_TOKEN;
  }
  try {
    const response = await fetch(endpoint(source, project), {
      headers, redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return { error: 'no_release' };
    if (response.status === 403 || response.status === 429) return { error: 'source_limited' };
    if (!response.ok) return { error: 'source_unavailable' };
    const data = await response.json() as Payload;
    if (typeof data.tag_name !== 'string' || !data.tag_name.trim()) return { error: 'no_release' };
    const published = data.published_at ?? data.released_at;
    return {
      version: data.tag_name.trim().slice(0, 80),
      page: appPage(source, project),
      publishedAt: typeof published === 'string' ? published : null,
      files: files(source, data.assets),
    };
  } catch {
    return { error: 'source_unavailable' };
  }
}

export async function updatesApi(request: Request, env: Environment, identity: Identity | null | undefined) {
  if (env.PRAXIS_UPDATES_ENABLED !== 'true') return error(503, 'service_unavailable');
  if (!identity?.account || !['owner', 'member'].includes(identity.role)) return error(403, 'account_required');
  const { origin, pathname, searchParams } = new URL(request.url);
  if (origin !== 'https://praxis.indiolibanes.dev') return error(403, 'environment_denied');
  if (request.method !== 'GET' || pathname !== updatesPath) return error(404, 'not_found');
  const wanted = searchParams.getAll('app');
  if (!wanted.length || wanted.length > batchLimit || [...searchParams.keys()].some(key => key !== 'app')) {
    return error(400, 'invalid_request');
  }
  const apps: { id: string; source: ReleaseSource; project: string }[] = [];
  for (const id of wanted) {
    const split = id.indexOf(':');
    const source = id.slice(0, split);
    const project = id.slice(split + 1);
    if (split < 1 || source === 'play' || !validProject(source, project)) return error(400, 'invalid_request');
    apps.push({ id, source: source as ReleaseSource, project });
  }
  const results = await Promise.all(apps.map(async app => [app.id, await latest(env, app.source, app.project)] as const));
  return feedJson({ results: Object.fromEntries(results) });
}

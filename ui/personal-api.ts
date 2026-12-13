export async function personal<T>(path: string, method = 'GET', body?: object, resume = false): Promise<T> {
  const markdown = path.endsWith('/markdown');
  const response = await fetch('/api/praxis/v1/' + path, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'manual',
    headers: { Accept: markdown ? 'text/markdown' : 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (markdown && response.ok) return await response.text() as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== 'object') {
    throw { code: data?.error || (resume && response.status === 404 ? 'not_found' : 'operation_failed') };
  }
  return data;
}

export function message(error: unknown, messages: Record<string, string>, fallback: string) {
  const code = (error as { code?: string } | null)?.code;
  return code && Object.hasOwn(messages, code) ? messages[code]! : fallback;
}

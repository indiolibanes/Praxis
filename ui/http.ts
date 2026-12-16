export const messages = {
  authentication_required: 'Entre no Praxis para consultar esta coleção.',
  invalid_session: 'Renove a sessão do Praxis para continuar.',
  session_expired: 'Sua sessão expirou. Renove o acesso para continuar.',
  collection_denied: 'Esta conta não tem permissão para consultar a coleção.',
  environment_denied: 'Este endereço não está habilitado para a Praxis.',
  read_only: 'A Praxis está em modo somente leitura.',
  rate_limited: 'Aguarde um minuto antes de tentar novamente.',
  service_unavailable: 'O serviço está temporariamente indisponível.',
  operation_failed: 'O serviço encontrou um erro ao consultar os dados.',
  not_found: 'O registro solicitado não está disponível.',
  network: 'A comunicação com o Praxis falhou. Tente novamente.',
};

export async function requestPraxis<T = unknown>(path: string, options: RequestInit & {headers?: Record<string, string>} = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'manual',
    headers: { Accept: 'application/json', ...options.headers },
  });
  if (response.type === 'opaqueredirect' || response.redirected) throw { code: 'authentication_required' };
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    const codes: Partial<Record<number, keyof typeof messages>> = { 200: 'authentication_required', 401: 'authentication_required', 403: 'collection_denied',
      405: 'read_only', 429: 'rate_limited', 503: 'service_unavailable' };
    const code = codes[response.status];
    throw { code: code || 'operation_failed' };
  }
  const payload: unknown = await response.json();
  if (!response.ok) throw { code: (payload as {error?: unknown}).error || 'operation_failed' };
  return payload as T;
}

// Generated from mcp/remote/consent-page.mts by scripts/mail-runtime.mjs.
export const consentPageHeaders = (callback) => ({
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  // A native form POST sends Origin: null under no-referrer. Send the
  // origin alone so the CSRF check can still require an exact origin match.
  "Referrer-Policy": "strict-origin",
  // Chromium checks form-action on the redirect as well as the initial POST.
  // The caller passes only the redirect URI already validated by the provider.
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; form-action 'self' " + new URL(callback).origin + "; base-uri 'none'"
});
const messages = {
  owner: "A sessão não pôde ser reconhecida como a conta autorizada da Praxis.",
  start: "Esta solicitação está incompleta ou não corresponde ao conector Praxis.",
  origin: "O navegador não confirmou a origem do formulário de autorização.",
  form: "O formulário de autorização está incompleto.",
  expired: "Esta autorização expirou ou já foi usada.",
  unavailable: "A Praxis não conseguiu concluir a autorização agora."
};
export function consentError(status, code) {
  return new Response(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Praxis · Conexão interrompida</title></head><body><main>
    <h1>Não foi possível conectar a Praxis</h1>
    <p>${messages[code]}</p><p>Volte ao conector Praxis no aplicativo em que iniciou a conexão e selecione Conectar novamente.</p>
    <p>Referência: PRAXIS-${code.toUpperCase()}</p>
    <p><a href="https://claude.ai/customize/connectors">Conectores do Claude</a> · <a href="https://chatgpt.com/plugins">Plugins do ChatGPT</a> · <a href="https://antigravity.google/docs/mcp/">MCP no Antigravity</a></p>
    </main></body></html>`, { status, headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
  } });
}

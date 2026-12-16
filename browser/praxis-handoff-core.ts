// Open with Gemini: turns files and a request into one Markdown package.
// Pure functions only, so the same logic runs in the browser and in tests.

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_PACKAGE_CHARS = 3_600_000; // about 900k tokens

export const destinations = {
  gemini: { label: 'Gemini', url: 'https://gemini.google.com/app' },
  claude: { label: 'Claude', url: 'https://claude.ai/new' },
  chatgpt: { label: 'ChatGPT', url: 'https://chatgpt.com/' },
};

export const templates = {
  review: { label: 'Revisar', text: 'Revise o material abaixo. Aponte problemas concretos com arquivo, trecho e gravidade, e separe suspeitas não comprovadas.' },
  explain: { label: 'Explicar', text: 'Explique o material abaixo em linguagem simples, do geral para o específico.' },
  debug: { label: 'Depurar', text: 'Encontre a causa provável do problema descrito, usando o material abaixo, e proponha a menor correção possível.' },
  translate: { label: 'Traduzir', text: 'Traduza o material abaixo preservando sentido, tom e formatação. Indique escolhas difíceis.' },
  summarize: { label: 'Resumir', text: 'Resuma o material abaixo em tópicos curtos, com as decisões e pendências primeiro.' },
  tests: { label: 'Gerar testes', text: 'Escreva testes para o código abaixo, cobrindo casos comuns, limites e falhas.' },
  free: { label: 'Livre', text: '' },
};

// Files that must never leave the device, whatever their content.
const blockedNames = [
  /^\.env(\..*)?$/i, /^\.dev\.vars$/i, /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i, /^credentials.*\.json$/i, /^service-account.*\.json$/i,
  /^\.npmrc$/i, /^\.netrc$/i, /^\.git-credentials$/i,
];

const secretPatterns: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED PRIVATE KEY]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED]'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, '[REDACTED]'],
  [/\bgithub_pat_[A-Za-z0-9_]{40,}\b/g, '[REDACTED]'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED]'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED]'],
  [/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED JWT]'],
  [/((?:api[_-]?key|secret|token|passw(?:or)?d|client[_-]?secret|auth)["']?\s*[:=]\s*["']?)([^\s"'`,;]{8,})/gi, '$1[REDACTED]'],
];

export function blocked(name: string) {
  const base = String(name).split('/').pop()!;
  return blockedNames.some(pattern => pattern.test(base));
}

export function redact(text: string) {
  let count = 0;
  let output = String(text);
  for (const [pattern, replacement] of secretPatterns) {
    output = output.replace(pattern, (...match) => {
      count += 1;
      return replacement.replace('$1', match[1] ?? '');
    });
  }
  return { text: output, count };
}

export function looksBinary(bytes: Uint8Array) {
  const sample = bytes.subarray(0, 8192);
  for (const byte of sample) if (byte === 0) return true;
  return false;
}

const languages: Record<string,string> = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'tsx', jsx: 'jsx',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', swift: 'swift',
  c: 'c', h: 'c', cpp: 'cpp', cs: 'csharp', php: 'php', sh: 'bash', sql: 'sql',
  html: 'html', css: 'css', astro: 'astro', vue: 'vue', svelte: 'svelte',
  json: 'json', jsonc: 'jsonc', yml: 'yaml', yaml: 'yaml', toml: 'toml', xml: 'xml',
  md: 'markdown', csv: 'csv', txt: 'text',
};

export function language(name: string) {
  const ext = String(name).toLowerCase().split('.').pop()!;
  return languages[ext] || '';
}

function fence(content: string) {
  const longest = Math.max(2, ...(String(content).match(/`+/g) || []).map(run => run.length));
  return '`'.repeat(longest + 1);
}

export function estimateTokens(text: string) {
  return Math.ceil(String(text).length / 4);
}

// files: [{ name, text }] already read and judged textual.
export function buildPackage({ request = '', template = 'free', files = [], skipped = [] }: {
  request?: string; template?: string; files?: {name: string; text: string}[]; skipped?: {name: string; reason: string}[]
}) {
  let redactions = 0;
  const parts = [];
  const instruction = templates[template as keyof typeof templates]?.text || '';
  parts.push('# Pedido', '');
  if (instruction) parts.push(instruction, '');
  if (request.trim()) {
    const clean = redact(request.trim());
    redactions += clean.count;
    parts.push(clean.text, '');
  }
  if (files.length) {
    parts.push('# Arquivos (' + files.length + ')', '');
    for (const file of files) parts.push('- `' + file.name + '`');
    parts.push('');
    for (const file of files) {
      const clean = redact(file.text);
      redactions += clean.count;
      const marks = fence(clean.text);
      parts.push('## ' + file.name, '', marks + language(file.name), clean.text.replace(/\n$/, ''), marks, '');
    }
  }
  if (skipped.length) {
    parts.push('# Fora do pacote', '');
    for (const item of skipped) parts.push('- `' + item.name + '`: ' + item.reason);
    parts.push('');
  }
  const text = parts.join('\n');
  return { text, redactions, tokens: estimateTokens(text), tooLarge: text.length > MAX_PACKAGE_CHARS };
}

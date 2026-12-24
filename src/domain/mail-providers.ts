export const providerNames = Object.freeze({
  purelymail: 'Purelymail',
  fastmail: 'Fastmail',
  icloud: 'iCloud Mail',
  gmail: 'Gmail',
});

const presets: Record<string,[string,string,number]> = {
  purelymail: ['imap.purelymail.com', 'smtp.purelymail.com', 465],
  fastmail: ['imap.fastmail.com', 'smtp.fastmail.com', 465],
  icloud: ['imap.mail.me.com', 'smtp.mail.me.com', 587],
  gmail: ['imap.gmail.com', 'smtp.gmail.com', 465],
};

const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z][a-z0-9-]{0,61}[a-z0-9]|[a-z]{2,})$/i;
const nonPublicSuffix = /\.(?:localhost|local|internal|intranet|lan|home|corp|invalid|test|example|onion|arpa)$/i;
const controls = /[\u0000-\u001f\u007f]/u;

export function validMailHostname(host: unknown): host is string {
  return typeof host === 'string' && host.length <= 253 && hostnamePattern.test(host) && !nonPublicSuffix.test(host);
}

type Endpoint = {host: string; port: number};
type Settings = {imap?: Endpoint; smtp?: Endpoint; serverSavesSent?: boolean; imapUser?: string; smtpUser?: string; password?: string; smtpPassword?: string};
function endpoint(protocol: string, input?: Endpoint) {
  const host = typeof input?.host === 'string' ? input.host.trim().toLowerCase() : null;
  const port = input?.port;
  const implicit = protocol === 'imap' ? 993 : 465;
  const upgrade = protocol === 'imap' ? 143 : 587;
  if (!validMailHostname(host) || ![implicit, upgrade].includes(port!)) throw new TypeError('Invalid mail server');
  return { host, port, secure: port === implicit };
}

export function mailConnection(provider: string, input: Settings = {}) {
  if (provider === 'custom') {
    if (input.serverSavesSent !== undefined && typeof input.serverSavesSent !== 'boolean')
      throw new TypeError('Invalid sent-folder setting');
    return { imap: endpoint('imap', input.imap), smtp: endpoint('smtp', input.smtp), serverSavesSent: input.serverSavesSent === true };
  }
  if (!Object.hasOwn(presets, provider)) throw new TypeError('Invalid mail provider');
  const [imap, smtp, port] = presets[provider]!;
  return {
    imap: endpoint('imap', { host: imap, port: 993 }),
    smtp: endpoint('smtp', { host: smtp, port }),
    serverSavesSent: provider === 'gmail',
  };
}

function credential(value: unknown, fallback?: string) {
  if (value === undefined || value === '') value = fallback;
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || controls.test(value))
    throw new TypeError('Invalid login');
  return value;
}

export function mailSettings(provider: string, input: Settings, email: string) {
  // Apple recommends the local part for its own IMAP addresses; SMTP uses the full address.
  const imapLogin = provider === 'icloud' && /@(icloud|me|mac)\.com$/i.test(email) ? email.slice(0, email.lastIndexOf('@')) : email;
  return {
    ...mailConnection(provider, input),
    imapUser: credential(input.imapUser, imapLogin),
    smtpUser: credential(input.smtpUser, email),
    password: credential(input.password),
    smtpPassword: credential(input.smtpPassword, input.password),
  };
}

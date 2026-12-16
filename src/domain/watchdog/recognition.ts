type Message = {
  subject?: unknown; text?: unknown; preview?: unknown; date?: unknown; messageId?: unknown;
  from?: string | readonly { address?: string }[] | null;
};
type Score = [string, number];
export type Recognition = NonNullable<ReturnType<typeof recognizeMail>>;

import { date } from './model';
import { fingerprint } from './store';

const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const cycle = /\b(subscription|membership|assinatura|plano|suscripcion|membresia)\b/;
const dictionaries: Record<string, [RegExp, RegExp]> = {
  renewal:[/renew|renov|prorrog/,/upcoming|automatic|will|pr[oó]xim|sera|fecha|venc|scheduled|next|em breve|prochain/],
  trial:[/trial|avaliacao|experiment|prueba/,/end|expir|termin|vence|finish|final|restan/],
  price_change:[/price|preco|precio|pricing|tarifa|mensalidade/,/chang|increas|reajust|alter|actualiz|cambi|aument|novo|nuevo/],
  payment_failed:[/payment|pagament|pago|charge|cobranc|cobro|card|cartao|tarjeta/,/fail|declin|recus|rechaz|falh|no pudo|no se pudo|unsuccess|pendiente|could not/],
  refund:[/refund|reembols|estorn|devoluc|reintegr/,/issu|receiv|approv|confirm|process|efetu|solicit|emit|abon|aprov|rechaz|refus|recus|credited/],
  cancellation:[/cancel|unsubscrib|dar de baja|rescis/,/confirm|request|solicit|schedul|termin|efetiv|process|subscription|assinatura|suscripcion|auto-renew/],
  receipt:[/receipt|recibo|payment|pagament|pago|comprovante|charge|cobran/,/receiv|paid|confirm|sucess|exitos|efetu|recibid|process|successful|approved|aprov/],
  invoice:[/invoice|fatura|factura|billing statement|nota fiscal/,/due|venc|pay|pag|valor|balance|amount|importe|total/],
  signup:[/subscription|assinatura|suscripcion|membership|membresia/,/thank|welcome|contrat|bem.vind|bienvenid|activated|ativad|activad|confirmad/],
  terms:[/terms|condic|contrat|termos|pol[ií]tic/,/update|chang|alter|atualiz|actualiz|modific|vigencia|effective/],
};
const languages = {
  'pt-BR':/assinatura|renovacao|pagamento|cobranca|reembolso|seu periodo|\bsera\b|\bvoce\b/g,
  en:/subscription|renewal|payment|charge|refund|\byour\b|\bwill\b|\btrial\b/g,
  es:/suscripcion|renovacion|cobro|reembolso|\bpago\b|\bsu\b|\bprueba\b|\bfecha\b|\bnueva\b|\btu\b|\brevisa\b/g,
};
const monthGroups = [
  'january janeiro enero jan','february fevereiro febrero feb','march marco marzo mar',
  'april abril abr apr','may maio mayo','june junho junio jun','july julho julio jul',
  'august agosto ago aug','september setembro septiembre set sep sept','october outubro octubre out oct',
  'november novembro noviembre nov','december dezembro diciembre dec dez dic',
];
const months = new Map(monthGroups.flatMap((group,index) => group.split(' ').map(name => [name,index+1] as const)));
const monthPattern = [...months.keys()].sort((a,b) => b.length-a.length).join('|');
const writtenDate = new RegExp(
  '\\b(?:(\\d{1,2})(?:\\s+de)?\\s+(' + monthPattern + ')(?:\\s+de|,)?\\s+(20\\d{2})'
  + '|(' + monthPattern + ')\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d{2}))\\b','g');
const dateIso = (year: string, month: number | string, day: string) => year+'-'+String(month).padStart(2,'0')+'-'+String(day).padStart(2,'0');
const distinct = (values: string[]) => [...new Set(values)];
function dateCandidates(text: string) {
  const observed = [...text.matchAll(/\b20\d{2}-\d{2}-\d{2}\b/g)].map(match => match[0]);
  for (const match of text.matchAll(writtenDate)) {
    observed.push(match[1]! ? dateIso(match[3]!,months.get(match[2]!)!,match[1]!) : dateIso(match[6]!,months.get(match[4]!)!,match[5]!));
  }
  for (const [,first,second,year] of text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g)) {
    if (+first! > 12 || first === second) observed.push(dateIso(year!,second!,first!));
    else if (+second! > 12) observed.push(dateIso(year!,first!,second!));
  }
  return distinct(observed.filter(value => { try { return Boolean(date(value)); } catch { return false; } })).slice(0,6);
}

const currencyFor: Record<string, string> = {'R$':'BRL','US$':'USD','€':'EUR','£':'GBP','BRL':'BRL','USD':'USD','EUR':'EUR','GBP':'GBP',
  'CAD':'CAD','AUD':'AUD','JPY':'JPY','MXN':'MXN','ARS':'ARS','CLP':'CLP','COP':'COP','CHF':'CHF','PEN':'PEN'};
const currencyPattern = 'R\\$|US\\$|€|£|BRL|USD|EUR|GBP|CAD|AUD|JPY|MXN|ARS|CLP|COP|CHF|PEN';
const numberPattern = '[0-9](?:[0-9.,\\u00a0 ]{0,16}[0-9])?';
const moneyPattern = new RegExp('(?:('+currencyPattern+')\\s*('+numberPattern+')|('+numberPattern+')\\s*('+currencyPattern+'))(?=\\s|$|[.,;:)])','giu');
function asMinor(value: string, currency: string) {
  if (!/^(?:\d+|\d{1,3}(?:[., \u00a0]\d{3})+)(?:[.,]\d{1,2})?$/.test(value)) return null;
  const digits = new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits!;
  const decimal = /[.,]\d{1,2}$/.exec(value);
  if (decimal && decimal[0].length-1 > digits) return null;
  const whole = (decimal ? value.slice(0,decimal.index) : value).replace(/\D/g,'');
  const fraction = (decimal?.[0].slice(1) ?? '').padEnd(digits,'0');
  const minor = Number(whole)*10**digits+Number(fraction);
  return Number.isSafeInteger(minor) && minor <= 1_000_000_000 ? minor : null;
}

function moneyCandidates(text: string) {
  const candidates = new Map<string, { currency: string; minor: number }>();
  for (const [,before,leading,following,after] of text.matchAll(moneyPattern)) {
    const currency = currencyFor[(before ?? after)!.toUpperCase()]!;
    const minor = asMinor(leading ?? following!,currency);
    if (minor != null) candidates.set(currency+':'+minor,{currency,minor});
  }
  return [...candidates.values()].slice(0,6);
}
function senderDomain(from: Message['from']) {
  const address = typeof from === 'string' ? from : from?.[0]?.address;
  const domain = /@([a-z0-9-]+(?:\.[a-z0-9-]+)+)>?$/i.exec(String(address ?? ''))?.[1]?.toLowerCase() ?? null;
  return domain?.length! <= 253 ? domain : null;
}
export function recognizeMail(message: Message) {
  const subject = String(message.subject ?? '').slice(0,500);
  const body = String(message.text ?? message.preview ?? '').slice(0,8000);
  const title = normalize(subject);
  const full = normalize(subject+'\n'+body);
  const signals = Object.entries(dictionaries).map<Score>(([kind,[entity,action]]) => {
    if (!entity.test(full)) return [kind,0];
    const score = (entity.test(title) ? 3 : 1) + (action.test(title) ? 3 : action.test(full) ? 2 : 0)
      + (cycle.test(full) && ['renewal','trial','signup','terms'].includes(kind) ? 1 : 0);
    return [kind,score];
  }).filter(([,score]) => score >= 4).sort((a,b) => b[1]-a[1]);
  if (!signals.length) return null;
  const [[kind,score]] = signals as [Score, ...Score[]];
  const candidates = signals.filter(([,weight]) => weight >= score-1).map(([name]) => name);
  const dates = dateCandidates(full);
  const amounts = moneyCandidates(subject+'\n'+body);
  const domain = senderDomain(message.from);
  const language = Object.entries(languages).map<Score>(([locale,words]) => [locale,[...full.matchAll(words)].length])
    .sort((a,b) => b[1]-a[1]);
  return {
    kind,candidates,language:language[0]![1] > language[1]![1] ? language[0]![0] : null, senderDomain:domain,
    dates, amounts, confidence:Math.min(85,30+score*7-(candidates.length-1)*8-(domain ? 0 : 8)),
    ambiguity:candidates.length > 1 || dates.length > 1 || amounts.length > 1,
    receivedAt:typeof message.date === 'string' && Number.isFinite(Date.parse(message.date))
      ? new Date(message.date).toISOString() : null,
  };
}
export async function mailEvidence(message: Message) {
  const data = recognizeMail(message);
  if (!data) return null;
  const messageId = typeof message.messageId === 'string' ? message.messageId.trim().slice(0,512) : '';
  const comparison = [data.senderDomain,normalize(message.subject).slice(0,500),
    normalize(message.text ?? message.preview).replace(/\s+/g,' ').slice(0,8000)];
  const contentKey = await fingerprint(comparison);
  return { id:messageId ? await fingerprint([data.senderDomain,messageId]) : contentKey, contentKey, data };
}

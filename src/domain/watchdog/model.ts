type AmountInput = { minor?: unknown; currency?: unknown; fx?: Record<string, unknown> | null };
type Input = Record<string, unknown> & { amount?: AmountInput | null; receivedAmount?: AmountInput | null };
export type Subscription = ReturnType<typeof subscription>;
export type Money = NonNullable<Subscription['amount']>;
export type Preferences = ReturnType<typeof settings>;

export const defaultSettings = Object.freeze({
  timeZone:'America/Campo_Grande', offsets:[30,15,7,3,1,0], retentionDays:365, digest:'off',priorityEmail:null,
});
export const subscriptionStates = [
  'active','trial','renewal_soon','cancellation_requested','renewal_disabled','cancelled','expired','unexpected_charge','awaiting_confirmation',
] as const;
export const caseStates = ['recorded','requested','awaiting_response','approved','refused','received','closed'] as const;
const supportedCurrencies = new Set(Intl.supportedValuesOf('currency'));
const dayMs = 86_400_000;

export function object<T>(value: T) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('invalid_object');
  return value;
}
export function fields<T>(value: T, keys: readonly string[]): T {
  if (Object.keys(object(value)).some(key => !keys.includes(key))) throw new TypeError('unknown_field');
  return value;
}
function containsPaymentSecret(value: string) {
  if (/\b(?:cvv2?|cvc2?|security code|codigo de seguranca|bank password|senha bancaria)\s*[:=]\s*\S+/i
    .test(value.normalize('NFD').replace(/\p{Diacritic}/gu,''))) return true;
  for (const candidate of value.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    const digits = candidate[0].replace(/\D/g,'');
    if (/^(\d)\1+$/.test(digits)) continue;
    let sum = 0;
    for (let i = digits.length-1;i >= 0;i--) {
      const digit = Number(digits[i])*((digits.length-i)%2 ? 1 : 2);
      sum += digit > 9 ? digit-9 : digit;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}
export function string(value: unknown, limit: number, required: true): string;
export function string(value: unknown, limit: number, required?: boolean): string | null;
export function string(value: unknown, limit: number, required = false) {
  if (value == null || value === '') {
    if (required) throw new TypeError('required_field');
    return null;
  }
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())
      || containsPaymentSecret(value) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw new TypeError('invalid_text');
  return value.trim() || null;
}
export function integer(value: unknown, low: number, high: number) {
  if (!Number.isSafeInteger(value) || (value as number) < low || (value as number) > high) throw new TypeError('invalid_integer');
  return value as number;
}
export function choice<const T extends readonly string[]>(value: unknown, options: T): T[number] {
  if (!options.includes(value as string)) throw new TypeError('invalid_choice');
  return value as T[number];
}
export function date(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^(19\d{2}|2\d{3})-\d{2}-\d{2}$/.test(value)) throw new TypeError('invalid_date');
  const parsed = new Date(value);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0,10) !== value) throw new TypeError('invalid_date');
  return value;
}
export function instant(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) throw new TypeError('invalid_instant');
  date(value.slice(0,10));
  const parsed = new Date(value);
  if (!Number.isFinite(+parsed)) throw new TypeError('invalid_instant');
  return parsed.toISOString();
}
function https(value: unknown) {
  const input = string(value, 1000);
  if (!input) return null;
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password
      || [...url.searchParams.keys()].some(key => /(?:access[_-]?token|password|credential|secret|bearer|api[_-]?key)/i.test(key))) throw new TypeError('invalid_url');
  return url.href;
}
function money(value: AmountInput | null | undefined, required = false) {
  if (value == null) {
    if (required) throw new TypeError('amount_required');
    return null;
  }
  fields(value, ['minor','currency','fx']);
  const minor = integer(value.minor,0,1_000_000_000);
  if (!supportedCurrencies.has(value.currency as string)) throw new TypeError('invalid_currency');
  let fx = null;
  if (value.fx != null) {
    fields(value.fx,['brlMinor','source','date']);
    if (value.currency === 'BRL' || !value.fx.date) throw new TypeError('invalid_conversion');
    fx = { brlMinor:integer(value.fx.brlMinor,0,1_000_000_000), source:string(value.fx.source,120,true), date:date(value.fx.date) };
  }
  return { minor, currency:value.currency as string, fx };
}
function offsets(value: unknown) {
  if (!Array.isArray(value) || value.length > 12) throw new TypeError('invalid_offsets');
  return [...new Set(value.map(day => integer(day,0,365)))].sort((a,b) => b-a);
}
function textList(value: unknown, limit: number) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 15) throw new TypeError('invalid_list');
  return value.map(item => string(item,limit,true));
}
function references(value: unknown) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 10) throw new TypeError('invalid_references');
  return value.map(item => {
    fields(item,['label','url']);
    const url = https(item.url);
    if (!url) throw new TypeError('invalid_url');
    return { label:string(item.label,160,true), url };
  });
}
function logoImage(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 16_500) throw new TypeError('invalid_logo');
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new TypeError('invalid_logo');
  const bytes = atob(match[2]!);
  if (bytes.length > 12_288 || btoa(bytes) !== match[2] || (match[1] === 'png'
      ? !bytes.startsWith('\x89PNG\r\n\x1a\n') : !bytes.startsWith('\xff\xd8\xff'))) throw new TypeError('invalid_logo');
  return value;
}
export function subscription(input: Input) {
  fields(input, [
    'name','logo','logoImage','category','plan','provider','email','amount','intervalUnit','intervalCount','anchorDay',
    'startedOn','nextRenewalOn','trialEndOn','autoRenew','paymentLast4','managementUrl','cancellationUrl',
    'source','confidence','notes','documents','status','accessEndsOn','intent','offsets',
  ]);
  const intervalUnit = input.intervalUnit == null ? null : choice(input.intervalUnit,['days','months']);
  if ((intervalUnit == null) !== (input.intervalCount == null)) throw new TypeError('invalid_interval');
  const status = choice(input.status ?? 'awaiting_confirmation', subscriptionStates);
  if (input.autoRenew != null && typeof input.autoRenew !== 'boolean') throw new TypeError('invalid_auto_renew');
  if (input.autoRenew === true && ['renewal_disabled','cancelled','expired'].includes(status)) throw new TypeError('renewal_status_conflict');
  const paymentLast4 = string(input.paymentLast4,4);
  if (paymentLast4 && !/^\d{4}$/.test(paymentLast4)) throw new TypeError('invalid_payment_mask');
  const email = string(input.email,254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TypeError('invalid_email');
  return {
    name:string(input.name,120,true), logo:string(input.logo,12), logoImage:logoImage(input.logoImage), category:string(input.category,80),
    plan:string(input.plan,100), provider:string(input.provider,120), email, amount:money(input.amount),
    intervalUnit, intervalCount:intervalUnit && integer(input.intervalCount,1,intervalUnit === 'months' ? 120 : 3650),
    anchorDay:input.anchorDay == null ? null : integer(input.anchorDay,1,31),
    startedOn:date(input.startedOn), nextRenewalOn:date(input.nextRenewalOn), trialEndOn:date(input.trialEndOn),
    autoRenew:input.autoRenew ?? null, paymentLast4, managementUrl:https(input.managementUrl),
    cancellationUrl:https(input.cancellationUrl), source:string(input.source,180) ?? 'manual',
    confidence:input.confidence == null ? null : integer(input.confidence,0,100),
    notes:string(input.notes,3000), documents:references(input.documents), status, accessEndsOn:date(input.accessEndsOn),
    intent:choice(input.intent ?? 'undecided',['undecided','keep','cancel']), offsets:input.offsets == null ? null : offsets(input.offsets),
  };
}
export function dispute(input: Input) {
  fields(input, [
    'kind','status','amount','chargedAt','reason','notifiedOn','contactedAt','deadlineOn','references',
    'communications','documents','request','response','receivedAmount','receivedAt',
  ]);
  const kind = choice(input.kind,['refund','cancellation','dispute']);
  const status = choice(input.status ?? 'recorded',caseStates);
  const amount = money(input.amount);
  const receivedAmount = money(input.receivedAmount);
  const receivedAt = instant(input.receivedAt);
  if (status === 'received') {
    if (kind === 'cancellation' || !receivedAmount?.minor || !receivedAt || !amount ||
        (receivedAmount.currency === amount.currency && receivedAmount.minor > amount.minor)) throw new TypeError('invalid_receipt');
  } else if (receivedAmount || receivedAt) throw new TypeError('receipt_requires_confirmation');
  return {
    kind,status,amount,chargedAt:instant(input.chargedAt),reason:string(input.reason,2000),notifiedOn:date(input.notifiedOn),
    contactedAt:instant(input.contactedAt),deadlineOn:date(input.deadlineOn),references:textList(input.references,150),
    communications:textList(input.communications,1500),documents:references(input.documents),
    request:string(input.request,4000),response:string(input.response,4000),receivedAmount,receivedAt,
  };
}
export function transaction(input: Input) {
  fields(input,['kind','amount','occurredAt','notes','documents']);
  return {
    kind:choice(input.kind,['charge','unexpected_charge','price_change','avoided_charge']),
    amount:money(input.amount,true),
    occurredAt:typeof input.occurredAt === 'string' && input.occurredAt.length === 10
      ? date(input.occurredAt) : instant(input.occurredAt),
    notes:string(input.notes,1500),documents:references(input.documents),
  };
}
export function settings(input: Input) {
  fields(input,['timeZone','offsets','retentionDays','digest','priorityEmail']);
  const zone = string(input.timeZone,100,true);
  if (!/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(zone)) throw new TypeError('invalid_time_zone');
  let timeZone;
  try { timeZone = new Intl.DateTimeFormat('en', {timeZone:zone}).resolvedOptions().timeZone; }
  catch { throw new TypeError('invalid_time_zone'); }
  const priorityEmail = string(input.priorityEmail,254)?.toLowerCase() ?? null;
  if (priorityEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(priorityEmail)) throw new TypeError('invalid_priority_email');
  return {timeZone,offsets:offsets(input.offsets),retentionDays:integer(input.retentionDays,30,3650),
    digest:choice(input.digest ?? 'off',['off','daily','weekly']),priorityEmail};
}

const formatters = new Map<string, Intl.DateTimeFormat>();
export function localDay(now: Date, timeZone: string) {
  if (!formatters.has(timeZone)) {
    if (formatters.size >= 128) formatters.clear();
    formatters.set(timeZone,new Intl.DateTimeFormat('en',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}));
  }
  const fields = Object.fromEntries(formatters.get(timeZone)!.formatToParts(now).map(({type,value}) => [type,value]));
  return [fields.year,fields.month,fields.day].join('-');
}
export function daysBetween(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / dayMs;
}
export function addDays(on: string, days: number) {
  return new Date(Date.parse(on) + days * dayMs).toISOString().slice(0,10);
}
export function renewalAt(item: Subscription, cycle: number) {
  const first = item.nextRenewalOn;
  if (!first || cycle === 0) return first;
  if (!item.intervalCount) return null;
  if (item.intervalUnit === 'days') return addDays(first,cycle * item.intervalCount);
  const [year, month, day] = first.split('-').map(Number);
  const start = new Date(Date.UTC(year!, month! - 1 + cycle * item.intervalCount, 1));
  const last = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  start.setUTCDate(Math.min(item.anchorDay ?? day!,last));
  return start.toISOString().slice(0,10);
}
export function nextCycle(item: Subscription, today: string) {
  const first = item.nextRenewalOn;
  if (!first) return null;
  if (first >= today) return 0;
  if (item.autoRenew !== true || !item.intervalCount) return null;
  if (item.intervalUnit === 'days') return Math.ceil(daysBetween(first,today) / item.intervalCount);
  const [year,month] = today.split('-').map(Number);
  const [baseYear,baseMonth] = first.split('-').map(Number);
  const estimate = Math.max(0,Math.floor(((year!-baseYear!)*12 + month!-baseMonth!) / item.intervalCount));
  return renewalAt(item,estimate)! < today ? estimate+1 : estimate;
}
export function canRenew(item: Subscription) {
  return item.autoRenew !== false && !['cancelled','expired','renewal_disabled'].includes(item.status);
}

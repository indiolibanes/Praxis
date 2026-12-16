import type { Subscription, Money, Claim } from '../ui/WatchPanels';
import { draftTemplates } from '../src/domain/watchdog/templates';
import { label, lang } from './watchdog-copy';
function currencyDigits(currency: string) {
  return new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits!;
}
export function formatMoney(amount?: Pick<Money,'minor'|'currency'> | null) {
  if (!amount) return label('unknown');
  return new Intl.NumberFormat(lang,{style:'currency',currency:amount.currency})
    .format(amount.minor / 10**currencyDigits(amount.currency));
}
const lineValues = (form: FormData,key: string) => (form.get(key) as string ?? '').split('\n').map(line => line.trim()).filter(Boolean);
const formValue = (form: FormData,key: string) => (form.get(key) as string | null)?.trim() || null;
const numberValue = (form: FormData,key: string) => formValue(form,key) == null ? null : Number(form.get(key));
const linkValues = (form: FormData,existing?: Subscription['documents']) => lineValues(form,'documents').map(url => existing?.find(link => link.url === url) ?? {label:url.slice(0,160),url});
function minorValue(value: string,currency: string) {
  if (!/^\d{1,10}(?:[.,]\d{1,3})?$/.test(value)) throw new TypeError('invalid_amount');
  const [whole, fraction = ''] = value.replace(',','.').split('.');
  const digits = currencyDigits(currency);
  if (fraction.length > digits) throw new TypeError('invalid_amount_precision');
  return Number(whole)*10**digits + Number(fraction.padEnd(digits,'0'));
}
function readMoney(form: FormData,prefix = '',existing: Money | null = null) {
  const value = formValue(form,prefix+'amount');
  if (value == null) return null;
  const currency = formValue(form,prefix+'currency')?.toUpperCase()!;
  const minor = minorValue(value,currency);
  const brl = formValue(form,prefix+'brl');
  const fx = brl != null ? {brlMinor:minorValue(brl,'BRL'),source:formValue(form,prefix+'fxSource'),date:formValue(form,prefix+'fxDate')}
    : !form.has(prefix+'brl') && existing?.minor === minor && existing.currency === currency ? existing.fx : null;
  return {minor,currency,fx};
}
function readOffsets(form: FormData) {
  return (formValue(form,'offsets') ?? '').split(',').map(value => value.trim()).filter(Boolean).map(value => Number(value));
}

export async function readSubscription(form: FormData, existing?: Subscription) {
  const data = Object.fromEntries([
    'name','status','nextRenewalOn','trialEndOn','intent','intervalUnit','logo','category','plan','provider','email',
    'startedOn','accessEndsOn','paymentLast4','managementUrl','cancellationUrl','source','notes',
  ].map(key => [key,formValue(form,key)]));
  let logoImage = form.has('removeLogo') ? null : existing?.logoImage ?? null;
  const file = form.get('logoImage') as File | null;
  if (file?.size) {
    if (file.size > 12_288 || !['image/png','image/jpeg'].includes(file.type)) throw new TypeError('invalid_logo');
    logoImage = 'data:'+file.type+';base64,'+btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));
  }
  const amount = readMoney(form);
  return {
    ...data,amount,logoImage,autoRenew:formValue(form,'autoRenew') == null ? null : form.get('autoRenew') === 'true',
    intervalCount:numberValue(form,'intervalCount'),anchorDay:numberValue(form,'anchorDay'),
    confidence:numberValue(form,'confidence'),documents:linkValues(form,existing?.documents),
    offsets:formValue(form,'offsets') == null ? existing?.offsets?.length === 0 ? [] : null : readOffsets(form),
  };
}

export function fillDraft(form: HTMLFormElement, items: Subscription[], item?: Claim) {
  const values = new FormData(form);
  const [title,body] = draftTemplates[values.get('templateLanguage') as 'pt-BR'|'en']![values.get('template') as string]!;
  const variables: Record<string,string | undefined | null> = {
    service:items.find(record => record.id === (item?.subscription_id ?? values.get('subscriptionId')))?.name,
    amount:formValue(values,'amount') ? formatMoney(readMoney(values)) : null,
    date:formValue(values,'chargedAt'),
    reason:formValue(values,'reason'),
    reference:lineValues(values,'references')[0],
  };
  (form.elements as HTMLFormControlsCollection & {request: HTMLTextAreaElement}).request.value = `${title}\n\n${body.replace(/\{(\w+)\}/g,(_,key) => variables[key] ?? `[${key}]`)}`;
  (form.elements as HTMLFormControlsCollection & {request: HTMLTextAreaElement}).request.focus();
}
export function readCase(form: FormData,item?: Claim) {
  const data = Object.fromEntries([
    'status','chargedAt','notifiedOn','contactedAt','deadlineOn','reason','request','response','receivedAt',
  ].map(key => [key,formValue(form,key)]));
  return {
    ...data,kind:item?.kind ?? formValue(form,'kind'), amount:readMoney(form,'',item?.amount),
    receivedAmount:readMoney(form,'received',item?.receivedAmount), references:lineValues(form,'references'),
    communications:lineValues(form,'communications'), documents:linkValues(form,item?.documents),
  };
}
export function readLedger(form: FormData) {
  return { kind:formValue(form,'kind'),amount:readMoney(form),occurredAt:formValue(form,'occurredAt'),
    notes:formValue(form,'notes'),documents:linkValues(form) };
}
export function readSettings(form: FormData) {
  return {timeZone:formValue(form,'timeZone'),offsets:readOffsets(form),retentionDays:numberValue(form,'retentionDays'),
    digest:formValue(form,'digest'),priorityEmail:formValue(form,'priorityEmail')};
}

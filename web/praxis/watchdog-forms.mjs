import { caseStates, subscriptionStates } from '../../src/watchdog/model.mjs';
import { draftTemplates } from '../../src/watchdog/templates.mjs';
import { label, lang } from './watchdog-copy.mjs';

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[char]);
const field = (caption, html) => `<label><span>${label(caption)}</span>${html}</label>`;
const input = (name, caption, value, type = 'text', attrs = '') =>
  field(caption,`<input name="${name}" type="${type}" value="${escape(value)}" ${attrs}>`);
const text = (name, caption, value, attrs = '') =>
  field(caption,`<textarea name="${name}" rows="3" ${attrs}>${escape(value)}</textarea>`);
const options = (names, value) => names.map(([id,key]) =>
  `<option value="${escape(id)}"${(value ?? '') === id ? ' selected' : ''}>${escape(label(key))}</option>`).join('');
const select = (name, caption, names, value, attrs = '') =>
  field(caption,`<select name="${name}" ${attrs}>${options(names,value)}</select>`);
const values = keys => keys.map(key => [key,key]);
const date = (name, caption, value) => input(name,caption,value,'date');
const timestamp = (name,caption,value) => input(name,caption,value,'text',`placeholder="${label('timestampHint')}" maxlength="29"`);
const detail = html => `<details class="watch-detail"><summary>${label('details')}</summary><div class="watch-fields">${html}</div></details>`;
const defaultCurrency = 'BRL';

function currencyDigits(currency) {
  return new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits;
}
export function formatMoney(amount) {
  if (!amount) return label('unknown');
  return new Intl.NumberFormat(lang,{style:'currency',currency:amount.currency})
    .format(amount.minor / 10**currencyDigits(amount.currency));
}
function amounts(value, caption = 'amount', prefix = '') {
  const currency = value?.currency ?? defaultCurrency;
  return input(prefix+'amount',caption,value ? value.minor / 10**currencyDigits(currency) : null,'text','inputmode="decimal" maxlength="16"')
    + input(prefix+'currency','currency',currency,'text','pattern="[A-Za-z]{3}" maxlength="3"');
}
const linkText = value => (value ?? []).map(item => item.url).join('\n');
const lineValues = (form,key) => (form.get(key) ?? '').split('\n').map(line => line.trim()).filter(Boolean);
const formValue = (form,key) => form.get(key)?.trim() || null;
const numberValue = (form,key) => formValue(form,key) == null ? null : Number(form.get(key));
const linkValues = (form,existing) => lineValues(form,'documents').map(url => existing?.find(link => link.url === url) ?? {label:url.slice(0,160),url});
function minorValue(value,currency) {
  if (!/^\d{1,10}(?:[.,]\d{1,3})?$/.test(value)) throw new TypeError('invalid_amount');
  const [whole, fraction = ''] = value.replace(',','.').split('.');
  const digits = currencyDigits(currency);
  if (fraction.length > digits) throw new TypeError('invalid_amount_precision');
  return Number(whole)*10**digits + Number(fraction.padEnd(digits,'0'));
}
function conversionFields(value,prefix = '') {
  return input(prefix+'brl','brl',value?.fx ? value.fx.brlMinor / 100 : null,'text','inputmode="decimal"')
    + date(prefix+'fxDate','fxDate',value?.fx?.date)
    + input(prefix+'fxSource','fxSource',value?.fx?.source);
}
function readMoney(form,prefix = '',existing = null) {
  const value = formValue(form,prefix+'amount');
  if (value == null) return null;
  const currency = formValue(form,prefix+'currency')?.toUpperCase();
  const minor = minorValue(value,currency);
  const brl = formValue(form,prefix+'brl');
  const fx = brl != null ? {brlMinor:minorValue(brl,'BRL'),source:formValue(form,prefix+'fxSource'),date:formValue(form,prefix+'fxDate')}
    : !form.has(prefix+'brl') && existing?.minor === minor && existing.currency === currency ? existing.fx : null;
  return {minor,currency,fx};
}
function readOffsets(form) {
  return (formValue(form,'offsets') ?? '').split(',').map(value => value.trim()).filter(Boolean).map(value => Number(value));
}

export function subscriptionFields(item = {}) {
  return `<div class="watch-fields">
    ${input('name','name',item.name,'text','required maxlength="120"')}
    ${select('status','status',values(subscriptionStates),item.status ?? 'awaiting_confirmation')}
    ${amounts(item.amount)}
    ${date('nextRenewalOn','nextRenewal',item.nextRenewalOn)}
    ${date('trialEndOn','trialEnd',item.trialEndOn)}
    ${select('autoRenew','autoRenew',[['','unknown'],['true','yes'],['false','no']],item.autoRenew == null ? '' : String(item.autoRenew))}
    ${select('intent','intent',values(['undecided','keep','cancel']),item.intent)}
    ${select('intervalUnit','interval',[['','unknown'],['months','monthUnit'],['days','dayUnit']],item.intervalUnit)}
    ${input('intervalCount','intervalCount',item.intervalCount,'number','min="1" max="3650"')}
    </div>${detail(
      input('logo','logo',item.logo,'text','maxlength="12"') + input('category','category',item.category)
      + input('plan','plan',item.plan) + input('provider','provider',item.provider) + input('email','email',item.email,'email')
      + date('startedOn','start',item.startedOn) + date('accessEndsOn','accessEnd',item.accessEndsOn)
      + input('anchorDay','anchor',item.anchorDay,'number','min="1" max="31"')
      + input('paymentLast4','last4',item.paymentLast4,'text','inputmode="numeric" pattern="[0-9]{4}" maxlength="4"')
      + input('managementUrl','manageUrl',item.managementUrl,'url') + input('cancellationUrl','cancelUrl',item.cancellationUrl,'url')
      + input('source','source',item.source) + input('confidence','confidence',item.confidence,'number','min="0" max="100"')
      + conversionFields(item.amount)
      + field('logoUpload','<input type="file" name="logoImage" accept="image/png,image/jpeg">')
      + (item.logoImage ? field('logoRemove','<input type="checkbox" name="removeLogo" value="true">') : '')
      + input('offsets','offsets',item.offsets?.join(', '),'text',`placeholder="${label('offsetsHint')}"`)
      + text('notes','notes',item.notes,'maxlength="3000"')
      + text('documents','links',linkText(item.documents),`placeholder="${label('linksHint')}"`)
    )}`;
}
export async function readSubscription(form, existing) {
  const data = Object.fromEntries([
    'name','status','nextRenewalOn','trialEndOn','intent','intervalUnit','logo','category','plan','provider','email',
    'startedOn','accessEndsOn','paymentLast4','managementUrl','cancellationUrl','source','notes',
  ].map(key => [key,formValue(form,key)]));
  let logoImage = form.has('removeLogo') ? null : existing?.logoImage ?? null;
  const file = form.get('logoImage');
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

export function caseFields(items, item = {}) {
  const drafts = draftTemplates[lang] ?? draftTemplates.en;
  const templateOptions = Object.entries(drafts).map(([key,[title]]) => [key,title]);
  return `<div class="watch-fields">
    ${select('subscriptionId','name',items.map(record => [record.id,record.name]),item.subscription_id,item.id ? 'disabled' : 'required')}
    ${select('kind','kind',values(['refund','cancellation','dispute']),item.kind ?? 'refund',item.id ? 'disabled' : '')}
    ${select('status','status',values(caseStates),item.status ?? 'recorded')}
    ${amounts(item.amount)}
    ${timestamp('chargedAt','chargedAt',item.chargedAt)}
    ${date('notifiedOn','notifiedOn',item.notifiedOn)}
    ${timestamp('contactedAt','contactedAt',item.contactedAt)}
    ${date('deadlineOn','deadline',item.deadlineOn)}
    ${text('reason','reason',item.reason,'maxlength="2000"')}
    </div>${detail(
      text('references','references',item.references?.join('\n'))
      + text('communications','communications',item.communications?.join('\n'))
      + text('documents','links',linkText(item.documents),`placeholder="${label('linksHint')}"`)
      + text('response','response',item.response,'maxlength="4000"')
      + conversionFields(item.amount)
      + amounts(item.receivedAmount,'receivedAmount','received') + conversionFields(item.receivedAmount,'received')
      + timestamp('receivedAt','receivedAt',item.receivedAt)
    )}
    <div class="watch-draft watch-fields">
      ${select('templateLanguage','templates',[['pt-BR','Português'],['en','English']],lang === 'pt-BR' ? 'pt-BR' : 'en')}
      ${select('template','templates',templateOptions,'refund')}
      <button type="button" class="praxis-button" data-dialog-action="draft">${label('draft')}</button>
    </div>
    ${text('request','request',item.request,'maxlength="4000"')}`;
}
export function draftOptions(selectElement, language) {
  const selected = selectElement.value;
  selectElement.replaceChildren(...Object.entries(draftTemplates[language]).map(([key,[title]]) => new Option(title,key)));
  selectElement.value = selected;
}
export function fillDraft(form, items, item) {
  const values = new FormData(form);
  const [title,body] = draftTemplates[values.get('templateLanguage')][values.get('template')];
  const variables = {
    service:items.find(record => record.id === (item?.subscription_id ?? values.get('subscriptionId')))?.name,
    amount:formValue(values,'amount') ? formatMoney(readMoney(values)) : null,
    date:formValue(values,'chargedAt'),
    reason:formValue(values,'reason'),
    reference:lineValues(values,'references')[0],
  };
  form.elements.request.value = `${title}\n\n${body.replace(/\{(\w+)\}/g,(_,key) => variables[key] ?? `[${key}]`)}`;
  form.elements.request.focus();
}
export function readCase(form,item) {
  const data = Object.fromEntries([
    'status','chargedAt','notifiedOn','contactedAt','deadlineOn','reason','request','response','receivedAt',
  ].map(key => [key,formValue(form,key)]));
  return {
    ...data,kind:item?.kind ?? formValue(form,'kind'), amount:readMoney(form,'',item?.amount),
    receivedAmount:readMoney(form,'received',item?.receivedAmount), references:lineValues(form,'references'),
    communications:lineValues(form,'communications'), documents:linkValues(form,item?.documents),
  };
}
export function ledgerFields() {
  return `<div class="watch-fields">${select('kind','kind',values(['charge','unexpected_charge','price_change','avoided_charge']),'charge')}
    ${amounts(null)}${date('occurredAt','occurredAt',null)}
    ${text('notes','notes',null,'maxlength="1500"')}${text('documents','links',null,`placeholder="${label('linksHint')}"`)}</div>${detail(conversionFields(null))}`;
}
export function readLedger(form) {
  return { kind:formValue(form,'kind'),amount:readMoney(form),occurredAt:formValue(form,'occurredAt'),
    notes:formValue(form,'notes'),documents:linkValues(form) };
}
export function settingsFields(prefs) {
  return `<div class="watch-fields">
    ${input('timeZone','zone',prefs.timeZone,'text','required maxlength="100"')}
    ${input('offsets','offsets',prefs.offsets.join(', '),'text',`placeholder="${label('offsetsHint')}"`)}
    ${input('retentionDays','retention',prefs.retentionDays,'number','required min="30" max="3650"')}
    ${select('digest','digest',values(['off','daily','weekly']),prefs.digest ?? 'off')}
    ${input('priorityEmail','priorityEmail',prefs.priorityEmail,'email',`placeholder="${label('priorityHint')}" maxlength="254"`)}
  </div>`;
}
export function readSettings(form) {
  return {timeZone:formValue(form,'timeZone'),offsets:readOffsets(form),retentionDays:numberValue(form,'retentionDays'),
    digest:formValue(form,'digest'),priorityEmail:formValue(form,'priorityEmail')};
}

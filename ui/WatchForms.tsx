import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { caseStates, subscriptionStates } from '../src/watchdog/model.mjs';
import { draftTemplates } from '../src/watchdog/templates.mjs';
import { label, lang } from '../web/praxis/watchdog-copy.mjs';
import { formatMoney } from '../web/praxis/watchdog-forms.mjs';
import { action, dateText, type Claim, type Money, type Subscription, type WatchData } from './WatchPanels';

type Attributes = InputHTMLAttributes<HTMLInputElement>;
function field(caption: string, child: ReactNode) {
  return <label><span>{label(caption)}</span>{child}</label>;
}
function input(name: string, caption: string, value?: string | number | null, attrs: Attributes = {}) {
  return field(caption, <input name={name} type="text" defaultValue={value ?? ''} {...attrs} />);
}
function text(name: string, caption: string, value?: string, maxLength?: number, placeholder?: string) {
  return field(caption, <textarea name={name} rows={3} maxLength={maxLength} placeholder={placeholder} defaultValue={value ?? ''} />);
}
function select(name: string, caption: string, options: [string, string][], value?: string, disabled = false, required = false) {
  return field(caption, <select name={name} disabled={disabled} required={required} defaultValue={value ?? ''}>
    {options.map(([id, key]) => <option key={id} value={id}>{label(key)}</option>)}</select>);
}
const values = (keys: string[]) => keys.map((key): [string, string] => [key, key]);
const date = (name: string, caption: string, value?: string) => input(name, caption, value, { type: 'date' });
const timestamp = (name: string, value?: string) => input(name, name, value, { placeholder: label('timestampHint'), maxLength: 29 });
const links = (item?: Partial<Claim | Subscription>) => text('documents', 'links',
  item?.documents?.map(doc => doc.url).join('\n'), undefined, label('linksHint'));
const offsets = (list?: number[]) => input('offsets', 'offsets', list?.join(', '), { placeholder: label('offsetsHint') });
function amounts(value?: Money, prefix = '') {
  const currency = value?.currency ?? 'BRL';
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits!;
  return <>
    {input(prefix + 'amount', prefix ? 'receivedAmount' : 'amount', value ? value.minor / 10 ** digits : null,
      { inputMode: 'decimal', maxLength: 16 })}
    {input(prefix + 'currency', 'currency', currency, { pattern: '[A-Za-z]{3}', maxLength: 3 })}
  </>;
}
function conversion(value?: Money, prefix = '') {
  return <>
    {input(prefix + 'brl', 'brl', value?.fx ? value.fx.brlMinor / 100 : null, { inputMode: 'decimal' })}
    {date(prefix + 'fxDate', 'fxDate', value?.fx?.date)}
    {input(prefix + 'fxSource', 'fxSource', value?.fx?.source)}
  </>;
}
function Details({ children }: { children: ReactNode }) {
  return <details className="watch-detail"><summary>{label('details')}</summary><div className="watch-fields">{children}</div></details>;
}
export function settingsFields(prefs: WatchData['settings']) {
  return <div className="watch-fields">
    {input('timeZone', 'zone', prefs.timeZone, { required: true, maxLength: 100 })}
    {offsets(prefs.offsets)}
    {input('retentionDays', 'retention', prefs.retentionDays, { type: 'number', required: true, min: 30, max: 3650 })}
    {select('digest', 'digest', values(['off', 'daily', 'weekly']), prefs.digest ?? 'off')}
    {input('priorityEmail', 'priorityEmail', prefs.priorityEmail, { type: 'email', placeholder: label('priorityHint'), maxLength: 254 })}
  </div>;
}
type Service = Partial<Subscription> & {
  nextRenewalOn?: string; autoRenew?: boolean; intervalUnit?: string; intervalCount?: number; startedOn?: string;
  anchorDay?: number; paymentLast4?: string; source?: string; confidence?: number; offsets?: number[];
};
function serviceFields(item: Service) {
  return <><div className="watch-fields">
    {input('name', 'name', item.name, { required: true, maxLength: 120 })}
    {select('status', 'status', values(subscriptionStates), item.status ?? 'awaiting_confirmation')}
    {amounts(item.amount)}
    {date('nextRenewalOn', 'nextRenewal', item.nextRenewalOn)}
    {date('trialEndOn', 'trialEnd', item.trialEndOn)}
    {select('autoRenew', 'autoRenew', [['', 'unknown'], ['true', 'yes'], ['false', 'no']], item.autoRenew == null ? '' : String(item.autoRenew))}
    {select('intent', 'intent', values(['undecided', 'keep', 'cancel']), item.intent)}
    {select('intervalUnit', 'interval', [['', 'unknown'], ['months', 'monthUnit'], ['days', 'dayUnit']], item.intervalUnit)}
    {input('intervalCount', 'intervalCount', item.intervalCount, { type: 'number', min: 1, max: 3650 })}
  </div><Details>
    {input('logo', 'logo', item.logo, { maxLength: 12 })}
    {input('category', 'category', item.category)}{input('plan', 'plan', item.plan)}{input('provider', 'provider', item.provider)}
    {input('email', 'email', item.email, { type: 'email' })}
    {date('startedOn', 'start', item.startedOn)}{date('accessEndsOn', 'accessEnd', item.accessEndsOn)}
    {input('anchorDay', 'anchor', item.anchorDay, { type: 'number', min: 1, max: 31 })}
    {input('paymentLast4', 'last4', item.paymentLast4, { inputMode: 'numeric', pattern: '[0-9]{4}', maxLength: 4 })}
    {input('managementUrl', 'manageUrl', item.managementUrl, { type: 'url' })}
    {input('cancellationUrl', 'cancelUrl', item.cancellationUrl, { type: 'url' })}
    {input('source', 'source', item.source)}
    {input('confidence', 'confidence', item.confidence, { type: 'number', min: 0, max: 100 })}
    {conversion(item.amount)}
    {field('logoUpload', <input type="file" name="logoImage" accept="image/png,image/jpeg" />)}
    {item.logoImage && field('logoRemove', <input type="checkbox" name="removeLogo" value="true" />)}
    {offsets(item.offsets)}{text('notes', 'notes', item.notes, 3000)}{links(item)}
  </Details></>;
}
type CaseFields = Partial<Claim> & {
  chargedAt?: string; notifiedOn?: string; contactedAt?: string; reason?: string; references?: string[];
  communications?: string[]; response?: string; receivedAt?: string; request?: string;
};
function Templates() {
  const [language, setLanguage] = useState<'pt-BR' | 'en'>(lang === 'pt-BR' ? 'pt-BR' : 'en');
  const options = Object.entries(draftTemplates[language]).map(([key, titles]): [string, string] => [key, titles[0]!]);
  return <div className="watch-draft watch-fields">
    {field('templates', <select name="templateLanguage" value={language} onChange={event =>
      setLanguage(event.target.value === 'pt-BR' ? 'pt-BR' : 'en')}>
      <option value="pt-BR">Português</option><option value="en">English</option></select>)}
    {select('template', 'templates', options, 'refund')}
    <button type="button" className="praxis-button" data-dialog-action="draft">{label('draft')}</button>
  </div>;
}
function caseFields(items: Subscription[], item: CaseFields) {
  return <><div className="watch-fields">
    {select('subscriptionId', 'name', items.map(row => [row.id, row.name]), item.subscription_id, !!item.id, !item.id)}
    {select('kind', 'kind', values(['refund', 'cancellation', 'dispute']), item.kind ?? 'refund', !!item.id)}
    {select('status', 'status', values(caseStates), item.status ?? 'recorded')}
    {amounts(item.amount)}{timestamp('chargedAt', item.chargedAt)}{date('notifiedOn', 'notifiedOn', item.notifiedOn)}
    {timestamp('contactedAt', item.contactedAt)}{date('deadlineOn', 'deadline', item.deadlineOn)}
    {text('reason', 'reason', item.reason, 2000)}
  </div><Details>
    {text('references', 'references', item.references?.join('\n'))}
    {text('communications', 'communications', item.communications?.join('\n'))}
    {links(item)}{text('response', 'response', item.response, 4000)}
    {conversion(item.amount)}{amounts(item.receivedAmount, 'received')}{conversion(item.receivedAmount, 'received')}
    {timestamp('receivedAt', item.receivedAt)}
  </Details><Templates />{text('request', 'request', item.request, 4000)}</>;
}
function ledgerFields() {
  return <><div className="watch-fields">
    {select('kind', 'kind', values(['charge', 'unexpected_charge', 'price_change', 'avoided_charge']), 'charge')}
    {amounts()}{date('occurredAt', 'occurredAt')}{text('notes', 'notes', undefined, 1500)}{links()}
  </div><Details>{conversion()}</Details></>;
}

function detail(item: Subscription, data: WatchData, message: string) {
  const ledger = data.ledger.filter(row => row.subscription_id === item.id);
  const links = [{ url: item.managementUrl, label: label('manageUrl') }, { url: item.cancellationUrl, label: label('cancelUrl') },
    ...item.documents].filter(entry => entry.url && /^https:\/\//i.test(entry.url));
  return <div className="watch-editor">
    <header><h3 id="watch-dialog-title">{item.name}</h3>{action('close', 'close-dialog')}</header>
    <p>{label(item.status) + ' · ' + formatMoney(item.amount)}</p>
    <p>{label('intent') + ' · ' + label(item.intent)}</p>
    {item.email && <p>{item.email}</p>}
    {item.notes && <p className="watch-notes">{item.notes}</p>}
    {item.amount?.fx && <p>{formatMoney({ minor: item.amount.fx.brlMinor, currency: 'BRL' }) + ' · ' + item.amount.fx.source + ' · ' + dateText(item.amount.fx.date, data)}</p>}
    {!!links.length && <ul>{links.map(({ url, label }, i) =>
      <li key={i}><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>)}</ul>}
    <h4>{label('ledger')}</h4>{!!ledger.length && <ul className="watch-list">{ledger.map((row, i) => <li key={i}>
      <span>{label(row.kind) + ' · ' + dateText(row.occurredAt, data)}</span><strong>{row.previousAmount &&
        <><small>{label('updatedPrice') + ' ' + formatMoney(row.previousAmount)}</small>{' → ' + formatMoney(row.amount)}</>}{!row.previousAmount && formatMoney(row.amount)}</strong>
    </li>)}</ul>}
    <div className="watch-actions">{action('addLedger', 'add-ledger', item.id)}{action('edit', 'edit-subscription', item.id)}
      {action('delete', 'delete-subscription', item.id)}</div>
    <p role="status" data-editor-status="">{message}</p>
  </div>;
}
export type Editor = { type: 'detail'; item: Subscription } | ({ id: string } & (
  { type: 'subscription'; item?: Subscription | undefined; draft?: Service } |
  { type: 'case'; item?: Claim | undefined } |
  { type: 'ledger'; subscriptionId: string; item?: never }
));
export function editorFields(editor: Editor, data: WatchData, message: string) {
  if (editor.type === 'detail') return detail(editor.item, data, message);
  const title = editor.type === 'ledger' ? 'addLedger' : editor.item ? 'edit' : editor.type === 'case' ? 'addCase' : 'add';
  return <form className="praxis-form watch-editor">
    <header><h3 id="watch-dialog-title">{label(title)}</h3>{action('close', 'close-dialog')}</header>
    {editor.type === 'subscription' ? serviceFields(editor.draft ?? editor.item ?? {})
      : editor.type === 'case' ? caseFields(data.subscriptions, editor.item ?? {}) : ledgerFields()}
    <p role="status" data-editor-status="">{message}</p>
    <button type="submit" className="praxis-button watch-primary">{label('save')}</button>
  </form>;
}

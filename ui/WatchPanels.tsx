import type { ReactNode } from 'react';
import { addDays, canRenew, daysBetween, localDay, nextCycle, renewalAt } from '../browser/model';
import { financialCalendar } from '../browser/finance';
import { adjacentMonth } from '../browser/watchdog-finance';
import { formatMoney } from '../browser/watchdog-forms';
import { label, lang } from '../browser/watchdog-copy';
import { pushSupported } from '../browser/watchdog-notifications';

export interface Money {
  minor: number;
  currency: string;
  fx?: { brlMinor: number; source: string; date: string };
}
interface RecordFields {
  id: string; revision: number; status: string; amount?: Money;
  documents: { label: string; url: string }[];
}
export interface Subscription extends RecordFields {
  nextRenewalOn?: string; intervalCount?: number; intervalUnit?: string; anchorDay?: number; autoRenew?: boolean; offsets?: number[];
  name: string; logo?: string; logoImage?: string; email?: string; notes?: string;
  category?: string; plan?: string; provider?: string; intent: string;
  trialEndOn?: string; accessEndsOn?: string; managementUrl?: string; cancellationUrl?: string;
}
export interface Claim extends RecordFields {
  receivedAt?: string; subscription_id: string; kind: string; deadlineOn?: string; receivedAmount?: Money;
}
interface Total { amounts: Money[]; brl?: Money; unpriced: number; unconverted: number }
type Group = Total & { name: string };
interface Summary {
  today: string; monthlyEquivalent: Total; spentThisMonth: Total; windows: Record<string, Total>;
  unconfirmedRecurrence: number; grossSpent: Total; pending: Total; refunded: Total; avoided: Total;
  category: Group[]; history: Group[]; redundant: Subscription[][];
}
export interface Sources {
  enabled: boolean;
  items: { mode: string; mailbox_id: string; address?: string; protocol?: string; enabled: boolean;
    available: boolean; failures: number; synced_at?: string }[];
}
export interface WatchData {
  subscriptions: Subscription[]; cases: Claim[]; summary: Summary;
  ledger: { subscription_id: string; kind: string; occurredAt: string; previousAmount?: Money; amount: Money }[];
  alerts: { severity: string; subscription_id: string; kind: string; due_on: string; offset_days: number }[];
  settings: { revision: number; timeZone: string; offsets: number[]; retentionDays: number; digest?: string; priorityEmail?: string };
  evidence: { id: string; kind: string; senderDomain?: string; receivedAt?: string; state: string;
    dates: string[]; amounts: Money[]; ambiguity: boolean; candidates: unknown[]; confidence: number }[];
  push: { enabled: boolean; publicKey?: string };
  digest: { latest?: { created_at: string; upcoming: number; open_alerts: number } };
}
interface EventRow { item: Subscription; on: string; kind: string; days: number; amount?: Money | null | undefined }
const formatter = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang, { ...options, timeZone: 'UTC' });
const short = formatter({ day: 'numeric', month: 'short' });
const dated = formatter({ day: 'numeric', month: 'short', year: 'numeric' });
const monthTitle = formatter({ month: 'long', year: 'numeric' });
const weekday = formatter({ weekday: 'short' });
const full = formatter({ dateStyle: 'full' });
const utc = (day: string) => new Date(day + 'T12:00:00Z');
export function dateText(on: string, state: WatchData) {
  if (!on) return label('unknown');
  return dated.format(utc(on.length === 10 ? on : localDay(new Date(on), state.settings.timeZone)));
}
function relative(days: number) {
  return days === 0 ? label('today') : days === 1 ? label('tomorrow') : days === -1 ? label('yesterday')
    : label(days < 0 ? 'elapsed' : 'days').replace('{n}', String(Math.abs(days)));
}
export function action(key: string, command: string, id: string | number = '', primary = false) {
  return <button type="button" className={'praxis-button' + (primary ? ' watch-primary' : '')}
    data-watch-action={command} data-id={id}>{label(key)}</button>;
}
export function empty(key: string, control?: ReactNode) {
  return <div className="watch-empty"><p>{label(key)}</p>{control}</div>;
}
function mark(item: Subscription) {
  const image = item.logoImage;
  return <span className="watch-mark" aria-hidden="true">{image && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)
    ? <img src={image} alt="" width="42" height="42" loading="eager" />
    : item.logo || [...item.name].slice(0, 2).join('').toLocaleUpperCase(lang)}</span>;
}
function renewal(item: Subscription, today: string): string | null {
  const cycle = canRenew(item) ? nextCycle(item, today) : null;
  const on = cycle == null ? null : renewalAt(item, cycle);
  return on && (!item.accessEndsOn || on < item.accessEndsOn) ? on : null;
}
function upcoming({ subscriptions, summary: { today } }: WatchData) {
  const rows: EventRow[] = [];
  for (const item of subscriptions) {
    for (const [kind, on] of [['renewal', renewal(item, today)], ['trialEnd', item.status === 'trial' && item.trialEndOn],
      ['accessEnd', item.accessEndsOn]] as const) {
      if (on && on >= today) rows.push({ item, kind, on, days: daysBetween(today, on), amount: kind === 'renewal' ? item.amount ?? null : null });
    }
  }
  return rows.sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name, lang));
}
function events(rows: EventRow[], state: WatchData) {
  if (!rows.length) return empty('noTimeline');
  return <ol className="watch-list watch-events">{rows.map(({ item, on, kind, days, amount }, i) => <li key={i}>
    <time dateTime={on} aria-label={dateText(on, state)}>{short.format(utc(on))}</time>
    <div className="watch-event-service">{mark(item)}<div><strong>{item.name}</strong><p>{label(kind) + ' · ' + relative(days)}</p></div></div>
    {amount && <strong className="watch-event-amount">{formatMoney(amount)}</strong>}
    {action('open', 'open-subscription', item.id)}
  </li>)}</ol>;
}
function totalValue(total: Total) {
  if (!total.amounts.length) return total.unpriced ? label('unknown') : '—';
  if (total.amounts.length === 1) return formatMoney(total.amounts[0]);
  return total.brl ? formatMoney(total.brl) : total.amounts.map(formatMoney).join(' · ');
}
function note(total: Total) {
  if (total.unconverted && total.brl) return <small>{label('incomplete')}</small>;
  return total.amounts.length > 1 && total.brl ? <small>{label('converted')}</small> : null;
}
function bars(groups: Group[], currency: string, title: string) {
  const values = groups.flatMap(group => {
    const value = currency === 'normalized' ? group.brl : group.amounts.find(a => a.currency === currency);
    return value ? [{ name: group.name || label('uncategorized'), value }] : [];
  });
  const max = Math.max(1, ...values.map(row => row.value.minor));
  return <section><h3>{label(title)}</h3>{values.length ? <ul className="watch-bars">{values.map(({ name, value }, i) =>
    <li key={i}><div><span>{name}</span><strong>{formatMoney(value)}</strong></div>
      <meter min={0} max={max} value={value.minor} aria-label={name + ': ' + formatMoney(value)} /></li>)}</ul>
    : <p className="watch-muted">—</p>}</section>;
}
function finance(s: Summary, currency: string) {
  const currencies = new Set([...s.monthlyEquivalent.amounts, ...s.grossSpent.amounts].map(a => a.currency));
  const outcomes = [['grossSpent', 'spend'], ['pending', 'pendingRefund'], ['refunded', 'settledRefund'], ['avoided', 'avoided']] as const;
  return <>
    <section className="watch-financial-section"><h3>{label('future')}</h3><div className="watch-window-grid">
      {[7, 30, 60, 90].map(days => <div key={days}><p>{label('horizon').replace('{n}', String(days))}</p>
        <strong>{totalValue(s.windows[days]!)}</strong>{note(s.windows[days]!)}</div>)}</div>
      {!!s.unconfirmedRecurrence && <p className="watch-muted">{label('unfixed').replace('{n}', String(s.unconfirmedRecurrence))}</p>}
    </section>
    <section className="watch-financial-section"><h3>{label('byCurrency')}</h3><div className="watch-currency-list">
      {s.monthlyEquivalent.amounts.length ? s.monthlyEquivalent.amounts.map(a =>
        <span key={a.currency} className="praxis-chip">{a.currency + ' · ' + formatMoney(a)}</span>) : <p className="watch-muted">—</p>}
    </div></section>
    <section className="watch-financial-section"><dl className="watch-outcomes">{outcomes.map(([key, caption]) =>
      <div key={key}><dt>{label(caption)}</dt><dd>{totalValue(s[key])}</dd>{note(s[key])}</div>)}</dl></section>
    <div className="watch-chart-group"><label className="watch-currency-control">{label('currency')}
      <select data-finance-currency="" defaultValue={currency}><option value="normalized">{label('converted') + ' · BRL'}</option>
        {[...currencies].map(code => <option key={code} value={code}>{code}</option>)}</select></label>
      <div className="watch-overview">{bars(s.category, currency, 'byCategory')}{bars(s.history.slice(0, 12), currency, 'history')}</div>
    </div>
    {!!s.redundant.length && <section className="watch-financial-section"><h3>{label('duplicateSubscriptions')}</h3>
      <ul className="watch-list">{s.redundant.map((group, i) => <li key={i}>{group.map(item =>
        <div key={item.id}><strong>{item.name}</strong><p>{item.email ?? label('unknown')}</p>{action('open', 'open-subscription', item.id)}</div>)}</li>)}</ul></section>}
  </>;
}

function calendar(state: WatchData, month: string, selected: string | null) {
  const start = month + '-01';
  const end = addDays(adjacentMonth(month, 1) + '-01', -1);
  const { today } = state.summary;
  const rows: EventRow[] = financialCalendar(state, start, end, today);
  return <><section className="watch-calendar">
    <div className="watch-section-head"><h3>{monthTitle.format(utc(start))}</h3><div className="watch-actions">
      <button className="praxis-button watch-calendar-arrow" type="button" data-watch-action="previous-month" data-id="" aria-label={label('previousMonth')}>‹</button>
      {action('today', 'calendar-today')}
      <button className="praxis-button watch-calendar-arrow" type="button" data-watch-action="next-month" data-id="" aria-label={label('nextMonth')}>›</button>
    </div></div>
    <div className="watch-calendar-grid">
      {Array.from({ length: 7 }, (_, i) => <span key={i} className="watch-weekday" aria-hidden="true">{weekday.format(utc(addDays('2024-01-01', i)))}</span>)}
      {Array.from({ length: (utc(start).getUTCDay() + 6) % 7 }, (_, i) => <span key={i} aria-hidden="true" />)}
      {Array.from({ length: Number(end.slice(-2)) }, (_, i) => {
        const on = addDays(start, i);
        const count = rows.filter(row => row.on === on).length;
        return <button key={on} type="button" data-watch-action="calendar-day" data-id={on} aria-pressed={on === selected}
          aria-label={full.format(utc(on)) + (count ? ' · ' + count + ' ' + label('calendarItems') : '')}
          aria-current={on === today ? 'date' : undefined}>{i + 1}{!!count && <i aria-hidden="true">{count}</i>}</button>;
      })}
    </div></section>
    <section aria-live="polite"><h3>{selected ? dateText(selected, state) : label('calendarItems')}</h3>
      {events(selected ? rows.filter(row => row.on === selected) : rows, state)}</section></>;
}

function inbox(state: WatchData, sources?: Sources) {
  const mail = <a className="praxis-button" href="/webmail">{label('openMail')}</a>;
  return <><h3>{label('inbox')}</h3>
    {state.evidence.length ? <ul className="watch-list">{state.evidence.map(item =>
      <li key={item.id}><div className="watch-evidence">
        <h4>{label(item.kind === 'trial' ? 'trialNotice' : item.kind) + ' · ' + (item.senderDomain ?? label('unknown'))}</h4>
        <p>{label(item.state === 'pending' ? 'review' : item.state) + (item.receivedAt ? ' · ' + dateText(item.receivedAt, state) : '')}</p>
        {!!item.dates.length && <p>{label('candidateDates') + ' · ' + item.dates.map(day => dateText(day, state)).join(' · ')}</p>}
        {!!item.amounts.length && <p>{label('candidateAmounts') + ' · ' + item.amounts.map(formatMoney).join(' · ')}</p>}
        {!!item.ambiguity && <p>{label('ambiguous')}</p>}
      </div>{item.state === 'pending' && <div className="watch-actions">
        {['renewal', 'trial', 'signup'].includes(item.kind) && action('evidenceDraft', 'evidence-draft', item.id)}
        {action('reviewed', 'evidence-reviewed', item.id)}{action('dismiss', 'evidence-dismissed', item.id)}</div>}</li>)}</ul>
      : empty('evidenceEmpty')}
    {sources && (!sources.enabled ? empty('inboxPending', mail) : <section className="watch-mail-sources"><h3>{label('sources')}</h3>
      {sources.items.length ? <ul className="watch-list">{sources.items.map((item, index) => <li key={index}>
        <div><strong>{item.address ?? item.mailbox_id}</strong><p>{(item.protocol?.toUpperCase() ?? label('unknown')) + (item.enabled ? ' · ' + (item.failures ? label('syncFailed') : item.synced_at
            ? label('syncCompleted') + ' ' + dateText(item.synced_at, state) : label('syncPending')) : '')}</p></div>
        <div className="watch-actions">{!!item.available && <label>{label('lookback') + ' '}<input aria-label={label('lookback')}
          className="watch-lookback" type="number" min="1" max="180" defaultValue="30" /></label>}
          {!!item.available && (item.enabled ? action('restartSource', 'source-restart', index) : action('enableSource', 'source-enable', index))}
          {!!item.enabled && action('disableSource', 'source-disable', index)}</div>
      </li>)}</ul> : empty('noSources', mail)}</section>)}
  </>;
}

export interface PanelState {
  view: string; currency: string; selected: string | null; month?: string;
  sources?: Sources; query: string;
}
export function panels(state: WatchData, panel: PanelState, link: (key: string, text: string) => ReactNode, fields: ReactNode) {
  const { subscriptions, cases, alerts, digest: { latest }, summary: s } = state;
  const name = (id: string) => subscriptions.find(item => item.id === id)?.name ?? label('unknown');
  const add = action('add', 'add-subscription', '', true);
  switch (panel.view) {
    case 'timeline': return calendar(state, panel.month ?? s.today.slice(0, 7), panel.selected);
    case 'inbox': return inbox(state, panel.sources);
    case 'settings': return <><h3>{label('settings')}</h3><form className="praxis-form watch-settings" data-settings="">
      {fields}<button className="praxis-button watch-primary">{label('save')}</button></form>
      <section><h4>{label('push')}</h4><div className="watch-actions">
        {state.push.enabled && pushSupported() ? action('pushEnable', 'push-enable') : <p>{label('pushUnavailable')}</p>}
        {pushSupported() && action('pushDisable', 'push-disable')}</div></section>
      <div className="watch-actions">{action('export', 'export')}{action('erase', 'erase')}</div></>;
    case 'refunds': return <><header className="watch-section-head"><h3>{label('refunds')}</h3>
      {!!subscriptions.length && action('addCase', 'add-case', '', true)}</header>
      {cases.length ? <ul className="watch-list">{cases.map(item => <li key={item.id}>
        <div><strong>{name(item.subscription_id)}</strong><p>{label(item.kind) + (item.deadlineOn ? ' · ' + dateText(item.deadlineOn, state) : '')}</p></div>
        <span className="watch-card-state">{label(item.status)}</span>
        <div className="watch-case-amount"><strong>{formatMoney(item.status === 'received' ? item.receivedAmount : item.amount)}</strong>
          {action('edit', 'edit-case', item.id)}</div></li>)}</ul> : empty('noCases', !subscriptions.length && action('add', 'add-subscription'))}</>;
    case 'subscriptions': {
      if (!subscriptions.length) return empty('noSubscriptions', add);
      const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLocaleLowerCase(lang);
      const words = fold(panel.query).split(/\s+/).filter(Boolean);
      const items = subscriptions.filter(item => {
        const searchable = fold([item.name, item.category, item.plan, item.provider].filter(Boolean).join(' '));
        return words.every(word => searchable.includes(word));
      });
      return <><div className="watch-subscription-tools"><label htmlFor="watch-search">{label('searchSubscriptions')}</label>
        <input id="watch-search" type="search" maxLength={120} autoComplete="off" placeholder={label('searchHint')} defaultValue={panel.query} />
        <output htmlFor="watch-search" data-watch-count="" aria-live="polite">{label('resultCount').replace('{n}', String(items.length))
          .replace('{total}', String(subscriptions.length))}</output></div>
        <div data-watch-subscriptions="">{items.length ? <div className="watch-card-grid">{items.map(item => {
          const on = renewal(item, s.today);
          return <article key={item.id} className="watch-card">
            <div className="watch-card-title">{mark(item)}<div><h3>{item.name}</h3>
              {(item.category || item.plan) && <p>{[item.category, item.plan].filter(Boolean).join(' · ')}</p>}</div></div>
            <div className="watch-value">{formatMoney(item.amount)}</div>
            <div className="watch-card-meta"><span className="watch-card-state">{label(item.status)}</span>
              {on && <time dateTime={on}>{dateText(on, state)}</time>}</div>
            <div className="watch-actions">{action('open', 'open-subscription', item.id)}{action('edit', 'edit-subscription', item.id)}</div>
          </article>;
        })}</div> : empty('noMatches')}</div></>;
    }
  }
  const rows = upcoming(state);
  const next = rows.find(row => row.kind !== 'accessEnd');
  const following = rows.filter(row => row !== next).slice(0, 4);
  const pending = state.evidence.filter(item => item.state === 'pending').length;
  const metrics = [['monthly', s.monthlyEquivalent], ['annual', s.windows.year!], ['spendMonth', s.spentThisMonth]] as const;
  return <>
    {next && <section className="watch-next" aria-labelledby="watch-next-title">
      <div className="watch-next-date"><time dateTime={next.on}>{dateText(next.on, state)}</time><strong>{relative(next.days)}</strong></div>
      <div className="watch-next-service"><h3 id="watch-next-title">{label('nextEvent')}</h3>
        <div className="watch-card-title">{mark(next.item)}<div><strong>{next.item.name}</strong>
          <p>{label(next.kind) + (next.amount ? ' · ' + formatMoney(next.amount) : '')}</p></div></div></div>
      <div className="watch-next-action">{action('open', 'open-subscription', next.item.id)}</div></section>}
    <div className="watch-metrics watch-finance-metrics">{metrics.map(([key, total]) =>
      <article key={key}><p>{label(key)}</p><strong>{totalValue(total)}</strong>{note(total)}</article>)}</div>
    <div className="watch-overview">
      <section><h3>{label('alerts')}</h3>{alerts.length ? <ul className="watch-list">{alerts.map((item, i) =>
        <li key={i} className="watch-alert" data-severity={item.severity}>
          <div><span className="watch-severity">{label(item.severity)}</span><h4>{name(item.subscription_id)}</h4>
            <p>{label(item.kind === 'trial' ? 'trialEnd' : 'renewal') + ' · ' + dateText(item.due_on, state)}</p></div>
          <div className="watch-actions">{action('snooze', 'snoozed', i)}{action('resolve', 'resolved', i)}{action('dismiss', 'dismissed', i)}</div>
        </li>)}</ul> : empty('noAlerts')}
        {!!pending && link('inbox', label('inbox') + ' · ' + pending)}</section>
      <section><div className="watch-section-head"><h3>{label('upcoming')}</h3>{link('timeline', label('openCalendar'))}</div>
        {(!!following.length || !next) && events(following, state)}</section>
    </div>
    {latest && <section className="watch-financial-section">
      <div className="watch-section-head"><h3>{label('digest')}</h3><time dateTime={latest.created_at}>{dateText(latest.created_at, state)}</time></div>
      <div className="watch-window-grid"><div><p>{label('future')}</p><strong>{latest.upcoming}</strong></div>
        <div><p>{label('alerts')}</p><strong>{latest.open_alerts}</strong></div></div></section>}
    {finance(s, panel.currency)}
  </>;
}

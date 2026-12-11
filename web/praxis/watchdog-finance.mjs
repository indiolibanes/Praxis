import { addDays } from '../../src/watchdog/model.mjs';
import { financialCalendar } from '../../src/watchdog/finance.mjs';
import { label, lang } from './watchdog-copy.mjs';
import { escape, formatMoney } from './watchdog-forms.mjs';

const monthTitle = new Intl.DateTimeFormat(lang,{month:'long',year:'numeric',timeZone:'UTC'});
const weekday = new Intl.DateTimeFormat(lang,{weekday:'short',timeZone:'UTC'});
const fullDate = new Intl.DateTimeFormat(lang,{dateStyle:'full',timeZone:'UTC'});
const utc = day => new Date(day+'T12:00:00Z');

function valueText(total) {
  if (!total.amounts.length) return total.unpriced ? label('unknown') : '—';
  if (total.amounts.length === 1) return formatMoney(total.amounts[0]);
  if (total.brl) return formatMoney(total.brl);
  return total.amounts.map(formatMoney).join(' · ');
}
function descriptive(total) {
  if (total.unconverted && total.brl) return label('incomplete');
  if (total.amounts.length > 1 && total.brl) return label('converted');
  return null;
}
export function financeMetrics(summary) {
  return `<div class="watch-metrics watch-finance-metrics">${[
    ['monthly',summary.monthlyEquivalent],['annual',summary.windows.year],['spendMonth',summary.spentThisMonth],
  ].map(([key,total]) => `<article><p>${label(key)}</p><strong>${escape(valueText(total))}</strong>
    ${descriptive(total) ? '<small>'+descriptive(total)+'</small>' : ''}</article>`).join('')}</div>`;
}
function windows(summary) {
  return `<div class="watch-window-grid">${[7,30,60,90].map(days => `<div>
    <p>${label('horizon').replace('{n}',days)}</p>
    <strong>${escape(valueText(summary.windows[days]))}</strong>
    ${descriptive(summary.windows[days]) ? '<small>'+descriptive(summary.windows[days])+'</small>' : ''}
  </div>`).join('')}</div>`;
}
function bars(items, currency, title) {
  const values = items.map(item => ({
    name:item.name || label('uncategorized'),
    value:currency === 'normalized' ? item.brl : item.amounts.find(amount => amount.currency === currency),
  })).filter(item => item.value);
  if (!values.length) return `<section><h3>${label(title)}</h3><p class="watch-muted">—</p></section>`;
  const max = Math.max(1,...values.map(item => item.value.minor));
  return `<section><h3>${label(title)}</h3><ul class="watch-bars">${values.map(({name,value}) => `<li>
    <div><span>${escape(name)}</span><strong>${escape(formatMoney(value))}</strong></div>
    <meter min="0" max="${max}" value="${value.minor}" aria-label="${escape(name+': '+formatMoney(value))}"></meter>
  </li>`).join('')}</ul></section>`;
}
export function financeDetails(summary,currency,ui) {
  const { action } = ui;
  const currencies = [...new Set([...summary.monthlyEquivalent.amounts,...summary.grossSpent.amounts].map(item => item.currency))];
  const options = [['normalized',label('converted')+' · BRL'],...currencies.map(code => [code,code])];
  const outcomes = [['grossSpent','spend'],['pending','pendingRefund'],['refunded','settledRefund'],['avoided','avoided']];
  return `
    <section class="watch-financial-section"><h3>${label('future')}</h3>${windows(summary)}
      ${summary.unconfirmedRecurrence ? '<p class="watch-muted">'+label('unfixed').replace('{n}',summary.unconfirmedRecurrence)+'</p>' : ''}
    </section>
    <section class="watch-financial-section"><h3>${label('byCurrency')}</h3><div class="watch-currency-list">
      ${summary.monthlyEquivalent.amounts.map(amount => `<span class="praxis-chip">${escape(amount.currency)} · ${escape(formatMoney(amount))}</span>`).join('') || '<p class="watch-muted">—</p>'}
    </div></section>
    <section class="watch-financial-section"><dl class="watch-outcomes">${outcomes.map(([key,caption]) =>
      `<div><dt>${label(caption)}</dt><dd>${escape(valueText(summary[key]))}</dd>
        ${descriptive(summary[key]) ? '<small>'+descriptive(summary[key])+'</small>' : ''}</div>`).join('')}</dl></section>
    <div class="watch-chart-group">
      <label class="watch-currency-control">${label('currency')}
        <select data-finance-currency>${options.map(([key,text]) => `<option value="${key}"${currency === key ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select>
      </label>
      <div class="watch-overview">${bars(summary.category,currency,'byCategory')}${bars(summary.history.slice(0,12),currency,'history')}</div>
    </div>
    ${summary.redundant.length ? `<section class="watch-financial-section"><h3>${label('duplicateSubscriptions')}</h3>
      <ul class="watch-list">${summary.redundant.map(group => `<li>${group.map(item =>
        `<div><strong>${escape(item.name)}</strong><p>${escape(item.email ?? label('unknown'))}</p>${action('open','open-subscription',item.id)}</div>`).join('')}</li>`).join('')}</ul>
    </section>` : ''}`;
}

export function adjacentMonth(month, amount) {
  const d = utc(month+'-01');
  d.setUTCMonth(d.getUTCMonth()+amount);
  return d.toISOString().slice(0,7);
}
export function calendarView(state,month,selected,ui) {
  const { action,eventRows,dateText } = ui;
  const today = state.summary.today;
  const start = month+'-01';
  const end = addDays(adjacentMonth(month,1)+'-01',-1);
  const days = Number(end.slice(-2));
  const blank = (utc(start).getUTCDay()+6)%7;
  const events = financialCalendar(state,start,end,today);
  const distinct = new Map();
  for (const item of events) distinct.set(item.on,(distinct.get(item.on) ?? 0)+1);
  return `<section class="watch-calendar">
    <div class="watch-section-head"><h3>${escape(monthTitle.format(utc(start)))}</h3><div class="watch-actions">
      <button class="praxis-button watch-calendar-arrow" type="button" data-watch-action="previous-month" data-id="" aria-label="${label('previousMonth')}">‹</button>
      ${action('today','calendar-today')}
      <button class="praxis-button watch-calendar-arrow" type="button" data-watch-action="next-month" data-id="" aria-label="${label('nextMonth')}">›</button>
    </div></div>
    <div class="watch-calendar-grid">
      ${Array.from({length:7},(_,index) => `<span class="watch-weekday" aria-hidden="true">
        ${escape(weekday.format(new Date(Date.UTC(2024,0,1+index,12))))}</span>`).join('')}
      ${'<span aria-hidden="true"></span>'.repeat(blank)}
      ${Array.from({length:days},(_,index) => {
        const on = addDays(start,index);
        const count = distinct.get(on);
        return `<button type="button" data-watch-action="calendar-day" data-id="${on}" aria-pressed="${on === selected}"
          aria-label="${escape(fullDate.format(utc(on)))}${count ? ' · '+count+' '+label('calendarItems') : ''}"${on === today ? ' aria-current="date"' : ''}>
          ${index+1}${count ? '<i aria-hidden="true">'+count+'</i>' : ''}
        </button>`;
      }).join('')}
    </div>
  </section>
  <section aria-live="polite"><h3>${selected ? escape(dateText(selected)) : label('calendarItems')}</h3>
    ${eventRows(selected ? events.filter(event => event.on === selected) : events)}</section>`;
}

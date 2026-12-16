import type { Subscription } from '../ui/WatchPanels';
export const subscriptionStates = [
  'active','trial','renewal_soon','cancellation_requested','renewal_disabled','cancelled','expired','unexpected_charge','awaiting_confirmation',
];
export const caseStates = ['recorded','requested','awaiting_response','approved','refused','received','closed'];
const dayMs = 86_400_000;
const formatters = new Map<string,Intl.DateTimeFormat>();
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
  const [year, month, day] = first.split('-').map(Number) as [number,number,number];
  const start = new Date(Date.UTC(year, month - 1 + cycle * item.intervalCount, 1));
  const last = new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  start.setUTCDate(Math.min(item.anchorDay ?? day,last));
  return start.toISOString().slice(0,10);
}
export function nextCycle(item: Subscription, today: string) {
  const first = item.nextRenewalOn;
  if (!first) return null;
  if (first >= today) return 0;
  if (item.autoRenew !== true || !item.intervalCount) return null;
  if (item.intervalUnit === 'days') return Math.ceil(daysBetween(first,today) / item.intervalCount);
  const [year,month] = today.split('-').map(Number) as [number,number,number];
  const [baseYear,baseMonth] = first.split('-').map(Number) as [number,number,number];
  const estimate = Math.max(0,Math.floor(((year-baseYear)*12 + month-baseMonth) / item.intervalCount));
  return renewalAt(item,estimate)! < today ? estimate+1 : estimate;
}
export function canRenew(item: Subscription) {
  return item.autoRenew !== false && !['cancelled','expired','renewal_disabled'].includes(item.status);
}

import type { WatchData, Subscription, Money } from '../ui/WatchPanels';
type CalendarEvent = {item: Subscription; on: string; kind: string; amount?: Money | undefined; projection?: boolean};
import { addDays, canRenew, daysBetween, localDay, nextCycle, renewalAt } from './model';

const knownCycle = (item: Subscription) => item.autoRenew === true && Boolean(item.intervalCount);
export function projectedRenewals(subscriptions: Subscription[], from: string, to: string, asOf = from): CalendarEvent[] {
  return subscriptions.flatMap(item => {
    if (!canRenew(item)) return [];
    const first = nextCycle(item,from > asOf ? from : asOf);
    if (first == null) return [];
    const results = [];
    for (let cycle = first, on = renewalAt(item,cycle);
      on && on <= to && (!item.accessEndsOn || on < item.accessEndsOn);
      on = knownCycle(item) ? renewalAt(item,++cycle) : null) {
      results.push({item,on,kind:'renewal',amount:item.amount,projection:cycle > 0});
    }
    return results;
  }).sort((a,b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

function trackedEvents(state: WatchData, from: string, to: string, today: string) {
  const within = (on?: string | null): on is string => Boolean(on && on >= from && on <= to);
  const dated = (value?: string) => value?.length === 10 ? value : value ? localDay(new Date(value),state.settings.timeZone) : null;
  const subscriptions = new Map(state.subscriptions.map(item => [item.id,item]));
  const events = projectedRenewals(state.subscriptions,from,to,today);
  for (const item of state.subscriptions) {
    if (item.status === 'trial' && within(item.trialEndOn)) events.push({kind:'trialEnd',on:item.trialEndOn,item});
    if (within(item.accessEndsOn)) events.push({kind:'accessEnd',on:item.accessEndsOn,item});
  }
  for (const entry of state.ledger) {
    const on = dated(entry.occurredAt);
    const item = subscriptions.get(entry.subscription_id);
    if (item && within(on)) events.push({kind:entry.kind,on,item,amount:entry.amount});
  }
  for (const entry of state.cases) {
    const on = dated(entry.receivedAt);
    const item = subscriptions.get(entry.subscription_id);
    if (item && entry.status === 'received' && within(on)) events.push({kind:'received',on,item,amount:entry.receivedAmount});
  }
  return events.sort((a,b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}

export function financialCalendar(state: WatchData,from: string,to: string,today: string) {
  return trackedEvents(state,from,to,today).map(event => ({...event,days:daysBetween(today,event.on)}));
}

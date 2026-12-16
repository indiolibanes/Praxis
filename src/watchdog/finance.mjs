// Generated from src/domain/watchdog/finance.ts by scripts/domain-runtime.mjs.
import { addDays, canRenew, daysBetween, localDay, nextCycle, renewalAt } from "./model.mjs";
const projectedWindows = [7, 30, 60, 90, 364];
const knownCycle = (item) => item.autoRenew === true && Boolean(item.intervalCount);
const monthFactor = (item) => item.intervalUnit === "months" ? 1 / item.intervalCount : 365.2425 / (12 * item.intervalCount);
const brlMinor = (amount) => amount.currency === "BRL" ? amount.minor : amount.fx?.brlMinor ?? null;
function totals(items, select = (item) => item.amount, factor = () => 1) {
  const currencies = /* @__PURE__ */ new Map();
  let brl = 0;
  let converted = 0;
  let missing = 0;
  for (const item of items) {
    const amount = select(item);
    if (!amount) {
      missing++;
      continue;
    }
    const multiplier = factor(item);
    currencies.set(amount.currency, (currencies.get(amount.currency) ?? 0) + amount.minor * multiplier);
    const normalized = brlMinor(amount);
    if (normalized != null) {
      converted++;
      brl += normalized * multiplier;
    }
  }
  return {
    amounts: [...currencies].sort(([a], [b]) => a.localeCompare(b)).map(([currency, minor]) => ({ currency, minor: Math.round(minor) })),
    brl: converted ? { currency: "BRL", minor: Math.round(brl) } : null,
    count: items.length,
    unpriced: missing,
    unconverted: items.length - missing - converted
  };
}
function byGroup(items, key, select, factor) {
  const grouped = /* @__PURE__ */ new Map();
  for (const item of items) {
    const name = key(item);
    if (!grouped.has(name)) grouped.set(name, []);
    grouped.get(name).push(item);
  }
  return [...grouped].map(([name, group]) => ({ name, ...totals(group, select, factor) }));
}
export function projectedRenewals(subscriptions, from, to, asOf = from) {
  return subscriptions.flatMap((item) => {
    if (!canRenew(item)) return [];
    const first = nextCycle(item, from > asOf ? from : asOf);
    if (first == null) return [];
    const results = [];
    for (let cycle = first, on = renewalAt(item, cycle); on && on <= to && (!item.accessEndsOn || on < item.accessEndsOn); on = knownCycle(item) ? renewalAt(item, ++cycle) : null) {
      results.push({ item, on, kind: "renewal", amount: item.amount, projection: cycle > 0 });
    }
    return results;
  }).sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}
function trackedEvents(state, from, to, today) {
  const within = (on) => on && on >= from && on <= to;
  const dated = (value) => value?.length === 10 ? value : value ? localDay(new Date(value), state.settings.timeZone) : null;
  const subscriptions = new Map(state.subscriptions.map((item) => [item.id, item]));
  const events = projectedRenewals(state.subscriptions, from, to, today);
  for (const item of state.subscriptions) {
    if (item.status === "trial" && within(item.trialEndOn)) events.push({ kind: "trialEnd", on: item.trialEndOn, item });
    if (within(item.accessEndsOn)) events.push({ kind: "accessEnd", on: item.accessEndsOn, item });
  }
  for (const entry of state.ledger) {
    const on = dated(entry.occurredAt);
    const item = subscriptions.get(entry.subscription_id);
    if (item && within(on)) events.push({ kind: entry.kind, on, item, amount: entry.amount });
  }
  for (const entry of state.cases) {
    const on = dated(entry.receivedAt);
    const item = subscriptions.get(entry.subscription_id);
    if (item && entry.status === "received" && within(on)) events.push({ kind: "received", on, item, amount: entry.receivedAmount });
  }
  return events.sort((a, b) => a.on.localeCompare(b.on) || a.item.name.localeCompare(b.item.name));
}
export function financialCalendar(state, from, to, today) {
  return trackedEvents(state, from, to, today).map((event) => ({ ...event, days: daysBetween(today, event.on) }));
}
function redundant(items) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of items) {
    const norm = (value) => (value ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const key = JSON.stringify([norm(item.name), norm(item.plan), item.intervalUnit, item.intervalCount, item.amount?.currency]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id: item.id, name: item.name, email: item.email });
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
export function financialSummary(state, today) {
  const ongoing = state.subscriptions.filter((item) => canRenew(item) && (!item.accessEndsOn || item.accessEndsOn > today));
  const recurring = ongoing.filter(knownCycle);
  const projected = projectedRenewals(ongoing, today, addDays(today, 364));
  const ledger = state.ledger.filter((entry) => entry.occurredAt);
  const dateOf = (value) => value.length === 10 ? value : localDay(new Date(value), state.settings.timeZone);
  const recorded = ledger.filter((entry) => dateOf(entry.occurredAt) <= today);
  const charges = recorded.filter((entry) => ["charge", "unexpected_charge"].includes(entry.kind));
  const refunded = state.cases.filter((item) => item.status === "received" && item.receivedAmount && dateOf(item.receivedAt) <= today);
  const pending = state.cases.filter((item) => item.kind !== "cancellation" && ["requested", "awaiting_response", "approved"].includes(item.status));
  const windows = Object.fromEntries(projectedWindows.map((days) => [
    days === 364 ? "year" : days,
    totals(projected.filter((item) => item.on <= addDays(today, days)))
  ]));
  const category = byGroup(recurring, (item) => item.category ?? "", void 0, monthFactor);
  const history = byGroup(charges, (entry) => dateOf(entry.occurredAt).slice(0, 7)).sort((a, b) => b.name.localeCompare(a.name));
  const currentMonth = charges.filter((entry) => dateOf(entry.occurredAt).slice(0, 7) === today.slice(0, 7));
  const priceHistory = recorded.filter((entry) => entry.kind === "price_change");
  return {
    today,
    monthlyEquivalent: totals(recurring, void 0, monthFactor),
    unconfirmedRecurrence: ongoing.length - recurring.length,
    windows,
    category,
    history,
    priceHistory,
    grossSpent: totals(charges),
    spentThisMonth: totals(currentMonth),
    avoided: totals(recorded.filter((entry) => entry.kind === "avoided_charge")),
    refunded: totals(refunded, (item) => item.receivedAmount),
    pending: totals(pending),
    redundant: redundant(ongoing)
  };
}

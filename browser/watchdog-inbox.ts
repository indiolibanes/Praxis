import type { WatchData, Subscription } from '../ui/WatchPanels';
export function evidenceDraft(item: WatchData['evidence'][number],subscription?: Subscription | null) {
  const clear = !item.ambiguity && item.candidates.length === 1;
  return {
    ...subscription,name:subscription?.name ?? '', source:item.senderDomain ? 'mail: '+item.senderDomain : 'mail',
    confidence:item.confidence,
    ...(!subscription ? {status:item.kind === 'trial' ? 'trial' : 'awaiting_confirmation'} : {}),
    ...(clear && item.amounts.length === 1 ? {amount:item.amounts[0]!} : {}),
    ...(clear && item.dates.length === 1 && item.kind === 'renewal' ? {nextRenewalOn:item.dates[0]!} : {}),
    ...(clear && item.dates.length === 1 && item.kind === 'trial' ? {trialEndOn:item.dates[0]!} : {}),
  };
}
export function matchService(items: Subscription[],domain?: string) {
  if (!domain) return null;
  const candidates = items.filter(item => [item.managementUrl,item.cancellationUrl].filter(Boolean).some(url => {
    const host = new URL(url!).hostname;
    return host === domain || domain.endsWith('.'+host);
  }));
  return candidates.length === 1 ? candidates[0]! : null;
}

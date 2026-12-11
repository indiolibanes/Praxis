import { label } from './watchdog-copy.mjs';
import { escape, formatMoney } from './watchdog-forms.mjs';

export function inboxItems(items,ui) {
  const { action, dateText, empty } = ui;
  if (!items.length) return empty('evidenceEmpty');
  return `<ul class="watch-list">${items.map(item => `<li>
    <div class="watch-evidence">
      <h4>${label(item.kind === 'trial' ? 'trialNotice' : item.kind)} · ${escape(item.senderDomain ?? label('unknown'))}</h4>
      <p>${item.state === 'pending' ? label('review') : label(item.state)}${item.receivedAt ? ' · '+escape(dateText(item.receivedAt)) : ''}</p>
      ${item.dates.length ? `<p>${label('candidateDates')} · ${item.dates.map(on => escape(dateText(on))).join(' · ')}</p>` : ''}
      ${item.amounts.length ? `<p>${label('candidateAmounts')} · ${item.amounts.map(amount => escape(formatMoney(amount))).join(' · ')}</p>` : ''}
      ${item.ambiguity ? `<p>${label('ambiguous')}</p>` : ''}
    </div>
    ${item.state === 'pending' ? '<div class="watch-actions">'+
      (['renewal','trial','signup'].includes(item.kind) ? action('evidenceDraft','evidence-draft',item.id) : '')
      + action('reviewed','evidence-reviewed',item.id)+action('dismiss','evidence-dismissed',item.id)+'</div>' : ''}
  </li>`).join('')}</ul>`;
}
export function inboxSources(sources,ui) {
  const { action, dateText, empty } = ui;
  const webmailLink = `<a class="praxis-button" href="/webmail">${label('openMail')}</a>`;
  if (!sources) return '';
  if (!sources.enabled) return empty('inboxPending',webmailLink);
  return `<section class="watch-mail-sources"><h3>${label('sources')}</h3>
    ${sources.items.length ? `<ul class="watch-list">${sources.items.map((item,index) => `<li>
      <div><strong>${escape(item.address ?? item.mailbox_id)}</strong>
      <p>${escape(item.protocol?.toUpperCase() ?? label('unknown'))}
      ${item.enabled ? ' · '+(item.failures ? label('syncFailed') : item.synced_at
        ? label('syncCompleted')+' '+escape(dateText(item.synced_at)) : label('syncPending')) : ''}</p></div>
      <div class="watch-actions">${item.available ? `<label>${label('lookback')} <input aria-label="${label('lookback')}"
        class="watch-lookback" type="number" min="1" max="180" value="30"></label>` : ''}
      ${item.available ? (item.enabled ? action('restartSource','source-restart',index) : action('enableSource','source-enable',index)) : ''}
      ${item.enabled ? action('disableSource','source-disable',index) : ''}</div>
    </li>`).join('')}</ul>` : empty('noSources',webmailLink)}
  </section>`;
}
export function evidenceDraft(item,subscription) {
  const clear = !item.ambiguity && item.candidates.length === 1;
  return {
    ...subscription,name:subscription?.name ?? '', source:item.senderDomain ? 'mail: '+item.senderDomain : 'mail',
    confidence:item.confidence,
    ...(!subscription ? {status:item.kind === 'trial' ? 'trial' : 'awaiting_confirmation'} : {}),
    ...(clear && item.amounts.length === 1 ? {amount:item.amounts[0]} : {}),
    ...(clear && item.dates.length === 1 && item.kind === 'renewal' ? {nextRenewalOn:item.dates[0]} : {}),
    ...(clear && item.dates.length === 1 && item.kind === 'trial' ? {trialEndOn:item.dates[0]} : {}),
  };
}
export function matchService(items,domain) {
  if (!domain) return null;
  const candidates = items.filter(item => [item.managementUrl,item.cancellationUrl].filter(Boolean).some(url => {
    const host = new URL(url).hostname;
    return host === domain || domain.endsWith('.'+host);
  }));
  return candidates.length === 1 ? candidates[0] : null;
}

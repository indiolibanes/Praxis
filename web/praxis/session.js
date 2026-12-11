import { requestPraxis } from './http.js';

export async function getVaultSession() {
  const session = await requestPraxis('/api/praxis/v1/session');
  showOptionalViews(session);
  return session;
}

export function showOptionalViews(session) {
  if (session.personalRadar) document.querySelector('[data-praxis-radar]').hidden = false;
  if (session.watchdog) document.querySelector('[data-praxis-watchdog]').hidden = false;
}

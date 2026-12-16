import { requestPraxis } from './http';
import type { Session } from '../shared/browser-contracts';
export type { Session } from '../shared/browser-contracts';

export async function getVaultSession() {
  const session = await requestPraxis<Session>('/api/praxis/v1/session');
  showOptionalViews(session);
  return session;
}

export function showOptionalViews(session: Session) {
  if (session.personalRadar) document.querySelector<HTMLElement>('[data-praxis-radar]')!.hidden = false;
  if (session.watchdog) document.querySelector<HTMLElement>('[data-praxis-watchdog]')!.hidden = false;
}

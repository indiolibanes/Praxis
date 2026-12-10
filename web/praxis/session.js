import { requestPraxis } from './http.js';

export async function getVaultSession() {
  const session = await requestPraxis('/api/praxis/v1/session');
  if (session.personalRadar) {
    document.querySelector('[data-praxis-radar]').hidden = false;
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = '/assets/radar.webmanifest';
    document.head.append(manifest);
  }
  return session;
}

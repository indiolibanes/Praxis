import { requestPraxis } from './http.js';

export function getVaultSession() {
  return requestPraxis('/api/praxis/v1/session');
}

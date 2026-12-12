import { useLayoutEffect } from 'react';
import { mountOnce } from './lifetime';

function dispatch() {
  const view = new URLSearchParams(location.search).get('view');
  const entry = location.pathname === '/subscriptions' ? 'watchdog'
    : location.pathname === '/webmail' || view === 'mail' ? 'mail'
    : view === 'radar' ? 'radar' : 'praxis';
  // Only built sibling entries are eligible, never an arbitrary query value.
  const path = './' + entry + '.js';
  return import(path);
}

export function LegacyMount({ host }: { host: HTMLElement }) {
  useLayoutEffect(() => {
    const section = host.querySelector<HTMLElement>('[data-praxis-results]');
    if (!section) throw new Error('Missing Praxis results container');
    return mountOnce(section, dispatch);
  }, [host]);
  return null;
}

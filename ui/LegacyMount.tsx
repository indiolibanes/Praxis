import { useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';

// One legacy view per document. The existing module picks the view and owns
// its nodes and document listeners until navigation. Keep React children out
// of this section so reconciliation cannot overwrite an edited form.
export function LegacyMount({ host }: { host: HTMLElement }) {
  useLayoutEffect(() => {
    // Module evaluation runs once, even if React repeats the effect.
    void import('../web/praxis/standalone.js').catch(error => reportError(error));
    return () => host.replaceChildren();
  }, [host]);
  return null;
}

const host = document.querySelector('[data-praxis-results]');
if (!(host instanceof HTMLElement)) throw new Error('Missing Praxis results container');
createRoot(host).render(<LegacyMount host={host} />);

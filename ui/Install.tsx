import { useLayoutEffect, useState } from 'react';

interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
}

const display = matchMedia('(display-mode: standalone)');
let installed = false;
let pending: InstallEvent | undefined;
let refresh: (() => void) | undefined;

// Capture the browser's one-shot event even before the shell commits.
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  pending = event as InstallEvent;
  refresh?.();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  pending = undefined;
  refresh?.();
});

export function Install() {
  const [hidden, setHidden] = useState(true);
  const [help, setHelp] = useState(false);
  useLayoutEffect(() => {
    const update = () => {
      setHidden(installed || display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
      if (pending) setHelp(false);
    };
    refresh = update;
    display.addEventListener('change', update);
    update();
    return () => {
      refresh = undefined;
      display.removeEventListener('change', update);
    };
  }, []);

  async function install() {
    const event = pending;
    pending = undefined;
    if (event) {
      try { await event.prompt(); return; } catch { /* Show browser instructions. */ }
    }
    setHelp(true);
  }

  return <div className="praxis-actions" data-praxis-install="" hidden={hidden}>
    {'\n        '}<button className="praxis-button" type="button" aria-controls="praxis-install-help" onClick={install}>Instalar a Praxis</button>
    {'\n        '}<p id="praxis-install-help" className="control-hint" role="status" hidden={!help}>{help && 'No menu do navegador, procure “Instalar app” ou “Adicionar à tela de início”. No iPhone, toque em Compartilhar e depois em “Adicionar à Tela de Início”.'}</p>
    {'\n      '}
  </div>;
}

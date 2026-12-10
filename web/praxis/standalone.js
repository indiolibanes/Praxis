const installation = document.querySelector('[data-praxis-install]');
const install = installation.querySelector('button');
const help = installation.querySelector('p');
const displayMode = matchMedia('(display-mode: standalone)');
let promptEvent;

installation.hidden = displayMode.matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event;
  help.hidden = true;
});
addEventListener('appinstalled', () => { installation.hidden = true; });
displayMode.addEventListener('change', ({ matches }) => { installation.hidden = matches; });

install.addEventListener('click', async () => {
  if (promptEvent) {
    const prompt = promptEvent;
    promptEvent = undefined;
    try { await prompt.prompt(); return; } catch { /* Use browser instructions below. */ }
  }
  help.hidden = false;
  help.textContent = 'No menu do navegador, procure “Instalar app” ou “Adicionar à tela de início”. No iPhone, toque em Compartilhar e depois em “Adicionar à Tela de Início”.';
});

const view = new URLSearchParams(location.search).get('view');
if (view === 'radar') {
  await import('./radar.js');
} else if (view === 'mail') {
  await import('./mail.js');
} else {
  await import('./praxis.js');
}

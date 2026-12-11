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

const careerMenu = document.querySelector('[data-career-menu]');
const careerSummary = careerMenu.querySelector('summary');
document.addEventListener('click', event => {
  if (careerMenu.open && !careerMenu.contains(event.target)) careerMenu.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !careerMenu.open || !careerMenu.contains(document.activeElement)) return;
  careerMenu.open = false;
  careerSummary.focus();
  event.preventDefault();
});
careerMenu.addEventListener('focusout', event => {
  if (event.relatedTarget && !careerMenu.contains(event.relatedTarget)) careerMenu.open = false;
});

const view = new URLSearchParams(location.search).get('view');
if (location.pathname === '/subscriptions') {
  await import('./watchdog.js');
} else if (location.pathname === '/webmail' || view === 'mail') {
  await import('./mail.js');
} else if (view === 'radar') {
  await import('./radar.js');
} else {
  await import('./praxis.js');
}

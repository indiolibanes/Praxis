// Public welcome page: language switch and motion. The page reads without this file.
const copy = {
  en: {
    tagline: 'The tedious work, prepared. The decision stays yours.',
    lede: 'Praxis is a self-hosted space for working life: it follows openings, organizes applications, résumé and documents, gathers your mail and talks to the assistants you authorize.',
    enter: 'Sign in', download: 'Get the app', signIn: 'The tools require sign-in and the owner’s authorization.',
    modules: 'Modules', jobs: 'Opportunities', jobsText: 'Openings collected daily and compared with your profile.',
    applications: 'Applications', applicationsText: 'Every submission, reply and next step in one history.',
    resume: 'Résumé and answers', resumeText: 'Your profile and a bank of answers to reuse.',
    documents: 'Documents', documentsText: 'A private archive of what you always have to attach.',
    mail: 'Mail', mailText: 'Your work accounts in one unified inbox.',
    subscriptions: 'Subscriptions', subscriptionsText: 'Notices about what renews, expires or changes.',
    takeAlong: 'Take Praxis with you', browser: 'Browser', browserText: 'Install it as an app on a computer or phone: sign in and tap “Install Praxis”.',
    install: 'Install as app', androidText: 'A native app for phones and tablets.', apkSoon: 'APK coming soon',
    desktop: 'Desktop', desktopText: 'Versions for Windows, Linux and macOS.', soon: 'Coming soon',
    principles: 'Principles', confirm: 'You confirm', confirmText: 'Praxis prepares and drafts. The final send is always your act.',
    yourData: 'Your data, your infrastructure', yourDataText: 'You deploy Praxis in your own account.',
    closed: 'Closed by default', closedText: 'Without configuration or a recognized identity, access is refused.',
    license: 'Praxis is free software under the AGPL-3.0 license.', code: 'Code on GitHub',
  },
  it: {
    tagline: 'Il lavoro noioso, già preparato. La decisione resta tua.',
    lede: 'Praxis è uno spazio self-hosted per la vita professionale: segue le offerte, organizza candidature, curriculum e documenti, raccoglie la posta e dialoga con gli assistenti che autorizzi.',
    enter: 'Accedi', download: 'Scarica l’app', signIn: 'Gli strumenti richiedono l’accesso e l’autorizzazione del responsabile.',
    modules: 'Moduli', jobs: 'Opportunità', jobsText: 'Offerte raccolte ogni giorno e confrontate con il tuo profilo.',
    applications: 'Candidature', applicationsText: 'Ogni invio, risposta e prossimo passo in un’unica cronologia.',
    resume: 'Curriculum e risposte', resumeText: 'Il tuo profilo e una raccolta di risposte da riutilizzare.',
    documents: 'Documenti', documentsText: 'Un archivio privato di ciò che devi sempre allegare.',
    mail: 'Posta', mailText: 'I tuoi account professionali in un’unica casella.',
    subscriptions: 'Abbonamenti', subscriptionsText: 'Avvisi su ciò che si rinnova, scade o cambia.',
    takeAlong: 'Porta Praxis con te', browser: 'Browser', browserText: 'Installala come app su computer o telefono: accedi e tocca “Installa Praxis”.',
    install: 'Installa come app', androidText: 'Un’app dedicata per telefono e tablet.', apkSoon: 'APK in arrivo',
    desktop: 'Computer', desktopText: 'Versioni per Windows, Linux e macOS.', soon: 'In arrivo',
    principles: 'Principi', confirm: 'Confermi tu', confirmText: 'Praxis prepara e redige. L’invio finale è sempre un tuo gesto.',
    yourData: 'I tuoi dati, la tua infrastruttura', yourDataText: 'Distribuisci Praxis nel tuo account.',
    closed: 'Chiusa per impostazione', closedText: 'Senza configurazione o identità riconosciuta, l’accesso è negato.',
    license: 'Praxis è software libero con licenza AGPL-3.0.', code: 'Codice su GitHub',
  },
};
const tags = { pt: 'pt-BR', en: 'en', it: 'it' };
const nodes = [...document.querySelectorAll('[data-i18n]')];
copy.pt = Object.fromEntries(nodes.map(node => [node.dataset.i18n, node.textContent]));

const still = matchMedia('(prefers-reduced-motion: reduce)');
const stored = () => { try { return localStorage.getItem('praxis-home-lang'); } catch { return null; } };
let lang = 'pt';

function write(next) {
  lang = next;
  document.documentElement.lang = tags[next];
  for (const node of nodes) node.textContent = copy[next][node.dataset.i18n];
  for (const link of document.querySelectorAll('[data-app]')) link.href = next === 'pt' ? '/app' : '/app?lang=' + next;
  for (const button of document.querySelectorAll('[data-lang]')) button.setAttribute('aria-pressed', String(button.dataset.lang === next));
}

// The atoms of every visible element come loose the moment the language changes.
let cloud;
function scatter() {
  cloud?.remove();
  const canvas = cloud = document.createElement('canvas');
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.className = 'atoms';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  const paint = canvas.getContext('2d');
  if (!paint) return;
  paint.scale(scale, scale);
  const visible = nodes.concat([...document.querySelectorAll('.icon, h1, .mark')])
    .map(node => ({ node, box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.width && box.bottom > 0 && box.top < innerHeight);
  const area = visible.reduce((sum, { box }) => sum + box.width * box.height, 0);
  const atoms = [];
  for (const { node, box } of visible) {
    const tone = getComputedStyle(node.closest('[data-tone]') ?? document.body).getPropertyValue('--tone').trim() || '#e9c75b';
    const count = Math.max(8, Math.round(900 * box.width * box.height / area));
    for (let i = 0; i < count; i++) {
      const x = box.left + Math.random() * box.width, y = box.top + Math.random() * box.height;
      const angle = Math.atan2(y - box.top - box.height / 2, x - box.left - box.width / 2) + (Math.random() - .5);
      const speed = 60 + Math.random() * 260;
      atoms.push({ x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed, size: 1 + Math.random() * 2.2,
        tone: Math.random() < .25 ? '#ffffff' : tone, orbit: i % 9 === 0, turn: Math.random() * 6.3 });
    }
  }
  document.body.append(canvas);
  const start = performance.now();
  const frame = now => {
    const t = Math.max(0, now - start) / 1000, life = 1 - t / 1.1;
    paint.clearRect(0, 0, innerWidth, innerHeight);
    if (life <= 0 || canvas !== cloud) { canvas.remove(); return; }
    const drift = (1 - Math.exp(-3 * t)) / 3;
    paint.globalAlpha = life;
    for (const atom of atoms) {
      const x = atom.x + atom.dx * drift, y = atom.y + atom.dy * drift + 40 * t * t;
      paint.fillStyle = paint.strokeStyle = atom.tone;
      paint.beginPath();
      paint.arc(x, y, atom.size, 0, 6.3);
      paint.fill();
      if (!atom.orbit) continue;
      paint.beginPath();
      paint.ellipse(x, y, atom.size * 4, atom.size * 1.6, atom.turn + t * 5, 0, 6.3);
      paint.stroke();
    }
    requestAnimationFrame(frame);
  };
  frame(start);
}

function change(next) {
  if (next === lang) return;
  try { localStorage.setItem('praxis-home-lang', next); } catch {}
  if (still.matches) return write(next);
  scatter();
  write(next);
  for (const node of nodes) node.animate?.(
    [{ opacity: 0, filter: 'blur(6px)', transform: 'translateY(6px)' }, { opacity: 1, filter: 'none', transform: 'none' }],
    { duration: 700, delay: 180, easing: 'ease-out', fill: 'backwards' });
}

const preferred = stored() ?? navigator.language?.slice(0, 2);
write(Object.hasOwn(tags, preferred ?? '') ? preferred : 'pt');
for (const button of document.querySelectorAll('[data-lang]')) button.addEventListener('click', () => change(button.dataset.lang));
document.querySelector('.languages').hidden = false;

if (!still.matches && 'IntersectionObserver' in window) {
  const seen = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add('in'); seen.unobserve(entry.target); }
  }, { threshold: .15 });
  document.querySelectorAll('h2, .grid li, footer').forEach((node, index) => {
    node.classList.add('reveal');
    node.style.setProperty('--wait', (index % 4) * 90 + 'ms');
    seen.observe(node);
  });
  for (const card of document.querySelectorAll('.grid li')) {
    card.addEventListener('pointermove', event => {
      const box = card.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
      card.style.setProperty('--x', x * 100 + '%');
      card.style.setProperty('--y', y * 100 + '%');
      card.style.setProperty('--tilt-x', (.5 - y) * 7 + 'deg');
      card.style.setProperty('--tilt-y', (x - .5) * 7 + 'deg');
    });
    card.addEventListener('pointerleave', () => { card.style.removeProperty('--tilt-x'); card.style.removeProperty('--tilt-y'); });
  }
}

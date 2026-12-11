import { label } from './watchdog-copy.mjs';
import { escape } from './watchdog-forms.mjs';

const scope = '/subscriptions';

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function browserKey(value) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),char => char.charCodeAt(0));
}

async function ready(registration) {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) throw new Error('watchdog_worker_unavailable');
  await new Promise((resolve,reject) => {
    const timeout = setTimeout(() => reject(new Error('watchdog_worker_timeout')),5000);
    worker.addEventListener('statechange',() => {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        clearTimeout(timeout);
        if (worker.state === 'activated') resolve();
        else reject(new Error('watchdog_worker_unavailable'));
      }
    });
  });
}

export async function enablePush(config,mutate) {
  if (!config.enabled || !pushSupported()) throw new Error('push_unavailable');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('push_permission_denied');
  const registration = await navigator.serviceWorker.register('/watchdog-sw.js',{scope});
  await ready(registration);
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly:true,applicationServerKey:browserKey(config.publicKey),
  });
  try {
    await mutate('push','PUT',subscription.toJSON());
  } catch (error) {
    if (!existing) await subscription.unsubscribe().catch(() => {});
    throw error;
  }
}

export async function disablePush(mutate) {
  const registration = await navigator.serviceWorker.getRegistration(scope);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await mutate('push','DELETE',{endpoint:subscription.endpoint});
  await subscription.unsubscribe();
}

export function digestView(digest,dateText) {
  if (!digest) return '';
  return `<section class="watch-financial-section">
    <div class="watch-section-head"><h3>${label('digest')}</h3><time datetime="${escape(digest.created_at)}">${escape(dateText(digest.created_at))}</time></div>
    <div class="watch-window-grid"><div><p>${label('future')}</p><strong>${digest.upcoming}</strong></div>
      <div><p>${label('alerts')}</p><strong>${digest.open_alerts}</strong></div></div>
  </section>`;
}

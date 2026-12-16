type Mutate = (path: string, method: string, body: unknown) => Promise<unknown>;
const scope = '/subscriptions';

export function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function browserKey(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),char => char.charCodeAt(0));
}

async function ready(registration: ServiceWorkerRegistration) {
  if (registration.active) return;
  const worker = registration.installing ?? registration.waiting;
  if (!worker) throw new Error('watchdog_worker_unavailable');
  await new Promise<void>((resolve,reject) => {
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

export async function enablePush(config: {enabled:boolean;publicKey?:string},mutate: Mutate) {
  if (!config.enabled || !pushSupported()) throw new Error('push_unavailable');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('push_permission_denied');
  const registration = await navigator.serviceWorker.register('/watchdog-sw.js',{scope});
  await ready(registration);
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing ?? await registration.pushManager.subscribe({
    userVisibleOnly:true,applicationServerKey:browserKey(config.publicKey!),
  });
  try {
    await mutate('push','PUT',subscription.toJSON());
  } catch (error) {
    if (!existing) await subscription.unsubscribe().catch(() => {});
    throw error;
  }
}

export async function disablePush(mutate: Mutate) {
  const registration = await navigator.serviceWorker.getRegistration(scope);
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await mutate('push','DELETE',{endpoint:subscription.endpoint});
  await subscription.unsubscribe();
}

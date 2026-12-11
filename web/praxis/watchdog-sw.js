self.addEventListener('push', event => {
  let topic = 'watchdog';
  try {
    const data = event.data?.json();
    if (/^[a-z0-9]{32}$/.test(data?.topic ?? '')) topic = data.topic;
  } catch { /* Keep the generic notification tag. */ }
  event.waitUntil(self.registration.showNotification('Praxis · Assinaturas',{
    body:'Há um aviso de renovação na Praxis.',
    tag:topic,
    icon:'/assets/praxis-192.png',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/subscriptions',self.location.origin);
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing = windows.find(client => new URL(client.url).pathname === target.pathname);
    return existing ? existing.focus() : self.clients.openWindow(target.href);
  })());
});

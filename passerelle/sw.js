const CACHES_APPLI = /^mt-shell-v\d+$/;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => e.waitUntil((async () => {
    const cles = await caches.keys();
    await Promise.all(cles.filter((c) => CACHES_APPLI.test(c)).map((c) => caches.delete(c)));
    await self.registration.unregister();
    const fenetres = await self.clients.matchAll({ type: 'window' });
    await Promise.all(fenetres.map((f) => f.navigate(f.url).catch(() => null)));
})()));

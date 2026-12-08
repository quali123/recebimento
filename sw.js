/* Service worker: guarda o app no aparelho para funcionar sem internet.
   Abre sempre do cache (rápido e offline) e busca a versão nova em segundo plano:
   uma atualização publicada chega na abertura seguinte do app.
   Ao publicar mudanças, troque VERSAO para forçar a limpeza do cache antigo. */
const VERSAO = 'rr-v2';
const ARQUIVOS = ['./', './index.html', './app.js', './logo-data.js', './manifest.webmanifest',
  './vendor/jspdf.umd.min.js', './vendor/jspdf.plugin.autotable.min.js',
  './fonts/exo2-400.ttf', './fonts/exo2-600.ttf', './fonts/exo2-700.ttf', './fonts/exo2-800.ttf', './fonts/exo2-pdf.js',
  './img/logo-alicerce.png', './img/icon-192.png', './img/icon-512.png', './img/icon-maskable-512.png', './img/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSAO).then(async cache => {
    const guardado = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./index.html') : undefined);
    const rede = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => undefined);
    if (guardado) { e.waitUntil(rede); return guardado; }
    return (await rede) || new Response('Sem conexão', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});

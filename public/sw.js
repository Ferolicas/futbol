// CFanalisis Service Worker — push + renovación de suscripción.
// Acción directa para abrir el partido.

// Activación inmediata: el SW nuevo toma efecto sin esperar a cerrar pestañas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// VAPID key (base64url) → Uint8Array para pushManager.subscribe.
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

self.addEventListener('push', event => {
  const data = (() => { try { return event.data?.json() || {}; } catch { return {}; } })();
  const tag = data.tag || 'partido';
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'CFanalisis', {
      body: data.body || '',
      icon: data.icon || '/cf-icon-192.png',
      // Android exige un badge monocromo con transparencia; usar el icono
      // cuadrado completo aquí lo convertiría en un bloque blanco.
      badge: data.badge || '/cf-notification-badge.png',
      tag,
      // Si completa un aviso que ya se mostró (quién ha marcado), lo cambia sin volver a sonar.
      ...(data.completa ? { silent: true } : { renotify: true, vibrate: [200, 100, 200] }),
      timestamp: data.timestamp ? Date.parse(data.timestamp) : Date.now(),
      lang: 'es',
      dir: 'ltr',
      actions: [{ action: 'open', title: 'Ver partido' }],
      data: { url: data.url || '/' },
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      // Si ya está abierta, se lleva al partido del aviso.
      for (const client of list) {
        if ('focus' in client) return client.focus().then(c => ('navigate' in c ? c.navigate(url) : c)).catch(() => clients.openWindow(url));
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

// ── RENOVACIÓN AUTOMÁTICA ──────────────────────────────────────────────────
// El navegador dispara 'pushsubscriptionchange' cuando rota o caduca la
// suscripción (típico con permisos aprobados hace mucho). Sin este handler la
// suscripción muere en silencio. Aquí re-suscribimos y lo guardamos en el
// servidor, intentando dos rutas para garantizar la renovación:
//   1) /api/push/renew con el endpoint VIEJO → swap sin requerir sesión (el
//      endpoint viejo basta como prueba de propiedad; útil si la cookie de
//      sesión ya expiró en la PWA dormida).
//   2) /api/push/subscribe autenticado (cookies) como respaldo.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      // Clave VAPID desde el servidor (el SW no tiene acceso al env).
      const keyRes = await fetch('/api/push/subscribe', { method: 'GET' });
      const { vapidPublicKey } = await keyRes.json().catch(() => ({}));
      if (!vapidPublicKey) return;

      const oldEndpoint = event.oldSubscription?.endpoint || null;

      const newSub = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });

      // Ruta 1: swap por endpoint viejo (no requiere auth).
      if (oldEndpoint) {
        await fetch('/api/push/renew', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ oldEndpoint, subscription: newSub }),
        }).catch(() => {});
      }
      // Ruta 2: guardar autenticado (respaldo; dedup por endpoint en servidor).
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSub),
      }).catch(() => {});
    } catch (e) {
      // best-effort: si falla, la re-validación al abrir la app lo recupera.
    }
  })());
});

// Suscribe este navegador a los avisos. Pide permiso, así que solo se llama al tocar un botón.
export async function activarAvisos() {
  if (window.ReactNativeWebView) return { ok: true }; // en la app los avisos los gestiona el móvil
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return { ok: false, error: 'Este navegador no admite avisos. En iPhone, añade la página a la pantalla de inicio.' };
  if (Notification.permission === 'denied') return { ok: false, error: 'Los avisos están bloqueados en tu navegador. Actívalos en sus ajustes.' };
  try {
    await navigator.serviceWorker.register('/sw.js'); const registro = await navigator.serviceWorker.ready;
    let s = await registro.pushManager.getSubscription();
    if (!s) {
      if ((await Notification.requestPermission()) !== 'granted') return { ok: false, error: 'Permite los avisos en tu navegador.' };
      const { vapidPublicKey } = await (await fetch('/api/push/subscribe')).json(); if (!vapidPublicKey) return { ok: false, error: 'Los avisos no están disponibles ahora.' };
      const b = (vapidPublicKey + '='.repeat((4 - (vapidPublicKey.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
      s = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(b), (c) => c.charCodeAt(0)) });
    }
    const r = await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
    return r.ok ? { ok: true } : { ok: false, error: 'No se pudieron activar los avisos.' };
  } catch { return { ok: false, error: 'No se pudieron activar los avisos.' }; }
}

// Validadores puros para datos que llegan del cliente. Sin dependencias, para
// poder usarlos igual en rutas, en el cliente y en los tests.

/**
 * Destino interno seguro tras el login. Devuelve `ruta?query#hash` solo si el
 * valor, resuelto como URL, sigue en el mismo origen. «//host», «/\host» y
 * «/<tab>/host» empiezan por «/» pero el navegador los resuelve a otro sitio.
 */
export function safeInternalPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const base = 'https://interno.invalid';
  let url;
  try { url = new URL(value, base); } catch { return null; }
  if (url.origin !== base) return null;
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  return path;
}

// Servicios de notificaciones push de los navegadores. El servidor hace un
// POST a la URL que registra el cliente, así que solo se aceptan estos hosts
// (si no, el endpoint serviría para lanzar peticiones a cualquier destino).
const PUSH_SERVICE_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

export function isPushServiceEndpoint(value) {
  let url;
  try { url = new URL(String(value)); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOSTS.some(pattern => pattern.test(host));
}

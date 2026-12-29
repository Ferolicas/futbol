const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');
const { NextRequest } = require('next/server');

// Next resuelve «next/server» sin extensión; Node, no.
registerHooks({ resolve: (ruta, contexto, sigue) => sigue(ruta === 'next/server' ? 'next/server.js' : ruta, contexto) });

const pide = async (ruta, { host = 'cfanalisis.com', ...opciones } = {}) => {
  const { proxy } = await import(pathToFileURL(path.join(__dirname, '../proxy.js')));
  return proxy(new NextRequest(`https://${host}${ruta}`, { ...opciones, headers: { host, ...opciones.headers } }));
};

test('desde fuera, cualquier página dice solo «Sin conexión»', async () => {
  for (const ruta of ['/', '/futbol', '/sign-in', '/planes', '/admin', '/ferney', '/terminos', '/no-existe', '/?partido=1']) {
    const r = await pide(ruta); const html = await r.text();
    assert.equal(r.status, 503, ruta); assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(html.replace(/<style>.*?<\/style>|<title>.*?<\/title>|<[^>]+>|\s+/gs, ' ').trim(), 'Sin conexión', ruta);
  }
});

test('las rutas de /api siguen pasando', async () => {
  for (const ruta of ['/api/health', '/api/pro/directo?deporte=nba', '/api/webhook']) assert.equal((await pide(ruta)).headers.get('x-middleware-next'), '1', ruta);
});

test('el propio servidor sigue viendo las páginas, para comprobarlas en cada despliegue', async () => {
  assert.equal((await pide('/', { host: '127.0.0.1:3000' })).headers.get('x-middleware-next'), '1');
  assert.equal((await pide('/', { host: '127.0.0.1.otro.com' })).status, 503);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('la sesión dura 400 días y se renueva al abrir la web o la app', () => {
  assert.match(read('lib/auth-session.js'), /SESSION_MAX_AGE = 400 \* 24 \* 60 \* 60/);
  assert.match(read('app/api/auth/session/route.js'), /await renewSession\(\)/);
});

test('un fallo del servidor no se comunica como sesión cerrada', () => {
  assert.match(read('app/api/auth/session/route.js'), /status: 503/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el deploy queda bloqueado por tests, auditoría y build', () => {
  const deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /needs: quality/);
  assert.match(deploy, /npm audit --omit=dev --audit-level=high/);
  assert.match(deploy, /npm test/);
  assert.match(deploy, /npm run build/);
  assert.match(deploy, /apps\/pro-worker\/test/);
});

test('DAST y carga solo entran a staging privado por túnel', () => {
  const dast = read('.github/workflows/dast.yml');
  const load = read('.github/workflows/load.yml');
  const script = read('tests/load/staging-smoke.js');
  for (const source of [dast, load]) {
    assert.match(source, /-L 3100:127\.0\.0\.1:3100/);
    assert.match(source, /StrictHostKeyChecking=yes/);
  }
  assert.equal(script.includes("baseUrl !== 'http://127.0.0.1:3100'"), true);
  assert.match(script, /vus > 10/);
});

test('staging no hereda secretos LIVE y solo escucha en loopback', () => {
  const provision = read('scripts/vps/provision-staging.sh');
  const deploy = read('scripts/vps/deploy-staging.sh');
  assert.match(provision, /STRIPE_SECRET_KEY=/);
  assert.match(provision, /MERCADOPAGO_ACCESS_TOKEN=/);
  assert.match(provision, /LOCAL_REDIS_DB=15/);
  assert.match(deploy, /HOSTNAME: '127\.0\.0\.1'/);
  assert.match(deploy, /PORT: 3100/);
});

test('la copia diaria conserva redundancia y no duplica el mismo día', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync('python3', ['tests/operations/holding_backup_test.py'], { cwd: root });
  const drill = read('scripts/vps/restore_drill.sh');
  assert.match(drill, /DRILL_DB=cfanalisis_restore_drill/);
  assert.doesNotMatch(drill, /DRILL_DB=cfanalisis(?:\s|$)/);
});

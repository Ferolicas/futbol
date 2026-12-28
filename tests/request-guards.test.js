const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('el destino tras el login nunca sale del sitio', async () => {
  const { safeInternalPath } = await import('../lib/request-guards.js');
  assert.equal(safeInternalPath('/dashboard'), '/dashboard');
  assert.equal(safeInternalPath('/dashboard/match/12?tab=stats#top'), '/dashboard/match/12?tab=stats#top');
  for (const hostile of [
    '//evil.example', '/\\evil.example', '/\t/evil.example', '/%09/evil.example/..//evil.example',
    'https://evil.example', 'javascript:alert(1)', '', null, undefined, 42,
  ]) {
    const result = safeInternalPath(hostile);
    if (result !== null) {
      // Lo que se acepte tiene que seguir siendo una ruta del propio origen.
      assert.equal(new URL(result, 'https://cfanalisis.com').origin, 'https://cfanalisis.com', String(hostile));
      assert.ok(!result.startsWith('//'), String(hostile));
    }
  }
  assert.equal(safeInternalPath('//evil.example'), null);
  assert.equal(safeInternalPath('/\\evil.example'), null);
  assert.equal(safeInternalPath('/\t/evil.example'), null);
  assert.equal(safeInternalPath('https://evil.example'), null);
});

test('la consulta del país tiene límite por IP', () => {
  assert.match(read('app/api/detect-country/route.js'), /redisRateLimit\('detect-country', clientIp\(request\)/);
});

test('Stripe recibe la unidad mínima correcta en cada divisa', async () => {
  const { toStripeMinorUnits } = await import('../lib/stripe-amount.js');
  assert.equal(toStripeMinorUnits(35.6, 'EUR'), 3560);
  assert.equal(toStripeMinorUnits(35.6, 'usd'), 3560);
  assert.equal(toStripeMinorUnits(5800.4, 'JPY'), 5800);
  // Tres decimales: 11.234 KWD son 11230 milésimas (último dígito 0), no 1123.
  assert.equal(toStripeMinorUnits(11.234, 'KWD'), 11230);
  assert.equal(toStripeMinorUnits(13.5, 'BHD'), 13500);
  for (const code of ['BHD', 'JOD', 'KWD', 'OMR', 'TND']) {
    const minor = toStripeMinorUnits(20, code);
    assert.equal(minor, 20000, code);
    assert.equal(minor % 10, 0, code);
  }
  // Dos decimales pero solo unidades enteras.
  assert.equal(toStripeMinorUnits(14230.6, 'HUF'), 1423100);
  assert.equal(toStripeMinorUnits(5199.4, 'ISK'), 519900);
  assert.throws(() => toStripeMinorUnits(10, 'EURO'));
  assert.throws(() => toStripeMinorUnits(0, 'EUR'));
  assert.throws(() => toStripeMinorUnits(NaN, 'EUR'));
  const stripe = read('lib/stripe.js');
  assert.doesNotMatch(stripe, /Math\.round\(conv\.amount \* 100\)/);
  assert.match(stripe, /toStripeMinorUnits\(conv\.amount, chargeCurrency\)/);
});

test('un bloqueo de login vencido reinicia el contador de fallos', () => {
  const auth = read('lib/auth-pg.js');
  assert.match(auth, /const lockExpired = Boolean\(user\.locked_until\) && new Date\(user\.locked_until\) <= new Date\(\);/);
  assert.match(auth, /const newAttempts = \(lockExpired \? 0 : \(user\.failed_login_attempts \|\| 0\)\) \+ 1;/);
});

test('solo se registran endpoints de servicios push reales', async () => {
  const { isPushServiceEndpoint } = await import('../lib/request-guards.js');
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc', 'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ]) assert.equal(isPushServiceEndpoint(ok), true, ok);
  for (const bad of [
    'https://evil.example/hook', 'http://fcm.googleapis.com/fcm/send/abc', 'https://fcm.googleapis.com.evil.example/x',
    'https://127.0.0.1/x', 'https://user:pass@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'no-es-url', null,
  ]) assert.equal(isPushServiceEndpoint(bad), false, String(bad));
  assert.match(read('app/api/push/subscribe/route.js'), /refine\(isPushServiceEndpoint/);
  assert.match(read('app/api/push/renew/route.js'), /refine\(isPushServiceEndpoint/);
  assert.match(read('app/api/push/test/route.js'), /redisRateLimit\('push-test', user\.id/);
});

test('controles de abuso y de sesión añadidos en la auditoría', () => {
  assert.match(read('app/api/mercadopago/webhook/route.js'), /signatureValid !== true && process\.env\.MP_ENV !== 'sandbox'/);
  const mfa = read('lib/auth-mfa.js');
  assert.ok(mfa.indexOf('redisIncr(mfaAttemptsKey(challenge)') < mfa.indexOf('timingSafeEqual(supplied, expected)'));
  assert.match(mfa, /attempts === null \|\| attempts > MFA_MAX_ATTEMPTS/);
  const verify = read('app/api/auth/verify-email/route.js');
  assert.match(verify, /if \(!privileged\) await createAuthenticatedSession/);
  assert.match(read('proxy.js'), /'\/api\/:path\*'/);
});

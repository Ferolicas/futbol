import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

/**
 * Middleware — una sola responsabilidad ahora:
 *   - Validar la sesión PG (cookie JWT __Host-cf_session) + bloqueo de páginas
 *     protegidas sin sesión.
 *
 * La protección contra fuerza bruta de los endpoints públicos sensibles (login,
 * register, forgot/reset password) vive en cada handler con `redisRateLimit`
 * (lib/ratelimit-redis.js).
 *
 * Auth nativo PG (Fase 2.5): la cookie cf_session es un JWT HS256 firmado
 * con AUTH_JWT_SECRET. Lo verificamos aquí con `jose` (Edge-compatible) SIN
 * tocar la BD — solo validamos firma + expiry. La validación de que la
 * sesión sigue viva en auth_sessions (revocación) la hacen los layouts/rutas
 * vía getCurrentUser(), que sí corren en Node y pueden hablar con el VPS PG.
 *
 * Los checks de plan activo y rol admin se hacen en los layouts
 * (`app/admin/layout.js`).
 */

const COOKIE_NAME = process.env.NODE_ENV === 'production' ? '__Host-cf_session' : 'cf_session_dev';
const LEGACY_COOKIE_NAME = 'cf_session';
const JWT_ISSUER = 'cfanalisis.com';
const JWT_AUDIENCE = 'cfanalisis-web';

function contentSecurityPolicy(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://js.stripe.com https://sdk.mercadopago.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self' https://api.stripe.com https://r.stripe.com https://m.stripe.network https://api.mercadopago.com https://*.mercadopago.com",
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://*.stripe.com https://*.mercadopago.com https://*.mercadolibre.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    ...(process.env.NODE_ENV === 'production' ? ["upgrade-insecure-requests"] : []),
  ].join('; ');
}

function csrfRejected(request) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return false;
  if (!request.nextUrl.pathname.startsWith('/api/')) return false;
  const hasSession = request.cookies.has(COOKIE_NAME) || request.cookies.has(LEGACY_COOKIE_NAME);
  if (!hasSession) return false;

  const origin = request.headers.get('origin');
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  const allowed = new Set([
    request.nextUrl.origin,
    'https://cfanalisis.com',
    'https://www.cfanalisis.com',
    ...(configured ? [configured.replace(/\/$/, '')] : []),
  ]);
  if (origin && !allowed.has(origin.replace(/\/$/, ''))) return true;
  return !origin && request.headers.get('sec-fetch-site') === 'cross-site';
}

function getJwtSecrets() {
  const current = process.env.AUTH_JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!current || current.length < 32) return [];
  const values = [current];
  const previous = process.env.AUTH_JWT_SECRET_PREVIOUS;
  if (previous?.length >= 32 && previous !== current) values.push(previous);
  return values.map(value => new TextEncoder().encode(value));
}

// Verifica el JWT de sesión (firma + expiry). Devuelve el payload {uid,sid}
// o null. NO consulta la BD — Edge runtime no puede hablar con el VPS PG.
async function verifySessionToken(token) {
  if (!token) return null;
  for (const secret of getJwtSecrets()) {
    try {
      const { payload } = await jwtVerify(token, secret, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      return payload;
    } catch {
      // Probar la clave anterior únicamente durante la ventana de transición.
    }
  }
  return null;
}

// Lo único que enseña la web: ninguna página llega a cargarse. Las rutas de /api siguen igual (app móvil, pagos, avisos).
// 503: los buscadores lo toman como algo temporal y no quitan las páginas.
const SIN_CONEXION = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#000000"><title>Sin conexión</title>
<style>html,body{height:100%;margin:0;background:#000}body{display:grid;place-items:center;color:#fff;font:700 clamp(30px,9vw,64px)/1.2 system-ui,sans-serif;text-align:center}</style></head>
<body><h1 style="margin:0;font:inherit">Sin conexión</h1></body></html>`;
const sinConexion = () => new Response(SIN_CONEXION, { status: 503, headers: {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
} });
// El propio servidor (check-web-release.cjs, en cada despliegue) sí ve las páginas, para seguir comprobándolas. De fuera se llega siempre con el dominio.
const deDentro = (request) => /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(request.headers.get('host') ?? '');

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  if (csrfRejected(request)) {
    return Response.json({ error: 'Origen no permitido' }, { status: 403 });
  }
  if (!deDentro(request) && pathname !== '/api' && !pathname.startsWith('/api/')) return sinConexion();

  const nonce = crypto.randomUUID().replaceAll('-', '');
  const csp = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  // ── Validar sesión PG (cookie JWT) — solo firma + expiry, sin DB ──
  const token = request.cookies.get(COOKIE_NAME)?.value || null;
  const payload = await verifySessionToken(token);
  const userId = payload?.uid || null;

  // ── Bloqueo de páginas protegidas sin sesión ──
  const protectedPaths = ['/admin', '/ferney'];
  const needsAuth = protectedPaths.some(p => pathname === p || pathname.startsWith(`${p}/`));
  if (needsAuth && !userId) {
    const destination = `${pathname}${request.nextUrl.search}`;
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    url.search = '';
    url.searchParams.set('redirect_url', destination);
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|css|js|map|woff2?|ttf)$).*)',
    // Las rutas de API pasan siempre por aquí, aunque acaben en una extensión
    // de archivo: si no, `POST /api/lo-que-sea/1.png` esquivaba el control de origen.
    '/api/:path*',
  ],
};

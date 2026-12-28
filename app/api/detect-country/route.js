import { resolvePaymentGeo } from '../../../lib/payment-geo';
import { clientIp, redisRateLimit } from '../../../lib/ratelimit-redis';

export async function GET(request) {
  // Cada llamada sin cabecera de país consulta un servicio externo de
  // geolocalización con cuota. Sin límite, cualquiera podía agotarla y forzar
  // el fallback que toma país y divisa de lo que diga el cliente.
  const rl = await redisRateLimit('detect-country', clientIp(request), 30, 60);
  if (!rl.success) {
    return Response.json({ error: 'Demasiadas solicitudes. Espera un momento.' }, { status: 429 });
  }
  const geo = await resolvePaymentGeo(request);
  return Response.json({ countryCode: geo.country, currency: geo.currency });
}

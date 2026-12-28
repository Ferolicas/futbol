import { clientIp, redisRateLimit } from '../../../../lib/ratelimit-redis';
import { buscarPartidos, esDeporte } from '../../../pro/_lib/partidos';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const limite = await redisRateLimit('pro-buscar', clientIp(request), 60, 60);
  if (!limite.success) return Response.json({ error: 'Demasiadas búsquedas. Espera un momento.' }, { status: 429 });
  const { searchParams } = new URL(request.url);
  const deportes = (searchParams.get('deportes') ?? '').split(',').filter(esDeporte);
  return Response.json({ partidos: await buscarPartidos(searchParams.get('q'), deportes) }, { headers: { 'Cache-Control': 'private, no-store' } });
}

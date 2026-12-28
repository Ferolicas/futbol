import { z } from 'zod';
import { clientIp, redisRateLimit } from '../../../../lib/ratelimit-redis';
import { liquidados, rendimiento } from '../../../pro/_lib/liquidados';
import { esDeporte, normalizarTexto } from '../../../pro/_lib/partidos';

export const dynamic = 'force-dynamic';

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const filtros = z.object({ deporte: z.string().refine(esDeporte).optional(), desde: FECHA, hasta: FECHA, texto: z.string().trim().max(80).optional(), resultado: z.enum(['acierto', 'fallo']).optional(), pagina: z.coerce.number().int().min(1).max(10000).default(1) });

export async function GET(request) {
  const f = filtros.safeParse(Object.fromEntries(new URL(request.url).searchParams)); if (!f.success) return Response.json({ error: 'Filtros no válidos' }, { status: 400 });
  if (!(await redisRateLimit('rendimiento', clientIp(request), 60, 60)).success) return Response.json({ error: 'Demasiadas consultas. Inténtalo en un minuto.' }, { status: 429 });
  return Response.json(rendimiento(await liquidados(), { ...f.data, normalizar: normalizarTexto }), { headers: { 'Cache-Control': 'public, max-age=60' } });
}

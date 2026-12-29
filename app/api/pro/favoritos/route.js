import { z } from 'zod';
import { getCurrentUser } from '../../../../lib/auth-pg';
import { pgQuery } from '../../../../lib/db';
import { redisRateLimit } from '../../../../lib/ratelimit-redis';
import { limpiarAvisos } from '../../../../apps/pro-worker/src/avisos-opciones.mjs';
import { esDeporte, partidosPorClave } from '../../../pro/_lib/partidos';

export const dynamic = 'force-dynamic';

const cuerpo = z.object({ deporte: z.string().refine(esDeporte), partido_id: z.number().int().positive(), avisos: z.array(z.string().max(30)).max(20).optional() }).strict();
const noAutorizado = () => Response.json({ error: 'No autorizado' }, { status: 401 });

export async function GET() {
  const user = await getCurrentUser(); if (!user) return noAutorizado();
  const { rows } = await pgQuery('SELECT deporte, partido_id::float8 AS partido_id, avisos FROM pro_favoritos WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200', [user.id]);
  const partidos = await partidosPorClave(rows);
  return Response.json({ favoritos: rows.map((r) => ({ ...r, partido: partidos.get(`${r.deporte}:${r.partido_id}`) ?? null })).filter((r) => r.partido && r.partido.estado !== 'final') }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function leer(request) {
  const user = await getCurrentUser(); if (!user) return { error: noAutorizado() };
  if (!(await redisRateLimit('pro-favoritos', user.id, 60, 60)).success) return { error: Response.json({ error: 'Demasiadas solicitudes.' }, { status: 429 }) };
  const r = cuerpo.safeParse(await request.json().catch(() => null));
  return r.success ? { user, ...r.data } : { error: Response.json({ error: 'Solicitud no válida' }, { status: 400 }) };
}

export async function POST(request) {
  const { error, user, deporte, partido_id: id, avisos } = await leer(request); if (error) return error;
  const partido = (await partidosPorClave([{ deporte, partido_id: id }])).get(`${deporte}:${id}`); if (!partido) return Response.json({ error: 'Partido no encontrado' }, { status: 404 });
  if (partido.estado === 'final') return Response.json({ error: 'Este partido ya ha terminado.' }, { status: 409 });
  const elegidos = limpiarAvisos(deporte, avisos);
  await pgQuery(`INSERT INTO pro_favoritos (user_id, deporte, partido_id, avisos) VALUES ($1,$2,$3,$4::text[])
    ON CONFLICT (user_id, deporte, partido_id) DO UPDATE SET avisos = EXCLUDED.avisos`, [user.id, deporte, id, elegidos]);
  return Response.json({ ok: true, avisos: elegidos });
}

export async function DELETE(request) {
  const { error, user, deporte, partido_id: id } = await leer(request); if (error) return error;
  await pgQuery('DELETE FROM pro_favoritos WHERE user_id = $1 AND deporte = $2 AND partido_id = $3', [user.id, deporte, id]);
  return Response.json({ ok: true });
}

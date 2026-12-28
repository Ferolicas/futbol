import { z } from 'zod';
import { getCurrentUser } from '../../../../lib/auth-pg';
import { pgQuery } from '../../../../lib/db';
import { redisRateLimit } from '../../../../lib/ratelimit-redis';
import { esDeporte } from '../../../pro/_lib/partidos';

export const dynamic = 'force-dynamic';

const seleccion = z.object({
  clave: z.string().max(80), deporte: z.string().refine(esDeporte), partido_id: z.number().int().positive(), partido: z.string().min(1).max(200), inicio: z.string().max(40),
  jugador: z.string().max(120).nullable(), titulo: z.string().min(1).max(200), mercado: z.string().max(120), porcentaje: z.number().min(0).max(1).nullable(), cuota: z.number().min(1).max(1000),
});
const nueva = z.object({ selecciones: z.array(seleccion).min(1).max(30) }).strict().refine((x) => new Set(x.selecciones.map((s) => `${s.deporte}:${s.partido_id}`)).size === x.selecciones.length);
const noAutorizado = () => Response.json({ error: 'No autorizado' }, { status: 401 });

export async function GET() {
  const user = await getCurrentUser(); if (!user) return noAutorizado();
  const { rows } = await pgQuery('SELECT id, nombre, selecciones, cuota, created_at FROM pro_combinadas WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [user.id]);
  return Response.json({ combinadas: rows }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request) {
  const user = await getCurrentUser(); if (!user) return noAutorizado();
  if (!(await redisRateLimit('pro-combinadas', user.id, 30, 60)).success) return Response.json({ error: 'Demasiadas solicitudes.' }, { status: 429 });
  const r = nueva.safeParse(await request.json().catch(() => null)); if (!r.success) return Response.json({ error: 'Combinada no válida' }, { status: 400 });
  const { selecciones } = r.data; const cuota = selecciones.reduce((a, s) => a * s.cuota, 1);
  const fecha = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Madrid' });
  const { rows: [{ n }] } = await pgQuery('SELECT count(*)::int AS n FROM pro_combinadas WHERE user_id = $1', [user.id]);
  const { rows: [fila] } = await pgQuery('INSERT INTO pro_combinadas (user_id, nombre, selecciones, cuota) VALUES ($1,$2,$3,$4) RETURNING id, nombre, selecciones, cuota, created_at', [user.id, `Combinada ${n + 1} · ${fecha}`, JSON.stringify(selecciones), cuota]);
  return Response.json({ combinada: fila });
}

export async function DELETE(request) {
  const user = await getCurrentUser(); if (!user) return noAutorizado();
  const r = z.object({ id: z.string().uuid() }).strict().safeParse(await request.json().catch(() => null)); if (!r.success) return Response.json({ error: 'Solicitud no válida' }, { status: 400 });
  await pgQuery('DELETE FROM pro_combinadas WHERE id = $1 AND user_id = $2', [r.data.id, user.id]);
  return Response.json({ ok: true });
}

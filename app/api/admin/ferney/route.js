// Panel /ferney: estado del motor de PRO (turnos de análisis, picks de hoy, ciclos y errores).
import { z } from 'zod';
import { getUserProfile } from '../../../../lib/supabase-auth';
import { logAction } from '../../../../lib/audit';
import { jsonError } from '../../../../lib/api-error';
import { TURNOS } from '../../../../apps/pro-worker/src/turnos.mjs';
import { datosPro } from '../../../pro/_lib/datos';
import { proPool } from '../../../pro/_lib/db';
import { nombreDeporte } from '../../../pro/_lib/telegram';
import { picksDe } from '../../../pro/textos';

export const dynamic = 'force-dynamic';

const IDS = ['nba', 'ncaab', 'futbol', 'nfl', 'ncaaf', 'nhl', 'ncaah', 'mlb', 'ncaabe'];
const hoyMadrid = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const clave = (deporte, h) => `analisis-${deporte}:${hoyMadrid()}-${String(h).padStart(2, '0')}`;
async function administrador() { const p = await getUserProfile(); return p && ['admin', 'owner'].includes(p.role) ? p : null; }

export async function GET() {
  if (!await administrador()) return Response.json({ error: 'No autorizado' }, { status: 401 });
  try {
    const pool = proPool(); const hoy = hoyMadrid();
    const [tareas, uso, ciclos, errores, datos] = await Promise.all([
      pool.query('SELECT clave, ejecutada_en, detalle FROM tareas WHERE clave LIKE $1', [`analisis-%:${hoy}-%`]),
      pool.query("SELECT llamadas FROM fut_uso_api WHERE fecha = (now() AT TIME ZONE 'UTC')::date"),
      pool.query('SELECT nombre, ultima, ms, error FROM motor_ciclos ORDER BY nombre'),
      pool.query("SELECT mensaje, count(*)::int AS veces, max(creado) AS ultima FROM motor_errores WHERE (creado AT TIME ZONE 'Europe/Madrid')::date = $1 GROUP BY mensaje ORDER BY max(creado) DESC LIMIT 100", [hoy]),
      Promise.all(IDS.map((d) => datosPro(d, null))),
    ]);
    const hechas = new Map(tareas.rows.map((t) => [t.clave, t]));
    const deportes = IDS.map((id, i) => {
      const partidos = datos[i].partidos; const ids = new Set(partidos.map((p) => p.id)); const picks = picksDe(datos[i]).filter((p) => ids.has(p.partido_id)); const n = (e) => picks.filter((p) => p.estado === e).length;
      const fin = new Set(partidos.filter((p) => p.estado === 'final').map((p) => p.id)); const suma = (f) => datos[i].conteo.reduce((t, c) => t + f(c), 0); // el fútbol trae los picks al abrir cada partido: aquí, cuántos hay
      return {
        id, nombre: nombreDeporte(id), partidos: partidos.length, terminados: partidos.filter((p) => p.estado === 'final').length, ...(id === 'futbol' ? { picks: suma((c) => c.picks), aciertos: suma((c) => c.aciertos), fallos: suma((c) => c.fallos), pendientes: suma((c) => (fin.has(c.partido_id) ? 0 : c.picks - c.aciertos - c.fallos)) } : { picks: picks.length, aciertos: n('acierto'), fallos: n('fallo'), pendientes: n('activa') }),
        turnos: TURNOS.map((hora) => { const t = hechas.get(clave(id, hora)); return { hora, hecho: t?.ejecutada_en ?? null, error: t?.detalle?.errores?.slice(0, 3).join(' | ') || null }; }),
      };
    });
    return Response.json({ ts: new Date().toISOString(), turnos: TURNOS, deportes, apiFutbol: uso.rows[0]?.llamadas ?? 0, ciclos: ciclos.rows, errores: errores.rows }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return jsonError(e); }
}

// Repite el análisis completo de hoy de un deporte: el motor lo recoge en su siguiente vuelta.
export async function POST(request) {
  const admin = await administrador(); if (!admin) return Response.json({ error: 'No autorizado' }, { status: 401 });
  const r = z.object({ deporte: z.enum(IDS) }).safeParse(await request.json().catch(() => null)); if (!r.success) return Response.json({ error: 'Deporte no válido' }, { status: 400 });
  try {
    const { rowCount } = await proPool().query('DELETE FROM tareas WHERE clave = ANY($1)', [TURNOS.map((h) => clave(r.data.deporte, h))]);
    logAction({ userId: admin.id, userEmail: admin.email, action: 'pro-analizar', entity: 'deporte', entityId: r.data.deporte, payload: { turnos: rowCount }, request }).catch(() => {});
    return Response.json({ ok: true });
  } catch (e) { return jsonError(e); }
}

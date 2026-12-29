// Avisos a los móviles de los partidos favoritos. Los favoritos y los dispositivos están en la base de usuarios (USUARIOS_DATABASE_URL); los partidos, en la de PRO.
import pg from 'pg';
import webpush from 'web-push';
import { q } from './db.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { favoritosTerminados, quitarFavoritos } from './favoritos.mjs';
import { METRICAS, eventosEntre, losSuyos } from './avisos-eventos.mjs';

const { USUARIOS_DATABASE_URL, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
const activo = !!(USUARIOS_DATABASE_URL && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
const usuarios = activo ? new pg.Pool({ connectionString: USUARIOS_DATABASE_URL, max: 2 }) : null;
if (activo) webpush.setVapidDetails(VAPID_SUBJECT || 'mailto:info@cfanalisis.com', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
else console.error('avisos: faltan USUARIOS_DATABASE_URL o las claves VAPID; no se envía ninguno');
export const cerrarAvisos = () => usuarios?.end();

const RECIENTES = `created_at > now() - interval '30 days'`;
export async function favoritosDe(deporte) {
  if (!activo) return [];
  return (await usuarios.query(`SELECT DISTINCT partido_id FROM pro_favoritos WHERE deporte = $1 AND cardinality(avisos) > 0 AND ${RECIENTES}`, [deporte])).rows.map((r) => Number(r.partido_id));
}

// Partidos favoritos en juego o recién terminados, con todo lo que hace falta para comparar.
const VENTANA = `p.estado IN ('en_juego','final') AND p.inicio > now() - interval '12 hours'`;
async function lecturas(deporte, ids) {
  const m = new Map();
  if (deporte === 'futbol') {
    const { rows } = await q(`SELECT p.id, p.estado, p.goles_local, p.goles_visitante, p.local_id, p.visitante_id, l.nombre AS local, v.nombre AS visitante FROM fut_partidos p JOIN fut_equipos l ON l.id = p.local_id JOIN fut_equipos v ON v.id = p.visitante_id WHERE p.id = ANY($1) AND ${VENTANA}`, [ids]);
    const suyos = rows.map((r) => r.id);
    const [{ rows: ev }, { rows: es }] = await Promise.all([q('SELECT * FROM fut_eventos WHERE partido_id = ANY($1) ORDER BY minuto, extra NULLS FIRST, id', [suyos]), q('SELECT * FROM fut_estadisticas_equipo WHERE partido_id = ANY($1)', [suyos])]);
    for (const p of rows) {
      const nombre = (id) => (id === p.local_id ? p.local : id === p.visitante_id ? p.visitante : null); const est = (id) => es.find((x) => Number(x.partido_id) === p.id && x.equipo_id === id);
      const a = est(p.local_id); const b = est(p.visitante_id);
      m.set(p.id, {
        estado: p.estado, periodo: 0, marcador: [p.goles_local, p.goles_visitante], equipos: [p.local, p.visitante], jugadores: {},
        eventos: ev.filter((e) => Number(e.partido_id) === p.id).map((e) => JSON.stringify({ m: e.extra ? `${e.minuto}+${e.extra}` : `${e.minuto}`, tipo: e.tipo, detalle: e.detalle, jugador: e.jugador, asistente: e.asistente, equipo: nombre(e.equipo_id) })),
        totales: a && b ? Object.fromEntries(['corners', 'tiros', 'tiros_puerta', 'faltas'].filter((k) => a[k] !== null && b[k] !== null).map((k) => [k, [a[k], b[k]]])) : {},
      });
    }
    return m;
  }
  const espn = !!DEPORTES_ESPN[deporte]; const pre = espn ? 'dep_' : deporte === 'ncaab' ? 'ncaab_' : ''; const dep = (x, y) => (espn ? `${x}.deporte = ${y}.deporte AND ` : '');
  const { rows } = await q(`SELECT p.id, p.estado, p.periodo, p.puntos_local, p.puntos_visitante, l.nombre AS local, v.nombre AS visitante FROM ${pre}partidos p JOIN ${pre}equipos l ON ${dep('l', 'p')}l.id = p.local_id JOIN ${pre}equipos v ON ${dep('v', 'p')}v.id = p.visitante_id WHERE p.id = ANY($1) AND ${VENTANA}${espn ? ' AND p.deporte = $2' : ''}`, espn ? [ids, deporte] : [ids]);
  const { rows: jug } = await q(`SELECT jp.*, j.nombre FROM ${pre}jugador_partido jp JOIN ${pre}jugadores j ON ${dep('j', 'jp')}j.id = jp.jugador_id WHERE jp.partido_id = ANY($1)${espn ? ' AND jp.deporte = $2' : ''}`, espn ? [rows.map((r) => r.id), deporte] : [rows.map((r) => r.id)]);
  for (const p of rows) m.set(p.id, { estado: p.estado, periodo: p.periodo ?? 0, marcador: [p.puntos_local, p.puntos_visitante], equipos: [p.local, p.visitante], eventos: [], totales: {}, jugadores: {} });
  for (const j of jug) { const s = espn ? j.stats : j; m.get(j.partido_id).jugadores[j.jugador_id] = { n: j.nombre, s: Object.fromEntries(Object.keys(METRICAS[deporte]).map((k) => [k, Number(s?.[k] ?? 0)])) }; }
  return m;
}

const dispositivos = (x) => (Array.isArray(x) ? x : x ? [x] : []);
async function enviar(usuario, subs, aviso) {
  let n = 0; const muertos = new Set();
  await Promise.all(subs.map(async (s) => {
    try { await webpush.sendNotification(s, JSON.stringify(aviso), { TTL: 14400, urgency: 'high' }); n++; } catch (e) { if ([404, 410].includes(e.statusCode)) muertos.add(s.endpoint); else console.error('avisos: envío', e.statusCode ?? '', e.message); }
  }));
  if (muertos.size) {
    const quedan = subs.filter((s) => !muertos.has(s.endpoint));
    if (quedan.length) await usuarios.query('UPDATE push_subscriptions SET subscription = $2 WHERE user_id = $1', [usuario, JSON.stringify(quedan)]); else await usuarios.query('DELETE FROM push_subscriptions WHERE user_id = $1', [usuario]);
  }
  return n;
}

// Devuelve cuántos avisos ha enviado y cuántos favoritos ha quitado por haber terminado su partido.
export async function avisar() {
  if (!activo) return { enviados: 0, quitados: 0 };
  const terminados = await favoritosTerminados(usuarios, q); // se miran antes de leer los partidos: así el aviso del final sale siempre antes de quitarlos
  const { rows: favs } = await usuarios.query(`SELECT f.user_id, f.deporte, f.partido_id, f.avisos, s.subscription FROM pro_favoritos f JOIN push_subscriptions s ON s.user_id = f.user_id WHERE cardinality(f.avisos) > 0 AND f.${RECIENTES}`);
  let n = 0;
  for (const deporte of new Set(favs.map((f) => f.deporte))) {
    const suyos = favs.filter((f) => f.deporte === deporte); const ahora = await lecturas(deporte, [...new Set(suyos.map((f) => Number(f.partido_id)))]); if (!ahora.size) continue;
    const { rows } = await q('SELECT partido_id, lectura FROM avisos_estado WHERE deporte = $1 AND partido_id = ANY($2)', [deporte, [...ahora.keys()]]); const antes = new Map(rows.map((r) => [r.partido_id, r.lectura]));
    for (const [id, lectura] of ahora) {
      const previa = antes.get(id); if (previa?.estado === 'final') continue;
      // Primero se guarda la lectura: si algo falla al enviar, no se repite el mismo aviso en cada vuelta.
      await q('INSERT INTO avisos_estado (deporte, partido_id, lectura) VALUES ($1,$2,$3) ON CONFLICT (deporte, partido_id) DO UPDATE SET lectura = EXCLUDED.lectura, actualizado = now()', [deporte, id, JSON.stringify(lectura)]);
      const eventos = eventosEntre(deporte, previa, lectura); if (!eventos.length) continue;
      for (const f of suyos.filter((x) => Number(x.partido_id) === id)) {
        const mios = losSuyos(eventos, f.avisos); if (!mios.length) continue;
        n += await enviar(f.user_id, dispositivos(f.subscription), { title: `${lectura.equipos[0]} vs ${lectura.equipos[1]}`, body: mios.map((e) => e.texto).join('\n').slice(0, 1500), tag: `pro-${deporte}-${id}-${Date.now()}`, url: `/${deporte}?partido=${id}`, timestamp: new Date().toISOString() });
      }
    }
  }
  return { enviados: n, quitados: await quitarFavoritos(usuarios, terminados) };
}

// Publicaciones de Telegram (las pide n8n): un partido por mensaje, con los picks guardados tal como se envían.
import { pgQuery } from '../../../lib/db.js';
import { DEPORTES } from '../deportes.js';
import { hora, picksDe as todos } from '../textos.js';
import { datosPro } from './datos.js';

const CON_DATOS = ['nba', 'ncaab', 'futbol', 'nfl', 'ncaaf', 'nhl', 'mlb', 'ncaabe'];
const picksDe = (datos) => todos(datos).filter((p) => p.cuota != null); // sin cuota no se publican
export const nombreDeporte = (id) => DEPORTES.find((d) => d.id === id)?.nombre ?? id;
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());

async function deHoy() {
  const limite = Date.now() + 5 * 60000; const todos = [];
  for (const deporte of CON_DATOS) {
    const datos = await datosPro(deporte, null); const por = new Map(datos.partidos.filter((p) => p.estado === 'programado' && new Date(p.inicio) > limite).map((p) => [p.id, p]));
    todos.push({ deporte, datos, por });
  }
  return todos;
}
const ficha = (p) => ({ local: p.local, visitante: p.visitante, local_logo: p.local_logo, visitante_logo: p.visitante_logo, inicio: p.inicio, competicion: p.competicion ?? null });
const agrupar = (picks, por) => { const m = new Map(); for (const p of picks) if (por.has(p.partido_id) && p.estado === 'activa') (m.get(p.partido_id) || m.set(p.partido_id, []).get(p.partido_id)).push(p); return m; };

// Lo que falta por enviar en un canal. Mientras no se envía, los picks guardados se ponen al día.
export async function preparar(canal) {
  const fecha = hoy(); const dias = await deHoy();
  const lista = dias.flatMap(({ deporte, datos, por }) => [...agrupar(picksDe(datos), por)].map(([id, picks]) => ({ deporte, partido: por.get(id), picks })));
  const pendientes = [];
  for (const x of lista) {
    const { rows: [f] } = await pgQuery(`INSERT INTO pro_telegram (canal, fecha, deporte, partido_id, partido, picks) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (canal, deporte, partido_id) DO UPDATE SET fecha = EXCLUDED.fecha, partido = EXCLUDED.partido, picks = EXCLUDED.picks WHERE pro_telegram.enviado_en IS NULL RETURNING id`,
    [canal, fecha, x.deporte, x.partido.id, JSON.stringify(ficha(x.partido)), JSON.stringify(x.picks)]);
    if (f) pendientes.push({ id: f.id, texto: `<b>${escapar(`${x.partido.local} vs ${x.partido.visitante}`)}</b>\n${nombreDeporte(x.deporte)} · ${hora(x.partido.inicio)} (España)`, inicio: x.partido.inicio });
  }
  pendientes.sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
  return pendientes;
}
const escapar = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const publicacion = async (id) => (await pgQuery('SELECT * FROM pro_telegram WHERE id = $1', [id])).rows[0] ?? null;
export const marcarEnviada = async (id, mensaje) => (await pgQuery('UPDATE pro_telegram SET mensaje_id = $2, enviado_en = COALESCE(enviado_en, now()) WHERE id = $1', [id, mensaje])).rowCount === 1;

// Mensaje personal de la mañana: picks de hoy por deporte con su enlace.
export async function resumenDelDia() {
  const lineas = [];
  for (const { deporte, datos, por } of await deHoy()) {
    const n = picksDe(datos).filter((p) => por.has(p.partido_id) && p.estado === 'activa').length;
    if (n) lineas.push(`${nombreDeporte(deporte)}: ${n} picks\nhttps://cfanalisis.com/${deporte}`);
  }
  return lineas.length ? `PICKS DE HOY\n\n${lineas.join('\n\n')}` : 'Hoy todavía no hay picks.';
}

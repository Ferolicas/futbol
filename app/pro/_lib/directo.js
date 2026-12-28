// Los avisos del motor (apps/pro-worker/src/directo.mjs): «deporte:partido» en cuanto guarda un cambio de un partido en juego. Una conexión a la base por proceso, que reparte a todas las pantallas abiertas en él.
import pg from 'pg';

const CANAL = 'cfa_directo'; const TODO = 'todo'; // TODO: se ha podido perder algún aviso, hay que cargar el día entero
const d = (globalThis.__proDirecto ??= { oyentes: new Set(), cliente: null, abriendo: false, cambios: new Map() });
const repartir = (deporte, partido) => { for (const o of d.oyentes) if (deporte === null || o.deporte === deporte) o.fn(partido); };

async function conectar() {
  if (d.cliente || d.abriendo) return; d.abriendo = true;
  const c = new pg.Client({ connectionString: process.env.PRO_DATABASE_URL, keepAlive: true });
  const caer = () => { if (d.cliente !== c) return; d.cliente = null; c.removeAllListeners(); c.on('error', () => {}); c.end().catch(() => {}); setTimeout(conectar, 2000); };
  c.on('error', caer); c.on('end', caer);
  c.on('notification', ({ payload }) => { const [deporte, partido] = String(payload).split(':'); d.cambios.set(payload, Date.now()); if (d.cambios.size > 2000) d.cambios.clear(); repartir(deporte, Number(partido)); });
  try { await c.connect(); d.cliente = c; await c.query(`LISTEN ${CANAL}`); repartir(null, TODO); } catch { d.cliente = null; c.removeAllListeners(); c.on('error', () => {}); c.end().catch(() => {}); setTimeout(conectar, 2000); } finally { d.abriendo = false; }
}

// fn(partido) con cada cambio de ese deporte ('todo' si hay que cargarlo entero). Devuelve cómo dejar de oír.
export function oir(deporte, fn) { const o = { deporte, fn }; d.oyentes.add(o); conectar(); return () => d.oyentes.delete(o); }
export const cuantosOyen = () => d.oyentes.size;

// Un resultado de un partido que se repite para todos los que lo miran: se calcula una vez por cambio, y como mucho vale `ms`.
const guardados = new Map();
export function porCambio(deporte, partido, que, ms, fn) {
  conectar(); const clave = `${deporte}:${partido}`; const k = `${que}|${clave}`; const g = guardados.get(k); const ahora = Date.now();
  if (g && ahora - g.t < ms && !((d.cambios.get(clave) ?? 0) >= g.t)) return g.v;
  const v = fn(); guardados.set(k, { t: ahora, v }); v.catch(() => { if (guardados.get(k)?.v === v) guardados.delete(k); });
  if (guardados.size > 500) for (const [x, y] of guardados) if (ahora - y.t > 60000) guardados.delete(x);
  return v;
}

// El directo rápido del fútbol (futbol-rapido-calculo.mjs): pregunta a PAF y a 365Scores por los partidos que se juegan, guarda lo último de cada una en fut_rapido y avisa a la web en cuanto cambia algo que se ve.
import { favoritosDe } from './avisos.mjs';
import { q } from './db.mjs';
import { CANAL_WEB } from './directo.mjs';
import { actualizar, enlazarDirecto, girar, jugadores365, leer365, leerPaf, penaltis365, sucesos365 } from './futbol-rapido-calculo.mjs';
import { madrid } from './turnos.mjs';

const PAF = 'https://eu-offering-api.kambicdn.com/offering/v2018/paf/event/live/open.json?lang=en_GB&market=ES';
const TRES = 'https://webws.365scores.com/web'; const IDIOMA = 'appTypeId=5&langId=29&timezoneName=Europe/Madrid&userCountryId=2'; const TEXTO = 'https://pbpgenerator.365scores.com/';
const CADA = 4000; const A_LA_VEZ = 5; // cada cuánto se pregunta por un partido en 365Scores y cuántos a la vez
const ENLAZAR = 60000; const LATIDO = 20000; // cada cuánto se busca un partido que falta, y se guarda aunque no cambie nada
const partidos = new Map(); // id → { …el partido, paf, tres: { id, alreves }, datos: { paf, s365 }, guardado, pedido, visto (los sucesos), texto (dirección) }
let conAvisos = new Set(); let buscado = 0;

// ───────── pedir ─────────
// Si una fuente dice que no (403 o 429) se la deja en paz un rato, y si falla varias veces seguidas, medio minuto. Mientras tanto vale ESPN.
const FUENTES = { paf: { fallos: 0, hasta: 0 }, s365: { fallos: 0, hasta: 0 } }; let decir = () => {};
async function pedir(fuente, url) {
  const f = FUENTES[fuente]; if (Date.now() < f.hasta) return null;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000), redirect: 'error' }); if (r.status === 403 || r.status === 429) { f.hasta = Date.now() + 600000; decir(`ERROR fútbol rápido: ${fuente} contesta ${r.status}; se para 10 minutos`); return null; }
    if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(); f.fallos = 0; return j;
  } catch (e) { if (++f.fallos >= 5) { f.fallos = 0; f.hasta = Date.now() + 30000; decir(`ERROR fútbol rápido: ${fuente} no contesta (${e.message}); se para medio minuto`); } return null; }
}

// ───────── guardar ─────────
const SE_VE = ['goles', 'corners', 'amarillas', 'rojas', 'tiros', 'tiros_puerta', 'faltas', 'jugadores'];
async function guardar(p, fuente, nueva) {
  const antes = p.datos[fuente]; const { datos, cambia } = actualizar(antes, nueva, Date.now()); p.datos[fuente] = datos; if (!cambia && Date.now() - p.guardado < LATIDO) return; p.guardado = Date.now();
  await q('INSERT INTO fut_rapido (partido_id, datos) VALUES ($1, $2) ON CONFLICT (partido_id) DO UPDATE SET datos = EXCLUDED.datos, actualizado = now()', [p.id, JSON.stringify(p.datos)]);
  if (cambia && SE_VE.some((k) => JSON.stringify(antes?.[k]) !== JSON.stringify(datos[k]))) await q('SELECT pg_notify($1, $2)', [CANAL_WEB, `futbol:${p.id}`]);
}

// ───────── ciclos ─────────
// Los partidos que se están jugando (o a punto de empezar) y los que alguien sigue con avisos.
export async function partidosRapidos() {
  const { rows } = await q(`SELECT p.id, p.estado, extract(epoch FROM p.inicio)::float8 * 1000 AS t, l.nombre AS local, v.nombre AS visitante, c.grupo IN ('femenino', 'seleccion_f') AS femenino FROM fut_partidos p JOIN fut_equipos l ON l.id = p.local_id JOIN fut_equipos v ON v.id = p.visitante_id JOIN fut_competiciones c ON c.id = p.competicion_id
    WHERE (p.estado = 'en_juego' AND p.inicio > now() - interval '6 hours') OR (p.estado = 'programado' AND p.inicio BETWEEN now() - interval '1 hour' AND now() + interval '3 minutes')`);
  const hay = new Set(rows.map((p) => p.id)); for (const id of partidos.keys()) if (!hay.has(id)) partidos.delete(id);
  for (const r of rows) { const p = partidos.get(r.id); if (p) Object.assign(p, r); else partidos.set(r.id, { ...r, paf: null, tres: null, datos: {}, guardado: 0, pedido: 0, visto: 0, leido: 0, texto: null }); }
  conAvisos = rows.length ? new Set(await favoritosDe('futbol')) : new Set();
}
export async function rapidoPaf() {
  if (!partidos.size) return; const j = await pedir('paf', PAF); if (!j) return; const vivos = (j.liveEvents ?? []).filter((x) => x.event?.sport === 'FOOTBALL' && x.liveData);
  const de = new Map([...partidos.values()].filter((p) => p.paf).map((p) => [p.paf.id, p])); const faltan = [...partidos.values()].filter((p) => !p.paf);
  if (faltan.length) for (const [id, x] of enlazarDirecto(faltan, vivos.filter((x) => !de.has(x.event.id)).map((x) => ({ id: x.event.id, t: Date.parse(x.event.start), local: x.event.homeName ?? '', visitante: x.event.awayName ?? '' })))) { const p = partidos.get(id); p.paf = x; de.set(x.id, p); }
  await Promise.all(vivos.map((x) => { const p = de.get(x.event.id); return p && guardar(p, 'paf', girar(leerPaf(x), p.paf.alreves)); }));
}
async function enlazar365() {
  const faltan = [...partidos.values()].filter((p) => !p.tres); if (!faltan.length || Date.now() - buscado < ENLAZAR) return; buscado = Date.now(); const dia = (t) => madrid(new Date(t)).fecha.split('-').reverse().join('/'); const ya = new Set([...partidos.values()].map((p) => p.tres?.id)); const l = [];
  for (const f of new Set(faltan.map((p) => dia(p.t)))) l.push(...((await pedir('s365', `${TRES}/games/allscores/?${IDIOMA}&sports=1&startDate=${f}&endDate=${f}&showOdds=false&onlyMajorGames=false`))?.games ?? []));
  for (const [id, x] of enlazarDirecto(faltan, l.filter((g) => !ya.has(g.id)).map((g) => ({ id: g.id, t: Date.parse(g.startTime), local: g.homeCompetitor?.name ?? '', visitante: g.awayCompetitor?.name ?? '', femenino: g.homeCompetitor?.gender === 2 })))) partidos.get(id).tres = x;
}
// El detalle: los sucesos (quién marca, quién ve la tarjeta, quién entra y sale, penaltis fallados) y las cifras de los jugadores. Se pide seguido mientras a un partido con avisos le falta por saber quién ha sido. El texto (penaltis pitados) solo hace falta para los avisos.
const cuantos = (l, tipo) => (l ?? []).filter((e) => e.tipo === tipo).length; const suma = (x) => (x ? x[0] + x[1] : 0); const SEGUIDO = 2000; const SUELTO = 8000; const DEL_TEXTO = 4000;
function faltaQuien(p) {
  const { paf, s365: s } = p.datos; const l = s?.sucesos; const de = [['goles', 'gol'], ['cambios', 'cambio'], ['amarillas', 'amarilla'], ['rojas', 'roja']];
  return de.some(([k, tipo]) => [paf, s].some((f) => suma(f?.[k]) > cuantos(l, tipo) && Date.now() - (f.desde?.[k] ?? 0) < 180000));
}
const urge = (p) => conAvisos.has(p.id) && faltaQuien(p); const tocaVer = (p) => Date.now() - p.visto >= (urge(p) ? SEGUIDO : SUELTO); const tocaLeer = (p) => !!p.texto && conAvisos.has(p.id) && Date.now() - p.leido >= DEL_TEXTO;
async function detalleDe(p) {
  if (tocaVer(p)) {
    p.visto = Date.now(); const g = (await pedir('s365', `${TRES}/game/?${IDIOMA}&gameId=${p.tres.id}`))?.game;
    if (g) { const url = String(g.playByPlay?.feedURL ?? ''); if (url.startsWith(TEXTO)) p.texto = url; const lado = (l) => (p.tres.alreves ? l.map((e) => ({ ...e, lado: 1 - e.lado })) : l); await guardar(p, 's365', { sucesos: lado(sucesos365(g)), jugadores: lado(jugadores365(g)) }); }
  }
  if (tocaLeer(p)) { p.leido = Date.now(); const j = await pedir('s365', p.texto); if (j) await guardar(p, 's365', { penaltis: penaltis365(j) }); }
}
export async function rapido365() {
  if (!partidos.size) return; await enlazar365(); const suyos = [...partidos.values()].filter((p) => p.tres && p.estado === 'en_juego');
  const tocan = suyos.filter((p) => Date.now() - p.pedido >= CADA).sort((a, b) => a.pedido - b.pedido).slice(0, A_LA_VEZ);
  const seguidos = suyos.filter((p) => tocaVer(p) || tocaLeer(p)).sort((a, b) => urge(b) - urge(a) || a.visto - b.visto).slice(0, A_LA_VEZ);
  await Promise.all([...tocan.map(async (p) => { p.pedido = Date.now(); const d = leer365(await pedir('s365', `${TRES}/game/stats/?${IDIOMA}&games=${p.tres.id}`)); if (d) await guardar(p, 's365', girar(d, p.tres.alreves)); }), ...seguidos.map(detalleDe)]);
}
export const limpiarRapido = () => q(`DELETE FROM fut_rapido WHERE actualizado < now() - interval '2 days'`);
export const iniciarRapido = (log) => { decir = log; };

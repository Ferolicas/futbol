// El directo de todos los deportes. Cada partido en juego se guarda en cuanto ESPN avisa de un cambio (canal-espn.mjs) y se avisa a la web, que lo enseña al momento (app/pro/_lib/directo.js).
// El partido que aún no tiene canal, o que no lo tiene nunca, se pide cada 10 segundos; los que lo tienen, también una vez por minuto, por si se perdiera algo.
import { createHash } from 'node:crypto';
import { abrirCanal, tema } from './canal-espn.mjs';
import { q } from './db.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { procesarEspn } from './espn.mjs';
import { LIGAS_ESPN } from './futbol-competiciones.mjs';
import { partidosVivoFutbol, vivoPartidoFutbol } from './futbol-espn.mjs';
import { liquidarEnVivoJugadores } from './futbol-jugadores.mjs';
import { liquidarEnVivoFutbol } from './futbol-picks.mjs';
import { procesarNcaab } from './ncaab.mjs';
import { procesarPartido } from './sync.mjs';

export const CANAL_WEB = 'cfa_directo'; // el aviso que escucha la web: «deporte:partido»
const ANTES = 10; // minutos antes de empezar en los que ya se sigue el canal
const SIN_CANAL = 10000; const CON_CANAL = 60000; const AL_ACABAR = 5000; const SEGUIDOS = 1000; const A_LA_VEZ = 4; // A_LA_VEZ: partidos que se guardan al mismo tiempo, los del canal por un lado y los que hay que pedir por otro: si ESPN tarda en contestar, el canal no espera

// Los partidos de cada deporte que se juegan o están a punto, su tema en el canal y cómo se guardan. guardar(p, doc) devuelve el estado.
const VIVOS = `estado IN ('programado','en_juego') AND inicio <= now() + interval '${ANTES} minutes' AND inicio > now() - interval '8 hours' ORDER BY inicio`;
const DEPORTES = {
  nba: { ruta: ['basketball', 'nba'], lista: async () => (await q(`SELECT id, inicio FROM partidos WHERE ${VIVOS}`)).rows, guardar: async (p, doc) => (await procesarPartido(p.id, doc)).estado },
  ncaab: { ruta: ['basketball', 'mens-college-basketball'], lista: async () => (await q(`SELECT id, inicio FROM ncaab_partidos WHERE ${VIVOS}`)).rows, guardar: async (p, doc) => (await procesarNcaab(p.id, doc)).estado },
  ...Object.fromEntries(Object.entries(DEPORTES_ESPN).map(([d, c]) => [d, { ruta: c.web.split('/'), lista: async () => (await q(`SELECT id, inicio FROM dep_partidos WHERE deporte = $1 AND ${VIVOS}`, [d])).rows, guardar: (p, doc) => procesarEspn(d, p.id, doc) }])),
  futbol: {
    ruta: ['soccer'], lista: () => partidosVivoFutbol(ANTES),
    guardar: async (p, doc) => { const estado = await vivoPartidoFutbol(p, doc); if (estado === 'en_juego') { await liquidarEnVivoFutbol(p.id); await liquidarEnVivoJugadores(p.id); } return estado; },
  },
};
export const temaDe = (deporte, p) => (deporte === 'futbol' ? tema('soccer', LIGAS_ESPN[p.comp], p.espn_id) : tema(...DEPORTES[deporte].ruta, p.id));

// Lo que se ve de un partido, resumido: si no cambia, no hay nada que guardar. Sale igual del canal que del resumen. Pura.
export function firma(sm) {
  const c = sm.header?.competitions?.[0] ?? {}; const s = c.status ?? {}; const cifras = (l) => (l ?? []).map((x) => [x.name ?? x.label, x.displayValue ?? x.value]);
  const jugadores = Array.isArray(sm.boxscore?.players) ? sm.boxscore.players.map((t) => [t.team?.id, (t.statistics ?? []).map((b) => (b.athletes ?? []).map((a) => [a.athlete?.id, a.starter, a.didNotPlay, a.stats]))]) : [];
  return createHash('sha1').update(JSON.stringify([
    [s.type?.name, s.type?.state, s.period, s.displayClock, c.date], (c.competitors ?? []).map((x) => [x.team?.id, x.score, x.shootoutScore, (x.linescores ?? []).map((l) => l.displayValue ?? l.value)]),
    (sm.boxscore?.teams ?? []).map((t) => [t.team?.id, cifras(t.statistics)]), jugadores, (sm.rosters ?? []).map((t) => (t.roster ?? []).map((p) => [p.athlete?.id, p.starter, p.subbedIn, cifras(p.stats)])),
    (sm.keyEvents ?? []).map((k) => [k.id, k.type?.text, k.clock?.displayValue, k.wallclock]), sm.plays?.length, sm.plays?.at(-1)?.id,
  ])).digest('hex');
}

// Como mucho n a la vez; los demás hacen cola.
function turnos(n) {
  let libres = n; const cola = [];
  return async (fn) => { if (libres > 0) libres--; else await new Promise((r) => { cola.push(r); }); try { return await fn(); } finally { const s = cola.shift(); if (s) s(); else libres++; } };
}

export function iniciarDirecto({ log }) {
  const partidos = new Map(); // tema → { deporte, p, firma, estado, visto, ocupado, otra }
  const conDoc = turnos(A_LA_VEZ); const sinDoc = turnos(A_LA_VEZ);
  const canal = abrirCanal({ log, alCambiar: (tc) => { const x = partidos.get(tc); if (x) atender(tc, x).catch((e) => log(`ERROR directo ${x.deporte} ${x.p.id}: ${e.message}`)); } });
  const acabado = (doc) => doc?.header?.competitions?.[0]?.status?.type?.state === 'post';

  // Guarda un partido. pedido: por el camino de siempre (se pide el resumen); si no, con lo que hay en el canal. Los avisos que llegan mientras tanto se juntan en uno.
  async function atender(tc, x, pedido = false) {
    if (x.ocupado) { x.otra = true; return; } x.ocupado = true;
    try {
      let pedir = pedido;
      do {
        x.otra = false; const doc = canal.documento(tc); const suya = doc && firma(doc); const cambia = !!doc && suya !== x.firma; if (!pedir && !cambia) break;
        const usa = pedir || acabado(doc) ? null : doc; const estado = await (usa ? conDoc : sinDoc)(() => DEPORTES[x.deporte].guardar(x.p, usa)); // al terminar se guarda lo que diga el resumen, que es lo definitivo
        x.visto = Date.now(); if (estado && estado !== x.estado) { if (x.estado || estado !== 'programado') log(`${x.deporte} partido ${x.p.id}: ${estado}`); x.estado = estado; x.cambio = true; }
        if (cambia || x.cambio || (!doc && estado !== 'programado')) { if (doc) x.firma = suya; x.cambio = false; await q('SELECT pg_notify($1, $2)', [CANAL_WEB, `${x.deporte}:${x.p.id}`]); }
        pedir = false; if (x.otra) await new Promise((r) => setTimeout(r, SEGUIDOS));
      } while (x.otra);
    } finally { x.ocupado = false; }
  }

  // Una vuelta por los partidos de un deporte: apunta los que empiezan, suelta los que acaban y pide los que toca.
  return async function repasar(deporte) {
    const filas = await DEPORTES[deporte].lista(); const suyos = new Set();
    for (const p of filas) { const tc = temaDe(deporte, p); suyos.add(tc); const x = partidos.get(tc); if (x) x.p = p; else partidos.set(tc, { deporte, p, firma: null, estado: null, visto: 0, ocupado: false, otra: false, cambio: false }); }
    for (const [tc, x] of partidos) if (x.deporte === deporte && !suyos.has(tc)) partidos.delete(tc);
    canal.seguir(partidos.keys()); const errores = [];
    const tocan = [...suyos].map((tc) => [tc, partidos.get(tc)]).filter(([tc, x]) => { if (x.ocupado || new Date(x.p.inicio) > Date.now() + 60000) return false; const doc = canal.documento(tc); return Date.now() - x.visto >= (!doc ? SIN_CANAL : acabado(doc) ? AL_ACABAR : CON_CANAL); });
    await Promise.all(tocan.map(([tc, x]) => atender(tc, x, true).catch((e) => { x.visto = Date.now(); errores.push(`${x.p.id}: ${e.message}`); }))); return errores;
  };
}

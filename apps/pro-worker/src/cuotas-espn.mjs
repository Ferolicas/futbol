// Cuotas de NFL, NCAAF, NHL y MLB en API-Sports. El plan de fútbol americano, el de hockey y el de béisbol admiten, cada uno, 10 peticiones por minuto y 100 al día: van de una en una.
import { requerida } from './config.mjs';

const ESPERA = 6500; const hoy = () => new Date().toISOString().slice(0, 10); const sinCupo = (n) => Object.assign(new Error(`API-Sports ${n}: cupo del día agotado`), { sinCupo: true });
// Una fuente con su cola. agotado: día (UTC) en que se acabó el cupo.
function fuente(nombre, base) {
  let cola = Promise.resolve(); let ultima = 0; let agotado = null; const guardadas = new Map();
  const pedir = (ruta) => {
    const turno = cola.then(async () => {
      if (agotado === hoy()) throw sinCupo(nombre);
      await new Promise((r) => setTimeout(r, Math.max(0, ultima + ESPERA - Date.now()))); ultima = Date.now();
      const r = await fetch(`${base}${ruta}`, { headers: { 'x-apisports-key': requerida('PRO_APISPORTS_KEY') }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`API-Sports ${nombre}: HTTP ${r.status}`);
      if (r.headers.get('x-ratelimit-requests-remaining') === '0') agotado = hoy();
      const j = await r.json(); if (j.errors?.requests) { agotado = hoy(); throw sinCupo(nombre); } const e = Object.values(j.errors || {}); if (e.length) throw new Error(`API-Sports ${nombre}: ${e.join(' ')}`);
      return j.response || [];
    });
    cola = turno.catch(() => {}); return turno;
  };
  return {
    // Partidos de una liga en esas fechas (UTC), con la forma que usa emparejar (ncaab.mjs). Cada fecha se pide una vez por hora.
    async juegos(liga, fechas) {
      const juegos = [];
      for (const f of fechas) {
        const g = guardadas.get(f);
        if (!g || Date.now() - g.t > 3600000) guardadas.set(f, { t: Date.now(), p: pedir(`/games?date=${f}`).catch((e) => { guardadas.delete(f); throw e; }) });
        for (const x of await guardadas.get(f).p) if (x.league.id === liga) { const j = x.game ?? x; juegos.push({ id: j.id, timestamp: j.date.timestamp ?? j.timestamp, teams: x.teams }); }
      }
      return juegos;
    },
    // Lo que da cada casa en un partido: [{ id, name, bets }].
    cuotas: async (id) => (await pedir(`/odds?game=${id}`)).flatMap((r) => r.bookmakers || []),
  };
}
const americano = fuente('fútbol americano', 'https://v1.american-football.api-sports.io');
export const FUENTE = { nfl: americano, ncaaf: americano, nhl: fuente('hockey', 'https://v1.hockey.api-sports.io'), mlb: fuente('béisbol', 'https://v1.baseball.api-sports.io') };
export const BET365_AMERICANO = 4;

// Una vez al día, cuando se publican: descarga lo que hizo cada equipo y cada jugador en cada partido, guarda lo de los equipos de esta temporada y mide con ella y las anteriores cuánto cuenta cada cosa en el partido de hoy, para los equipos (cruces.mjs) y para los jugadores (jugadores-cruces.mjs). Fútbol americano, béisbol y hockey. Se ejecuta en un proceso aparte (medirRival) para no parar los partidos en vivo.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NOMBRES_AMERICANO, publicadoAmericano, temporadasAmericano } from './americano-abiertos.mjs';
import { NOMBRES_MLB, publicadoMlb, temporadasMlb } from './beisbol-abiertos.mjs';
import { NOMBRES_UNIVERSITARIO, publicadoUniversitario, temporadasUniversitario } from './beisbol-universitario.mjs';
import { CALCULO, ajustarCruces } from './cruces.mjs';
import { pool, q } from './db.mjs';
import { guardarCajas } from './equipos.mjs';
import { ajustarGente } from './jugadores-cruces.mjs';
import { JUGADORES } from './jugadores-datos.mjs';
import { NOMBRES_NCAAH, NOMBRES_NHL, publicadoNcaah, publicadoNhl, temporadasNcaah, temporadasNhl } from './hockey-abiertos.mjs';

const ANTERIORES = 6; // la más antigua solo sirve de punto de partida
// anteriores: cuántas temporadas, si no son las de siempre. desdeElPrimero: se mide también con la temporada a punto de empezar, para tenerlo desde el primer partido (en las demás, cuando ya hay partidos terminados). neutral: la fuente dice si se juega en campo neutral.
const FUENTES = {
  nfl: { nombres: NOMBRES_AMERICANO, temporadas: temporadasAmericano, publicado: publicadoAmericano, neutral: true }, ncaaf: { nombres: NOMBRES_AMERICANO, temporadas: temporadasAmericano, publicado: publicadoAmericano, neutral: true },
  mlb: { nombres: NOMBRES_MLB, temporadas: temporadasMlb, publicado: publicadoMlb, anteriores: 5, desdeElPrimero: true }, ncaabe: { nombres: NOMBRES_UNIVERSITARIO, temporadas: temporadasUniversitario, publicado: publicadoUniversitario, anteriores: 3, desdeElPrimero: true },
  nhl: { nombres: NOMBRES_NHL, temporadas: temporadasNhl, publicado: publicadoNhl }, ncaah: { nombres: NOMBRES_NCAAH, temporadas: temporadasNcaah, publicado: publicadoNcaah },
};
export const DEPORTES_RIVAL = Object.keys(FUENTES);
// La temporada que se juega; null si no hay ninguna.
const temporadaDe = async (deporte) => (await q("SELECT max(temporada) AS t FROM dep_partidos WHERE deporte = $1 AND (estado = 'final' OR $2)", [deporte, Boolean(FUENTES[deporte].desdeElPrimero)])).rows[0].t;
export async function publicadoRival(deporte) { const t = await temporadaDe(deporte); return t ? `${CALCULO}|${await FUENTES[deporte].publicado(deporte, t)}` : null; }

async function medir(deporte) {
  const t = await temporadaDe(deporte); const f = FUENTES[deporte]; const { temporadas, extra, nombres, casa } = await f.temporadas(deporte, t - (f.anteriores ?? ANTERIORES), t); const { juegos, datos } = temporadas.at(-1);
  const guardados = await guardarCajas(pool, deporte, [...datos].map(([k, d]) => { const [partido_id, equipo_id] = k.split('|').map(Number); return { partido_id, equipo_id, datos: d }; }));
  if (f.neutral) await q('UPDATE dep_partidos p SET neutral = x.neutral FROM jsonb_to_recordset($2::jsonb) AS x(id int, neutral boolean) WHERE p.deporte = $1 AND p.id = x.id AND p.neutral <> x.neutral', [deporte, JSON.stringify(juegos.map((j) => ({ id: j.id, neutral: j.neutral })))]);
  const r = ajustarCruces(deporte, temporadas, f.nombres); if (r.modelo) await guardar(`${deporte}-rival`, r.casos, { ...r.modelo, extra, calculo: CALCULO });
  const c = JUGADORES[deporte]; const conGente = temporadas.filter((x) => x.gente).slice(-(c?.temporadas ?? 0)); let jugadores; if (c && conGente.length > 1) { const g = ajustarGente(c, conGente, f.nombres); await guardar(`${deporte}-jugadores`, g.casos, { ...g.modelo, ...(nombres ? { nombres: suyos(g.modelo, nombres) } : {}), ...(casa ? { casa } : {}), calculo: CALCULO }); jugadores = { casos: g.casos, error: g.error }; }
  return { temporada: t, guardados, partidos: juegos.length, casos: r.casos, error: r.error, jugadores };
}

const guardar = (deporte, casos, mercados) => q('INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ($1, $2, $3) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados', [deporte, casos, JSON.stringify(mercados)]);
// Cómo se llaman los del modelo, donde la fuente los numera a su manera.
const suyos = (m, nombres) => Object.fromEntries([...new Set([...Object.keys(m.jugadores), ...Object.values(m.delante).flatMap(Object.keys), ...Object.values(m.plantillas).flatMap((l) => l.map((j) => String(j.id)))])].filter((id) => nombres.has(Number(id))).map((id) => [id, nombres.get(Number(id))]));

const AQUI = fileURLToPath(import.meta.url);
export async function medirRival(deporte) { const { stdout } = await promisify(execFile)(process.execPath, ['--max-old-space-size=900', AQUI, deporte], { env: process.env, timeout: 600000, maxBuffer: 1 << 24 }); return JSON.parse(stdout.trim().split('\n').at(-1)); }
if (process.argv[1] === AQUI) {
  try { console.log(JSON.stringify(await medir(process.argv[2]))); await pool.end(); } catch (e) { console.error(e.message); process.exit(1); }
}

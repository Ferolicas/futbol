// Consultas de partidos que sirven para todos los deportes (favoritos y buscador). Cada familia de tablas con los mismos nombres de columna.
import { DEPORTES_ESPN } from '../../../apps/pro-worker/src/espn-deportes.mjs';
import { ponerRapido } from '../../../apps/pro-worker/src/futbol-rapido-calculo.mjs';
import { DEPORTES } from '../deportes';
import { proPool } from './db';
import { rapidosDe } from './rapido';

export const esDeporte = (d) => DEPORTES.some((x) => x.id === d);
const MADRID = `to_char(p.inicio AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD')`; const ET = `to_char(p.inicio AT TIME ZONE 'America/New_York', 'YYYY-MM-DD')`;
const base = (deporte) => {
  if (deporte === 'futbol') return `SELECT p.id, 'futbol' AS deporte, p.inicio, p.estado, l.nombre AS local, v.nombre AS visitante, l.logo AS local_logo, v.logo AS visitante_logo, p.goles_local AS puntos_local, p.goles_visitante AS puntos_visitante, p.estado_api, c.nombre AS competicion, ${MADRID} AS fecha
    FROM fut_partidos p JOIN fut_equipos l ON l.id = p.local_id JOIN fut_equipos v ON v.id = p.visitante_id JOIN fut_competiciones c ON c.id = p.competicion_id WHERE true`;
  const espn = !!DEPORTES_ESPN[deporte]; const pre = espn ? 'dep_' : deporte === 'ncaab' ? 'ncaab_' : ''; const j = (x) => (espn ? `${x}.deporte = p.deporte AND ` : '');
  return `SELECT p.id, '${deporte}' AS deporte, p.inicio, p.estado, l.nombre AS local, v.nombre AS visitante, l.logo AS local_logo, v.logo AS visitante_logo, p.puntos_local, p.puntos_visitante, NULL AS competicion, ${ET} AS fecha
    FROM ${pre}partidos p JOIN ${pre}equipos l ON ${j('l')}l.id = p.local_id JOIN ${pre}equipos v ON ${j('v')}v.id = p.visitante_id WHERE ${espn ? `p.deporte = '${deporte}' AND NOT p.aparte` : 'true'}`;
};
// El marcador del fútbol en juego, el del directo rápido.
const alDia = async (deporte, partidos) => (deporte === 'futbol' ? ponerRapido(partidos, [], await rapidosDe(proPool(), partidos), Date.now(), ['puntos_local', 'puntos_visitante']).partidos : partidos);
const CON_DATOS = ['nba', 'ncaab', 'futbol', ...Object.keys(DEPORTES_ESPN)];

// claves: [{ deporte, partido_id }] → Map "deporte:id" → partido
export async function partidosPorClave(claves) {
  const m = new Map();
  await Promise.all(CON_DATOS.map(async (d) => {
    const ids = claves.filter((c) => c.deporte === d).map((c) => Number(c.partido_id)); if (!ids.length) return;
    for (const p of await alDia(d, (await proPool().query(`${base(d)} AND p.id = ANY($1)`, [ids])).rows)) m.set(`${d}:${p.id}`, p);
  }));
  return m;
}

export const normalizarTexto = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 .'-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const sinTildes = (c) => `translate(lower(${c}), 'áàâãäåéèêëíìîïóòôõöøúùûüñçşğıšžčćđ', 'aaaaaaeeeeiiiioooooouuuuncsgiszccd')`;
export async function buscarPartidos(texto, deportes) {
  const t = normalizarTexto(texto); if (t.length < 2) return [];
  const listas = await Promise.all(CON_DATOS.filter((d) => !deportes.length || deportes.includes(d)).map(async (d) => {
    const campos = ['l.nombre', 'v.nombre', ...(d === 'futbol' ? ['c.nombre'] : ['l.abreviatura', 'v.abreviatura'])];
    return alDia(d, (await proPool().query(`${base(d)} AND (${campos.map((c) => `${sinTildes(c)} LIKE $1`).join(' OR ')}) ORDER BY abs(extract(epoch FROM p.inicio - now())) LIMIT 12`, [`%${t}%`])).rows);
  }));
  return listas.flat().sort((a, b) => Math.abs(new Date(a.inicio) - Date.now()) - Math.abs(new Date(b.inicio) - Date.now())).slice(0, 30);
}

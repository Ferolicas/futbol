import fs from 'node:fs';

const envPath = new URL('../.env', import.meta.url);
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

export const TEMPORADA = '2026-27';
export const TEMPORADA_NCAAB = '2026-27';
export const INICIO_NCAAB = '2026-11-01';  // primeros partidos de la temporada universitaria (fecha ET)
export const FIN_NCAAB = '2027-04-10';
export const ESPN_NCAAB = 'https://site.web.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball';
export const APISPORTS_LIGA_NCAAB = 116;
export const TEMPORADA_API_SPORTS = '2026-2027';
export const INICIO_TEMPORADA = '2026-10-20'; // primer partido de temporada regular (fecha ET)
export const FIN_TEMPORADA = '2027-04-12';    // último partido de temporada regular (fecha ET)
export const ESPN_WEB = 'https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba';
export const ESPN_CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';
export const APISPORTS_BASKET = 'https://v1.basketball.api-sports.io';
export const APISPORTS_LIGA_NBA = 12;

export function requerida(nombre) {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable ${nombre}`);
  return v;
}

// NFL: el quarterback que va a salir en cada equipo, el primero de la alineación de ESPN que no está en la lista de lesionados. Lo usa el cálculo del partido de hoy (cruces.mjs).
import { getJson } from './http.mjs';

const WEB = 'https://site.web.api.espn.com/apis/site/v2/sports/football/nfl'; const MINUTOS = 10; const guardados = new Map();
export function primerQuarterback(alineacion, fuera) {
  const qb = (alineacion?.depthchart ?? []).map((f) => f.positions?.qb?.athletes).find((l) => l?.length) ?? []; const id = qb.map((a) => Number(a.id)).find((x) => x > 0 && !fuera.has(x)); return id ?? null;
}
// Map equipo → id de ESPN, o null si no se sabe. fuera: los lesionados.
export async function quarterbacks(equipos, fuera) {
  const r = new Map();
  for (const e of equipos) {
    let g = guardados.get(e); if (!g || Date.now() - g.t > MINUTOS * 60000) { g = { t: Date.now(), alineacion: await getJson(`${WEB}/teams/${e}/depthcharts`) }; guardados.set(e, g); } r.set(e, primerQuarterback(g.alineacion, fuera));
  }
  return r;
}

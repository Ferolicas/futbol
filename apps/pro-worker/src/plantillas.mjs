// Equipo actual de cada jugador, en todos los deportes: una vez al día se pide la plantilla de cada equipo y se coloca a cada jugador donde está ahora.
// Las estadísticas de sus partidos no se tocan: los picks salen de lo que ha hecho él, juegue donde juegue.
import { q } from './db.mjs';
import { getJson } from './http.mjs';
import { ESPN_NCAAB, ESPN_WEB } from './config.mjs';
import { DEPORTES_ESPN } from './espn-deportes.mjs';
import { fApi, hayPresupuesto } from './futbol.mjs';
import { DE_ESPN, LIGAS_ESPN } from './futbol-competiciones.mjs';
import { plantillaEspn } from './futbol-espn.mjs';

// Ids de los jugadores de una plantilla de ESPN: lista directa (baloncesto) o por posiciones (los demás). Función pura.
export const idsPlantilla = (r) => [...new Set((r?.athletes || []).flatMap((a) => a.items || [a]).map((a) => Number(a.id)).filter((id) => id > 0))];

// Su posición, con las siglas de ESPN: [[id, sigla]]. Función pura.
export const posicionesPlantilla = (r) => [...new Map((r?.athletes || []).flatMap((a) => a.items || [a]).filter((a) => Number(a.id) > 0 && a.position?.abbreviation).map((a) => [Number(a.id), a.position.abbreviation]))];

// El puesto exacto de cada jugador de la NBA (PG, SG, SF, PF, C) en la alineación por puestos de su equipo; si sale en varios, en el que está más arriba. La plantilla solo dice G, F o C. Función pura.
export function puestosAlineacion(r) {
  const m = new Map();
  for (const { positions } of r?.depthchart || []) for (const [puesto, { athletes }] of Object.entries(positions || {})) (athletes || []).forEach((a, i) => { const id = Number(a.id); if (id > 0 && !(m.get(id)?.i <= i)) m.set(id, { i, puesto: puesto.toUpperCase() }); });
  return [...m].map(([id, x]) => [id, x.puesto]);
}

// Recorre los equipos, `aLaVez` al mismo tiempo; uno que falla no para a los demás.
async function recorrer(equipos, aLaVez, fn) {
  const r = { equipos: equipos.length, vacias: 0, cambios: 0, errores: [] }; let i = 0;
  await Promise.all(Array.from({ length: aLaVez }, async () => {
    while (i < equipos.length) { const e = equipos[i++]; try { const n = await fn(e); if (n === null) r.vacias++; else r.cambios += n; } catch (x) { r.errores.push(`${e}: ${x.message}`); } }
  }));
  return r;
}

const cambiar = {
  nba: (equipo, ids) => q('UPDATE jugadores SET equipo_id = $1 WHERE id = ANY($2) AND equipo_id IS DISTINCT FROM $1', [equipo, ids]),
  ncaab: (equipo, ids) => q('UPDATE ncaab_jugadores SET equipo_id = $1 WHERE id = ANY($2) AND equipo_id IS DISTINCT FROM $1', [equipo, ids]),
};
async function plantillasEspn(deporte) {
  const espn = DEPORTES_ESPN[deporte]; const web = deporte === 'nba' ? ESPN_WEB : deporte === 'ncaab' ? ESPN_NCAAB : `https://site.web.api.espn.com/apis/site/v2/sports/${espn.web}`;
  const { rows } = espn ? await q('SELECT id FROM dep_equipos WHERE deporte = $1 ORDER BY id', [deporte]) : await q(`SELECT id FROM ${deporte === 'nba' ? 'equipos' : 'ncaab_equipos'} ORDER BY id`);
  return recorrer(rows.map((x) => x.id), 4, async (equipo) => {
    const plantilla = await getJson(`${web}/teams/${equipo}/roster`, { permite404: true }); const ids = idsPlantilla(plantilla); if (!ids.length) return null;
    const r = espn ? await q('UPDATE dep_jugadores SET equipo_id = $1 WHERE deporte = $3 AND id = ANY($2) AND equipo_id IS DISTINCT FROM $1', [equipo, ids, deporte]) : await cambiar[deporte](equipo, ids);
    const exactos = deporte === 'nba' ? puestosAlineacion(await getJson(`${web}/teams/${equipo}/depthcharts`, { permite404: true })) : []; const pos = [...new Map([...posicionesPlantilla(plantilla), ...exactos])];
    await q(`INSERT INTO jugador_rol AS r (deporte, jugador_id, posicion) SELECT $1, * FROM unnest($2::int[], $3::text[]) ON CONFLICT (deporte, jugador_id) DO UPDATE SET posicion = EXCLUDED.posicion WHERE r.posicion IS DISTINCT FROM EXCLUDED.posicion`, [deporte, pos.map(([id]) => id), pos.map(([, p]) => p)]);
    return r.rowCount;
  });
}

// Fútbol: un jugador puede estar en su club y en su selección, así que se guarda la plantilla de cada club. Las selecciones no se piden: ahí no hay traspasos. La de los equipos de las competiciones que salen de ESPN se pide allí.
async function plantillasFutbol() {
  const { rows } = await q(
    `SELECT x.equipo AS id, (SELECT e.espn_id FROM fut_equipos e WHERE e.id = x.equipo) AS espn, (array_agg(x.competicion_id ORDER BY c.tipo = 'League' AND c.pais <> 'World' DESC, x.competicion_id) FILTER (WHERE x.competicion_id = ANY($1)))[1] AS comp FROM (SELECT local_id AS equipo, competicion_id, inicio FROM fut_partidos UNION ALL SELECT visitante_id, competicion_id, inicio FROM fut_partidos) x
     JOIN fut_competiciones c ON c.id = x.competicion_id WHERE x.inicio BETWEEN now() - interval '150 days' AND now() + interval '30 days'
     GROUP BY x.equipo HAVING NOT bool_or(c.grupo IN ('seleccion', 'seleccion_f')) ORDER BY x.equipo`, [[...DE_ESPN]]);
  const espn = new Map(rows.filter((x) => x.espn && x.comp).map((x) => [x.id, x])); const deEspn = async ({ espn: id, comp }) => { const l = await plantillaEspn(LIGAS_ESPN[comp], id); return l ? (await q('SELECT id FROM fut_jugadores WHERE espn_id = ANY($1)', [l])).rows.map((j) => j.id) : []; };
  return recorrer(rows.map((x) => x.id), 4, async (equipo) => {
    let ids;
    if (espn.has(equipo)) ids = await deEspn(espn.get(equipo));
    else {
      if (!(await hayPresupuesto())) throw new Error('sin peticiones disponibles en API-Sports');
      const inicio = Date.now(); ids = [...new Set(((await fApi(`/players/squads?team=${equipo}`)).response || []).flatMap((x) => x.players || []).map((p) => p.id).filter((id) => id > 0))];
      await new Promise((r) => setTimeout(r, Math.max(0, 800 - (Date.now() - inicio)))); // como mucho 300 peticiones por minuto
    }
    if (!ids.length) return null;
    // Una sola sentencia: la plantilla nunca se queda a medias.
    return (await q(`WITH fuera AS (DELETE FROM fut_plantillas WHERE equipo_id = $1 AND jugador_id <> ALL($2) RETURNING 1),
        dentro AS (INSERT INTO fut_plantillas (equipo_id, jugador_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING RETURNING 1)
      SELECT (SELECT count(*) FROM fuera)::int + (SELECT count(*) FROM dentro)::int AS n`, [equipo, ids])).rows[0].n;
  });
}

export const DEPORTES_PLANTILLA = ['nba', 'ncaab', ...Object.keys(DEPORTES_ESPN).filter((d) => !DEPORTES_ESPN[d].sinJugadores && !DEPORTES_ESPN[d].deFichero), 'futbol'];
export const actualizarPlantillas = (deporte) => (deporte === 'futbol' ? plantillasFutbol() : plantillasEspn(deporte));

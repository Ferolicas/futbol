// NBA: lo que cambia el partido de hoy sin los que no juegan. Cuentan los que están fuera en la lista de lesionados de ESPN y venían jugando 20 minutos o más de media; los que son duda, no.
// De cada uno: los puntos que mete de más que quien lo sustituye en esos minutos, y sus minutos. Si ya lleva partidos fuera, solo la parte que el cálculo del rival (rival.mjs) todavía no nota: la que pesan hoy los partidos que sí jugó.
import { q } from './db.mjs';
import { columnas, descargar } from './nba-abiertos.mjs';
import { SISTEMAS, dia } from './rival.mjs';

const MINUTOS = 20; const PREVIOS = 6; // partidos que hacen falta para fiarse de sus medias de esta temporada; mientras, cuentan también las de la anterior
const SUPLENTE = { minimo: 5, maximo: 24, ventana: 5, puntos: 0.44, freno: 400 }; // quién puede sustituirlo: minutos de media, haber jugado en los últimos partidos, y lo que mete un suplente cualquiera por minuto
// Cuánto cuentan esos puntos y cada 10 minutos en la suma y en la diferencia del partido. Medido el 2026-12-28 con 2.882 partidos de las temporadas 2024-25, 2025-26 y 2026-27, siempre contra lo que se esperaba antes de jugarse.
const PESO = { suma: [-0.41, 0.53], dif: [-0.11, -0.58] };
const suma = (l, f) => l.reduce((a, x) => a + f(x), 0);

// La temporada anterior de cada jugador: { jugadores: { id: [partidos, minutos, puntos] }, equipos: { id: partidos }, parte: { 'jugador|equipo': partidos jugados con él } }. t: columnas del fichero de estadísticas de jugadores.
export function temporadaAnterior(t) {
  const jugadores = {}; const parte = {}; const de = new Map();
  for (let i = 0; i < t.n; i++) {
    if (Number(t.season_type[i]) !== 2) continue; const [j, e, m] = [t.athlete_id[i], t.team_id[i], t.minutes[i]].map(Number); (de.get(e) ?? de.set(e, new Set()).get(e)).add(Number(t.game_id[i])); if (!(m > 0)) continue;
    const x = (jugadores[j] ??= [0, 0, 0]); x[0]++; x[1] += m; x[2] += Number(t.points[i] ?? 0); parte[`${j}|${e}`] = (parte[`${j}|${e}`] ?? 0) + 1;
  }
  return { jugadores, parte, equipos: Object.fromEntries([...de].map(([e, s]) => [e, s.size])) };
}

// juegos: los ya jugados de esta temporada, en orden: [{ id, inicio, equipos }]. filas: quién jugó cada uno: [{ partido_id, jugador_id, equipo_id, minutos, pts }].
// Devuelve ({ local, visitante, inicio }, fuera) → { dif, suma }: lo que hay que sumar a lo que se espera. fuera: [{ id, equipo }].
export function prepararBajas({ juegos, filas, anterior }) {
  const de = Map.groupBy(filas, (f) => f.partido_id); const jugadores = new Map(); const equipos = new Map();
  for (const g of juegos) {
    for (const e of g.equipos) (equipos.get(e) ?? equipos.set(e, []).get(e)).push({ d: dia(g.inicio), jug: new Set((de.get(g.id) ?? []).filter((f) => f.equipo_id === e).map((f) => f.jugador_id)) });
    for (const f of de.get(g.id) ?? []) { const h = jugadores.get(f.jugador_id) ?? { id: f.jugador_id, n: 0, m: 0, p: 0 }; h.n++; h.m += Number(f.minutos); h.p += f.pts; h.e = f.equipo_id; jugadores.set(f.jugador_id, h); }
  }
  const lado = (equipo, ids, hoy) => {
    const suyos = equipos.get(equipo) ?? []; const recientes = suyos.slice(-SUPLENTE.ventana);
    const banquillo = [...jugadores.values()].filter((h) => h.e === equipo && !ids.has(h.id) && h.m / h.n >= SUPLENTE.minimo && h.m / h.n < SUPLENTE.maximo && recientes.some((g) => g.jug.has(h.id)));
    const porMinuto = (suma(banquillo, (h) => h.p) + SUPLENTE.puntos * SUPLENTE.freno) / (suma(banquillo, (h) => h.m) + SUPLENTE.freno); const r = { suma: [0, 0], dif: [0, 0] };
    for (const id of ids) {
      const h = jugadores.get(id); if (!h || h.m / h.n < MINUTOS) continue;
      const a = anterior.jugadores[id]; const [am, ap] = a?.[0] >= 10 ? [a[1] / a[0], a[2] / a[0]] : [h.m / h.n, h.p / h.n]; const m = (h.m + PREVIOS * am) / (h.n + PREVIOS); const p = (h.p + PREVIOS * ap) / (h.n + PREVIOS);
      const jugada = (anterior.parte[`${id}|${equipo}`] ?? 0) / (anterior.equipos[equipo] || 82);
      for (const c of ['suma', 'dif']) { const { vida, freno } = SISTEMAS.nba[c]; let [con, todo] = [freno * jugada, freno]; for (const g of suyos) { const w = 0.5 ** ((hoy - g.d) / vida); todo += w; if (g.jug.has(id)) con += w; } const parte = con / todo; r[c][0] += parte * (p - m * porMinuto); r[c][1] += (parte * m) / 10; }
    }
    return r;
  };
  return ({ local, visitante, inicio }, fuera) => {
    const hoy = dia(new Date(inicio).getTime()); const [l, v] = [local, visitante].map((e) => lado(e, new Set(fuera.filter((x) => x.equipo === e).map((x) => x.id)), hoy));
    return { suma: PESO.suma[0] * (l.suma[0] + v.suma[0]) + PESO.suma[1] * (l.suma[1] + v.suma[1]), dif: PESO.dif[0] * (l.dif[0] - v.dif[0]) + PESO.dif[1] * (l.dif[1] - v.dif[1]) };
  };
}

// La temporada anterior no cambia: se descarga una vez y se guarda.
async function anteriorDe(temporada) {
  const anyo = Number(temporada.slice(0, 4)); const { rows: [g] } = await q(`SELECT mercados FROM tendencia_pesos WHERE deporte = 'nba-bajas'`); if (g?.mercados.temporada === anyo) return g.mercados;
  const ruta = `espn_nba_player_boxscores/player_box_${anyo}.parquet`; const b = await descargar(ruta); if (!b) throw new Error(`no está ${ruta}`); // 2025-26 → 2026
  const r = { temporada: anyo, ...temporadaAnterior(await columnas(b, ['game_id', 'season_type', 'athlete_id', 'team_id', 'minutes', 'points'])) }; const casos = Object.keys(r.jugadores).length; if (casos < 300) throw new Error(`${ruta}: solo ${casos} jugadores`);
  await q(`INSERT INTO tendencia_pesos (deporte, casos, mercados) VALUES ('nba-bajas', $1, $2) ON CONFLICT (deporte) DO UPDATE SET creado = now(), casos = EXCLUDED.casos, mercados = EXCLUDED.mercados`, [casos, JSON.stringify(r)]); return r;
}
export async function bajasNba(temporada) {
  const [{ rows: partidos }, { rows: filas }, anterior] = await Promise.all([q(`SELECT id, inicio, local_id, visitante_id FROM partidos WHERE estado = 'final' AND temporada = $1 ORDER BY inicio, id`, [temporada]),
    q(`SELECT jp.partido_id, jp.jugador_id, jp.equipo_id, jp.minutos::float8 AS minutos, jp.pts FROM jugador_partido jp JOIN partidos p ON p.id = jp.partido_id WHERE p.estado = 'final' AND p.temporada = $1 AND jp.jugo`, [temporada]), anteriorDe(temporada)]);
  return prepararBajas({ juegos: partidos.map((p) => ({ id: p.id, inicio: new Date(p.inicio).getTime(), equipos: [p.local_id, p.visitante_id] })), filas, anterior });
}

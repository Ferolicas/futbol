// Jugadores de baloncesto (NBA y NCAA): lo que se espera de cada uno en el partido de hoy. Parte de su promedio de la temporada y le suma o resta lo que cambia hoy: los compañeros que faltan o vuelven, los minutos y los tiros que lleva últimamente, lo que cede el rival en eso mismo,
// el ritmo, la pista, el descanso, si el partido apunta a paliza, los días que lleva sin jugar y lo que hacía la temporada pasada. Cuánto cuenta cada cosa se mide con los partidos de varias temporadas, siempre con lo que se sabía antes de cada uno, y se vuelve a medir cada día con los de la noche anterior.
// Los demás indicadores cuentan después, sobre esto (indicadores-baloncesto.mjs). Lógica pura.
import { seguirDisponibles } from './disponibles.mjs';
import { aplica, curva, logistica, logit, topeDe } from './porcentajes.mjs';
import { dia, resolverPlana } from './rival.mjs';

export const CAJA = ['minutos', 'pts', 'reb', 'ast', 'tpm', 'stl', 'blk', 'fga', 'tpa', 'fta', 'tov', 'pf', 'oreb']; const NC = CAJA.length; const [MIN] = [0]; export const MERCADOS_HOY = ['pts', 'reb', 'ast', 'tpm', 'stl', 'blk'];
const EQ = ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'fta', 'oreb', 'dreb', 'ast', 'stl', 'blk', 'tov']; const CEDE = { pts: ['pts', 'fgm'], reb: ['oreb', 'dreb'], ast: ['ast', 'fgm'], tpm: ['tpm', 'tpa'], stl: ['stl', 'tov'], blk: ['blk', 'fga'] }; // de lo que cede el rival, lo que toca a cada mercado
const COMPANYEROS = ['minutos', 'pts', 'reb', 'ast', 'fga', 'blk'].map((c) => CAJA.indexOf(c)); const SUYO = ['fga', 'tpa', 'fta', 'tov', 'pf', 'oreb', 'ast', 'reb', 'stl', 'blk', 'pts'].map((c) => CAJA.indexOf(c));
const PREVIOS = 5; const PREVIOS_EQUIPO = 4; // partidos del jugador y del equipo para poder decir algo
const VIDA = 40; const FRENO = 6; // días en los que un partido pasa a contar la mitad al ver quién suele jugar, y partidos para fiarse de lo que cede un equipo
const EXIGE = 300; const OLVIDO = 0.5; const MINIMO_CASOS = 5000; // cuánto se exige a cada cosa para contar, cuánto pesa cada temporada frente a la siguiente, y partidos medidos para usarlo
const suma = (v) => { let s = 0; for (const x of v) s += x; return s; }; const entre = (v, n) => v.map((x) => x / n);

// La temporada, día a día. previa: lo que hizo cada jugador en la anterior (resumen()). filas: [{ partido, jugador, equipo, titular, v: [lo de CAJA] }], y los que se quedaron en el banquillo, con banquillo: true y sin v (en la NCAA no se sabe).
export function seguirTemporada(previa = {}) {
  const jugadores = new Map(); const equipos = new Map(); const disponibles = seguirDisponibles(); let liga = null; const eq = (e) => equipos.get(e) ?? equipos.set(e, { n: 0, hace: EQ.map(() => 0), cede: EQ.map(() => 0), margen: 0, noches: [], ultimo: null }).get(e);
  const nivel = (t) => t.margen / (t.n + FRENO); const usual = (t, i) => (t.hace[i] + FRENO * liga[i]) / (t.n + FRENO);
  const seguido = { jugadores, equipos, disponibles,
    // Los compañeros: cuánto más o menos juega hoy cada uno que en los últimos partidos del equipo, por lo que hace de media; también los que ya no están en el equipo. juega: Map jugador → 0 a 1, los que juegan hoy.
    companyeros(equipo, d, juega) {
      const { noches } = eq(equipo); const cambio = new Map(); const total = CAJA.map(() => 0); let todo = 0; for (const g of noches) todo += 0.5 ** ((d - g.d) / VIDA); if (!todo) return { cambio, total };
      for (const id of new Set([...juega.keys(), ...noches.flatMap((g) => [...g.jug])])) { const x = jugadores.get(id); if (!x || x.n < 3 || x.v[MIN] / x.n < 8) continue; let con = 0; for (const g of noches) if (g.jug.has(id)) con += 0.5 ** ((d - g.d) / VIDA); const y = (juega.get(id) ?? 0) - con / todo; const c = x.v.map((v) => (y * v) / x.n); cambio.set(id, c); c.forEach((v, i) => { total[i] += v; }); }
      return { cambio, total };
    },
    // Los rasgos de un jugador para el partido de hoy: { m: su promedio de cada cosa, de(mercado) → [rasgos] }, o null si aún no hay bastante. pista: 1 en casa, 0 fuera, 0,5 en campo neutral.
    jugador(id, { equipo, rival, d, pista, comp }) {
      const x = jugadores.get(id); const [t, r] = [equipos.get(equipo), equipos.get(rival)]; if (!x || x.n < PREVIOS || !t || t.n < PREVIOS_EQUIPO || !liga) return null; const n = x.n; const m = entre(x.v, n); const mm = m[MIN];
      const a = previa[id]; const ant = a && a[0] >= 10 ? a.slice(1).map((v) => v / a[0]) : m; const e10 = entre(x.e10, x.w10); const e3 = entre(x.e3, x.w3); const u5 = suma(x.min.slice(-5)) / Math.min(5, n); const ult = x.min.at(-1); const propio = comp.cambio.get(id); const otros = comp.total.map((v, i) => v - (propio?.[i] ?? 0));
      const cede = EQ.map((_, i) => (r ? r.cede[i] / (r.n + FRENO) : 0) / Math.max(0.5, usual(t, i))); const dif = nivel(t) - (r ? nivel(r) : 0) + 5 * (pista - 0.5); const sd = Math.sqrt(Math.max(0, x.min2 / n - mm * mm)); const sin = Math.min(10, d - x.d); const descanso = t.ultimo === null ? 10 : d - t.ultimo; const f = (c) => cede[EQ.indexOf(c)];
      return { m, n, hechos: x.hechos, de(mercado) {
        const s = CAJA.indexOf(mercado); const y = m[s]; const pm = y / Math.max(8, mm);
        return [((ant[s] - y) * 8) / (n + 8), (((ant[s] / Math.max(8, ant[MIN])) * mm - y) * 20) / (n + 20), pm * (u5 - mm), pm * (e10[MIN] - mm), pm * (e3[MIN] - mm), pm * (ult - mm), ...CEDE[mercado].map((c) => y * f(c)), y * f('fga'), y * f('pts'), ...COMPANYEROS.flatMap((c) => [(y * otros[c]) / 48, (otros[c] * mm) / 240]),
          y * (pista - 0.5), y * (sin <= 1), y * (sin >= 6), y * (sin >= 9), y * (descanso <= 1), y / Math.sqrt(n), (y * x.titular) / n, y * x.salio, pm * (propio?.[MIN] ?? 0), pm * sd, y * Math.min(1, Math.abs(dif) / 20), y * Math.max(-1, Math.min(1, dif / 20)), y, 1, pm * 20 - y, mm / 30, ...SUYO.map((c) => (e10[c] - m[c]) * Math.min(3, y / Math.max(0.5, m[c])))];
      } };
    },
    // Suma una noche: los partidos de un día, con las estadísticas de los equipos y de los jugadores.
    noche(d, juegos, cajas, filas) {
      for (const j of juegos) {
        const todas = filas.get(j.id) ?? []; const suyas = todas.filter((f) => !f.banquillo); disponibles.apunta(d, todas); const c = j.equipos.map((e) => cajas.get(`${j.id}|${e}`)); const vale = c.every((x) => x && EQ.every((k) => Number.isFinite(x.e[k]))); const [h, a] = j.equipos.map(eq);
        if (vale) { liga ??= EQ.map((k) => (c[0].e[k] + c[1].e[k]) / 2); const v = c.map((x) => EQ.map((k) => x.e[k])); const u = [h, a].map((t) => EQ.map((_, i) => usual(t, i))); const [nh, na] = [nivel(h), nivel(a)]; const dif = v[0][0] - v[1][0] - (j.neutral ? 0 : 2.5); h.margen += dif + na; a.margen += nh - dif; [h, a].forEach((t, k) => { t.n++; EQ.forEach((_, i) => { t.hace[i] += v[k][i]; t.cede[i] += v[1 - k][i] - u[1 - k][i]; }); }); liga = liga.map((x, i) => x + ((v[0][i] + v[1][i]) / 2 - x) / 200); }
        [h, a].forEach((t, k) => { t.ultimo = d; if (suyas.length) t.noches.push({ d, jug: new Set(suyas.filter((x) => x.equipo === j.equipos[k]).map((x) => x.jugador)) }); });
        for (const f of suyas) { const x = jugadores.get(f.jugador) ?? { n: 0, v: CAJA.map(() => 0), e10: CAJA.map(() => 0), w10: 0, e3: CAJA.map(() => 0), w3: 0, min: [], min2: 0, titular: 0, hechos: [0, 0] }; const [p, q] = [0.5 ** 0.1, 0.5 ** (1 / 3)]; x.n++; const c = cuantos(f.v); x.hechos = [x.hechos[0] + (c >= 2 ? 1 : 0), x.hechos[1] + (c >= 3 ? 1 : 0)]; f.v.forEach((y, i) => { x.v[i] += y; x.e10[i] = x.e10[i] * p + y; x.e3[i] = x.e3[i] * q + y; }); x.w10 = x.w10 * p + 1; x.w3 = x.w3 * q + 1; x.min.push(f.v[MIN]); if (x.min.length > 5) x.min.shift(); x.min2 += f.v[MIN] ** 2; x.titular += f.titular ? 1 : 0; x.salio = f.titular ? 1 : 0; x.equipo = f.equipo; x.d = d; jugadores.set(f.jugador, x); }
      }
    },
    // Lo que hizo cada jugador, para empezar la temporada siguiente: { id: [partidos, lo de CAJA] }.
    resumen: () => Object.fromEntries([...jugadores].map(([id, x]) => [id, [x.n, ...x.v]])) };
  return seguido;
}

// ───────── doble-doble y triple-doble ─────────
// Cuántas veces llegaría hoy a 10 en dos cosas (o en tres), con lo que se espera de él en cada una y lo que suele variar, y cuántas lo ha hecho esta temporada. Cuánto cuenta cada una se mide con lo que pasó, y nunca se dice más de lo que se ha cumplido (porcentajes.mjs).
const DOBLES = { dd: 2, td: 3 }; const DIEZ = ['pts', 'reb', 'ast', 'stl', 'blk'].map((c) => CAJA.indexOf(c)); const VARIA = [1.6, 1.05, 1.05, 1.1, 1.1]; const cuantos = (v) => DIEZ.reduce((a, i) => a + (v[i] >= 10 ? 1 : 0), 0); const POCO = 0.02; const SUYOS = 8; // a quien no llega a POCO no hace falta medirlo; SUYOS: partidos para fiarse de los suyos
// p: { pts, reb, ast, stl, blk } esperados; n y hechos: sus partidos de esta temporada y en cuántos hizo dos y tres.
function rasgosDobles(p, n, hechos) {
  let v = [1, 0, 0, 0]; DIEZ.forEach((i, k) => { const e = Math.max(0.05, p[CAJA[i]]); const q = curva((1.7 * (e - 9.5)) / (VARIA[k] * Math.sqrt(e))); v = [v[0] * (1 - q), v[0] * q + v[1] * (1 - q), v[1] * q + v[2] * (1 - q), v[2] * q + v[3]]; }); // en cuántas llega a 10: ninguna, una, dos y tres o más
  return Object.fromEntries([['dd', v[2] + v[3]], ['td', v[3]]].map(([m, q], k) => [m, { q, x: [logit(q), logit((hechos[k] + SUYOS * q) / (n + SUYOS))] }]));
}
const pesosDobles = (l) => { if (l.y.length < MINIMO_CASOS / 5 || !l.y.includes(1)) return null; const w = logistica(l.x, l.y, 1); return { ...w, tope: topeDe(l.x.map((x) => curva(aplica(w, x))), l.y) }; }; const dobleHoy = (w, { q, x }) => (q < POCO ? q : Math.min(w.tope, curva(aplica(w, x))));

const deCajas = (cajas) => new Map(cajas.map((c) => [`${c.partido}|${c.equipo}`, c]));

// Mide cuánto cuenta cada cosa. Se le pasan las temporadas de una en una, de la más antigua a la de ahora: .temporada({ juegos, cajas, filas }). lista: si antes del partido se sabe quién falta (NBA); si no, se cuenta con los que jugaron el partido anterior del equipo (NCAA).
export function medidor({ lista }) {
  const uno = (ids) => new Map([...ids].map((id) => [id, 1]));
  const ac = Object.fromEntries(MERCADOS_HOY.map((s) => [s, null])); let previa = null; let arranque = null; let previas; let error; let casos = 0; const dobles = Object.fromEntries(Object.keys(DOBLES).map((m) => [m, { x: [], y: [], desde: 0 }]));
  const pesosDe = (c) => { const { G, z, n, P } = c; const sd = Float64Array.from({ length: P }, (_, i) => Math.sqrt(G[i * P + i] / n)); const quieto = sd.map((v) => +(v < 1e-9)); const A = new Float64Array(P * P); for (let i = 0; i < P; i++) for (let j = 0; j <= i; j++) if (!quieto[i] && !quieto[j]) A[i * P + j] = G[i * P + j] / sd[i] / sd[j]; return resolverPlana(A, new Float64Array(P).fill(EXIGE), z.map((v, i) => (quieto[i] ? 0 : v / sd[i])), P).map((v, i) => (quieto[i] ? 0 : v / sd[i])); };
  return {
    temporada({ juegos, cajas, filas }) {
      const porPartido = Map.groupBy(filas, (f) => f.partido); const cj = deCajas(cajas); const t = seguirTemporada(previa ?? {}); let w = null; let semana = null; previas = new Map(); for (const l of Object.values(dobles)) l.desde = l.y.length; error = Object.fromEntries(MERCADOS_HOY.map((s) => [s, [0, 0, 0]])); for (const c of Object.values(ac)) if (c) { for (const v of [c.G, c.z]) for (let i = 0; i < v.length; i++) v[i] *= OLVIDO; c.n *= OLVIDO; }
      for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) {
        if (Math.floor(d / 7) !== semana) { semana = Math.floor(d / 7); w = MERCADOS_HOY.every((s) => ac[s]?.n >= MINIMO_CASOS) ? Object.fromEntries(MERCADOS_HOY.map((s) => [s, pesosDe(ac[s])])) : null; }
        if (previa) for (const j of hoy) { const todas = porPartido.get(j.id); if (!todas) continue; const suyas = todas.filter((f) => !f.banquillo); j.equipos.forEach((e, k) => {
          const juegan = suyas.filter((f) => f.equipo === e); const comp = t.companyeros(e, d, lista ? new Map(todas.filter((f) => f.equipo === e).map((f) => [f.jugador, t.disponibles.saldra(f.jugador)])) : uno(t.equipos.get(e)?.noches.at(-1)?.jug ?? []));
          for (const f of juegan) { const r = t.jugador(f.jugador, { equipo: e, rival: j.equipos[1 - k], d, pista: j.neutral ? 0.5 : k === 0 ? 1 : 0, comp }); if (!r) continue; const p = {};
            for (const s of MERCADOS_HOY) { const i = CAJA.indexOf(s); const x = r.de(s); const y = f.v[i]; const m = r.m[i]; const P = x.length; const c = (ac[s] ??= { P, n: 0, G: new Float64Array(P * P), z: new Float64Array(P) }); if (w) { let v = m; for (let a = 0; a < P; a++) v += w[s][a] * x[a]; p[s] = Math.max(0, v); const u = error[s]; u[0]++; u[1] += Math.abs(y - m); u[2] += Math.abs(y - p[s]); } for (let a = 0; a < P; a++) { const v = x[a]; if (!v) continue; c.z[a] += v * (y - m); for (let b = 0; b <= a; b++) c.G[a * P + b] += v * x[b]; } c.n++; }
            casos++; if (w) { previas.set(`${j.id}|${f.jugador}`, p); for (const [m, r1] of Object.entries(rasgosDobles(p, r.n, r.hechos))) if (r1.q >= POCO) { dobles[m].x.push(r1.x); dobles[m].y.push(cuantos(f.v) >= DOBLES[m] ? 1 : 0); } } } }); }
        t.noche(d, hoy, cj, porPartido);
      }
      arranque = previa ?? {}; previa = t.resumen();
    },
    // { casos, error: { pts: [lo que falla el promedio, lo que falla esto], … } de la última temporada, previas: Map 'partido|jugador' → { pts: … } lo que se esperaba en cada partido de la última, modelo }
    fin() {
      if (!MERCADOS_HOY.every((s) => ac[s]?.n >= MINIMO_CASOS)) return { casos }; const r2 = (x) => Math.round(x * 100) / 100;
      return { casos, previas, error: Object.fromEntries(Object.entries(error).map(([s, [n, a, b]]) => [s, n ? [r2(a / n), r2(b / n)] : null]).concat(Object.entries(dobles).map(([m, l]) => { // esta temporada, con lo medido solo en las anteriores: los que se decía que lo harían con un 60 % o más
        const w = pesosDobles({ x: l.x.slice(0, l.desde), y: l.y.slice(0, l.desde) }); const g = w ? l.x.slice(l.desde).map((x, i) => [dobleHoy(w, { q: 1, x }), l.y[l.desde + i]]).filter(([q]) => q >= 0.6) : []; return [m, g.length ? { n: g.length, dice: Math.round((100 * suma(g.map(([q]) => q))) / g.length), acierta: Math.round((100 * suma(g.map(([, y]) => y))) / g.length) } : null]; }))), modelo: { dobles: Object.fromEntries(Object.entries(dobles).map(([m, l]) => [m, pesosDobles(l)])), pesos: Object.fromEntries(MERCADOS_HOY.map((s) => [s, [...pesosDe(ac[s])]])), previa: Object.fromEntries(Object.entries(arranque).filter(([, x]) => x[0] >= 10).map(([id, x]) => [id, x.map(r2)])) } };
    },
  };
}

// Para los partidos que vienen. actual: { juegos, cajas, filas } de esta temporada, ya jugados. plantel (NBA): quién está fuera hoy, quién vuelve y la plantilla (disponibles.mjs); sin él, se cuenta con los que jugaron el último partido. Devuelve ({ jugador, equipo, rival, inicio, pista }) → { pts, reb, ast, tpm, stl, blk } esperados y, de 0 a 1, { dd, td }, o null si aún no hay bastante.
export function esperarJugadores({ pesos, previa, dobles }, { juegos, cajas, filas }, plantel = null) {
  const t = seguirTemporada(previa); const cj = deCajas(cajas); const porPartido = Map.groupBy(filas, (f) => f.partido); for (const [d, hoy] of Map.groupBy(juegos, (j) => dia(j.inicio))) t.noche(d, hoy, cj, porPartido); const vistos = new Map();
  const juegan = (equipo, d) => (plantel ? new Map([...t.disponibles.hoy(equipo, d, plantel)].map((id) => [id, t.disponibles.saldra(id)])) : new Map([...(t.equipos.get(equipo)?.noches.at(-1)?.jug ?? [])].map((id) => [id, 1])));
  return ({ jugador, equipo, rival, inicio, pista }) => {
    const d = dia(new Date(inicio).getTime()); const clave = `${equipo}|${d}`; const comp = vistos.get(clave) ?? vistos.set(clave, t.companyeros(equipo, d, juegan(equipo, d))).get(clave); const r = t.jugador(jugador, { equipo, rival, d, pista, comp }); if (!r) return null;
    const p = Object.fromEntries(MERCADOS_HOY.map((s) => { const x = r.de(s); let v = r.m[CAJA.indexOf(s)]; for (let a = 0; a < x.length; a++) v += pesos[s][a] * x[a]; return [s, Math.max(0, v)]; }));
    const d2 = rasgosDobles(p, r.n, r.hechos); for (const m of Object.keys(DOBLES)) if (dobles?.[m]) p[m] = dobleHoy(dobles[m], d2[m]); return p;
  };
}

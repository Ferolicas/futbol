// Lo que va a pasar hoy entre dos equipos en fútbol americano: el rival, los indicadores y el quarterback.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.PRO_DATABASE_URL ||= 'postgres://x@127.0.0.1/x';
const { ajustarCruces, pronosticarCruces, escalas } = await import('../src/cruces.mjs'); const { hoyAmericano, descansoDe } = await import('../src/americano-abiertos.mjs'); const { primerQuarterback } = await import('../src/quarterbacks.mjs'); const { deHoy } = await import('../src/rival.mjs');
let s = 7; const azar = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; const ruido = (d) => (azar() + azar() + azar() - 1.5) * 2 * d; const DIA = 864e5;
// 24 equipos: cada uno con su ataque y su defensa; el indicador «bueno» los ve con menos ruido que el marcador y el «malo» no dice nada.
const E = Array.from({ length: 24 }, (_, i) => ({ id: i + 1, ataque: ((i % 6) - 2.5) * 2, defensa: ((i % 4) - 1.5) * 2 })); const CASA = 3;
function temporada(t, dias = 17) {
  const juegos = []; const datos = new Map(); const hoy = new Map();
  for (let d = 0; d < dias; d++) { const o = [...E].sort(() => azar() - 0.5); for (let k = 0; k < 24; k += 2) {
    const [h, a] = [o[k], o[k + 1]]; const id = t * 10000 + d * 100 + k; const neutral = azar() < 0.1; const campo = neutral ? 0 : CASA / 2; const qb = azar() < 0.15 ? -7 : 0; const m = [23 + h.ataque - a.defensa + campo + qb, 23 + a.ataque - h.defensa - campo]; const p = m.map((x) => Math.max(0, Math.round(x + ruido(8))));
    juegos.push({ id, inicio: Date.UTC(t, 8, 5) + d * 7 * DIA, equipos: [h.id, a.id], neutral, q: p.map((x) => [Math.floor(x / 4), Math.floor(x / 4), Math.floor(x / 4), x - 3 * Math.floor(x / 4)]), extra: [0, 0] }); [h, a].forEach((e, i) => datos.set(`${id}|${e.id}`, { bueno: m[i] + ruido(2), malo: azar() })); hoy.set(id, { dif: [qb, 0], suma: [qb, 0] });
  } }
  return { juegos, datos, hoy };
}
const T = [2020, 2021, 2022, 2023, 2024].map((t) => temporada(t)); const r = ajustarCruces('nfl', T, ['bueno', 'malo']);

test('fútbol americano: contar el rival y los indicadores acierta más que el promedio, y lo que dice del ganador se cumple', () => {
  assert.equal(r.error.partidos, 17 * 12); assert.ok(r.error.equipo.hoy < r.error.equipo.promedio - 0.5, JSON.stringify(r.error)); assert.ok(r.error.ambos.hoy < r.error.ambos.promedio); assert.ok(r.error.gana68.partidos > 30); assert.ok(Math.abs(r.error.gana68.dice - r.error.gana68.acierta) < 12, JSON.stringify(r.error));
  const pesos = r.modelo.dif.pesos; assert.ok(pesos[2] > 0.5, 'el quarterback cuenta'); assert.equal(pesos.length, 2 + 2 + 4); assert.deepEqual(Object.keys(r.modelo.partes), ['FG', 'Q1', 'Q2', 'Q3', 'Q4', 'H1', 'H2']);
  assert.equal(ajustarCruces('nfl', T.slice(0, 2), ['bueno', 'malo']).modelo, undefined); // con pocos partidos no se mide nada
});
test('fútbol americano: un partido que viene, con su campo, su rival y su quarterback', () => {
  const modelo = JSON.parse(JSON.stringify(r.modelo)); const { juegos, datos } = T.at(-1); const ahora = juegos.at(-1).inicio + 5 * DIA; const de = pronosticarCruces('nfl', modelo, { juegos, datos }, ahora); const nada = { dif: [0, 0], suma: [0, 0] };
  const orden = [...E].sort((a, b) => a.ataque + a.defensa - b.ataque - b.defensa); const [malo, bueno] = [orden[0].id, orden.at(-1).id]; const p = { inicio: ahora, neutral: false, hoy: nada };
  const casa = de({ local: bueno, visitante: malo, ...p }); const fuera = de({ local: malo, visitante: bueno, ...p }); const neutral = de({ local: bueno, visitante: malo, ...p, neutral: true }); assert.ok(casa.FG.gana > 0.68 && fuera.FG.gana < 0.4); assert.ok(casa.FG.dif > neutral.FG.dif && neutral.FG.dif > -fuera.FG.dif);
  const sinQb = de({ local: bueno, visitante: malo, ...p, hoy: { dif: [-7, 0], suma: [-7, 0] } }); assert.ok(sinQb.FG.dif < casa.FG.dif - 3); assert.ok(deHoy('total_equipo', sinQb.FG, 0) < deHoy('total_equipo', casa.FG, 0) - 2);
  assert.ok(Math.abs(deHoy('total_equipo', casa.FG, 0) + deHoy('total_equipo', casa.FG, 1) - casa.FG.suma) < 1e-9); assert.ok(casa.FG.menos < deHoy('total_equipo', casa.FG, 1)); assert.equal(de({ local: 900, visitante: 901, ...p }), null);
  const sinDatos = pronosticarCruces('nfl', modelo, { juegos, datos: new Map([...datos].slice(0, 200)) }, ahora)({ local: bueno, visitante: malo, ...p }); assert.ok(Number.isFinite(sinDatos.FG.dif)); // los de ayer aún no tienen estadísticas
});
test('indicadores: cada uno en su escala, sin contar los que faltan', () => { const e = escalas([{ a: 1 }, { a: 3 }, {}, { a: null }], ['a', 'b']); assert.deepEqual(e, { media: [2, 0], escala: [1, 1] }); });
test('NFL: lo que cambia ese día', () => {
  const extra = { suplente: -0.08, valores: { 11: 0.2, 12: 0.05 }, medias: { 1: 0.2, 2: 0.1 }, techos: { 1: 1, 2: 0 } }; const inicio = Date.UTC(2026, 11, 25); const p = { equipos: [1, 2], inicio, neutral: false, anteriores: [inicio - 7 * DIA, inicio - 4 * DIA] };
  const r2 = (o) => JSON.parse(JSON.stringify(o), (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)); assert.deepEqual(r2(hoyAmericano('nfl', extra, { ...p, qb: [11, 12] })), { dif: [0.05, 3, 0, 0], suma: [-0.05, 1, 0, 0] }); assert.deepEqual(r2(hoyAmericano('nfl', extra, { ...p, qb: [99, 12] })), { dif: [-0.23, 3, 0, 0], suma: [-0.33, 1, 0, 0] }); // el 99 no tiene números: cuenta como un suplente
  assert.deepEqual(r2(hoyAmericano('nfl', extra, { ...p, neutral: true })), { dif: [0, 3, 0, 0], suma: [0, 0, 0, 0] }); assert.deepEqual(hoyAmericano('ncaaf', null, p), { dif: [0, 0], suma: [0, 0] }); assert.equal(descansoDe(inicio, undefined), 8); assert.equal(descansoDe(inicio, inicio - 300 * DIA), 8);
  const d = { depthchart: [{ positions: { lt: { athletes: [{ id: '5' }] } } }, { positions: { qb: { athletes: [{ id: '11' }, { id: '12' }] } } }] }; assert.equal(primerQuarterback(d, new Set()), 11); assert.equal(primerQuarterback(d, new Set([11])), 12); assert.equal(primerQuarterback(d, new Set([11, 12])), null); assert.equal(primerQuarterback({}, new Set()), null);
});
test('NFL y NCAAF: lo que falta en ataque y en defensa', () => {
  const inicio = Date.UTC(2026, 11, 25); const p = { equipos: [1, 2], inicio, neutral: false, anteriores: [inicio - 7 * DIA, inicio - 7 * DIA] }; const j = (id, nivel, x = {}) => ({ id, parte: 1, sano: 1, faltas: 0, fijo: 1, nivel, ...x }); const red2 = (o) => ({ dif: o.dif.map((v) => Math.round(v * 100) / 100), suma: o.suma.map((v) => Math.round(v * 100) / 100) });
  const nfl = { suplente: -0.08, valores: {}, medias: {}, techos: {}, plantillas: { 1: [j(5, [0.9, 0]), j(6, [0, 0.8])], 2: [j('XxYy00', [1, 0], { nombre: 'Juan Pérez' })] } };
  assert.deepEqual(red2(hoyAmericano('nfl', nfl, { ...p, bajas: { fuera: [{ id: 5, nombre: 'Uno', equipo: 1 }], vuelven: [] } })), { dif: [0, 0, -0.9, 0], suma: [0, 0, -0.9, 0] }); // le falta uno del ataque al local
  assert.deepEqual(red2(hoyAmericano('nfl', nfl, { ...p, bajas: { fuera: [{ id: 9, nombre: 'Juan Perez', equipo: 2 }], vuelven: [] } })), { dif: [0, 0, 1, 0], suma: [0, 0, -1, 0] }); // sin número de ESPN, por el nombre
  const uni = { plantillas: { 1: [j(5, [2, 0], { faltas: 1 }), j(6, [1, 0], { faltas: 1, fijo: 0.5 })], 2: [j(7, [0, 1])] } }; assert.deepEqual(red2(hoyAmericano('ncaaf', uni, p)), { dif: [-2, 0], suma: [-2, 0] }); // no se publica la lista: cuenta el fijo que no jugó el último partido
  assert.deepEqual(red2(hoyAmericano('ncaaf', uni, { ...p, bajas: { fuera: [], vuelven: [{ id: 5, nombre: 'Uno', equipo: 1 }] } })), { dif: [0, 0], suma: [0, 0] });
});

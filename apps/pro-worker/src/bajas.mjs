// Los que no juegan hoy: cuánto pierde un equipo sin ellos, o recupera con los que vuelven, comparado con los que ha tenido en sus últimos partidos (que es con quienes se ha medido lo que vale). Todos los deportes menos el baloncesto. Lógica pura.
// De cada jugador cuenta lo que aporta en los partidos que juega (nivel, un número por cada cosa que se mide) y qué parte de los últimos partidos de su equipo ha jugado. Si hoy falta, se pierde su nivel por esa parte: quien ya llevaba un mes fuera no cambia nada, porque el equipo ya se ha medido sin él.
// Cuánto cuenta después cada cosa en el marcador lo miden las temporadas anteriores (cruces.mjs y futbol-rival.mjs).
import { buscarJugador } from './espn-deportes.mjs';

export const RACHA = 3; // faltar estos partidos seguidos es una baja; faltar menos, descanso o turno
const suma = (v) => v.reduce((a, b) => a + b, 0); const red = (x) => Math.round(x * 1e4) / 1e4;

// columnas: cuántas cosas se miden. vida: partidos del equipo en los que uno pasa a contar la mitad. freno: partidos que hacen falta para fiarse del nivel de un jugador. ventana: cuántos partidos del equipo se miran.
// habitual: la parte de los partidos que juega, estando sano, quien se echa de menos si falta; con los demás no se puede saber si es baja o no le tocaba.
const HABITUAL = 0.85;
export function seguirPlantillas({ columnas, vida = 10, freno = 3, ventana = 30, habitual = HABITUAL }) {
  const equipos = new Map(); const donde = new Map(); // donde: el equipo con el que jugó cada uno por última vez
  const de = (e) => equipos.get(e) || equipos.set(e, { n: 0, jugadores: new Map() }).get(e);
  // Cada jugador que sigue en el equipo: { id, parte: qué parte de los últimos partidos ha jugado, sano: la que juega cuando no es baja, faltas: los partidos seguidos que lleva sin jugar, fijo: la parte que jugó desde que llegó hasta su último partido, nivel }.
  const plantilla = (e) => {
    const x = de(e); const total = Math.min(x.n, ventana); if (!total) return []; const peso = Array.from({ length: total }, (_, i) => 0.5 ** (i / vida)); const todo = suma(peso); const r = [];
    for (const [id, l] of x.jugadores) {
      if (donde.get(id) !== e) continue; const suyos = l.filter((p) => x.n - p.i <= ventana); if (!suyos.length) { x.jugadores.delete(id); continue; }
      const nivel = new Array(columnas).fill(0); let w = 0; let sanos = 0; let antes = x.n - Math.min(total, x.n) - 1; for (const p of suyos) { const f = peso[x.n - 1 - p.i]; w += f; p.v.forEach((v, k) => { nivel[k] += f * v; }); sanos += p.i - antes - 1 >= RACHA ? 1 : p.i - antes; antes = p.i; }
      const cola = x.n - 1 - antes; sanos += cola >= RACHA ? 0 : cola; r.push({ id, parte: w / todo, sano: Math.min(1, suyos.length / sanos), faltas: cola, fijo: suyos.length / (Math.min(total, x.n - suyos[0].i) - cola), nivel: nivel.map((v) => v / (w + freno)) });
    } return r;
  };
  return {
    // Lo que cambió ese día en cada cosa, contado como en un partido que viene: faltan los habituales que no jugaron. jugaron: Set de los que jugaron.
    cambio: (e, jugaron) => { const l = plantilla(e); return cambioHoy(l, columnas, new Set(l.filter((j) => j.sano >= habitual && !jugaron.has(j.id)).map((j) => j.id))); },
    // Lo mismo donde no se publica quién falta (ausentes).
    previsto: (e, minimo) => { const l = plantilla(e); return cambioHoy(l, columnas, new Set(l.filter((j) => ausente(j, minimo)).map((j) => j.id))); },
    // Después del partido. jugadores: [{ id, v: [n] }], lo que hizo cada uno de los que jugaron.
    sumar: (e, jugadores) => { const x = de(e); for (const { id, v } of jugadores) { donde.set(id, e); (x.jugadores.get(id) || x.jugadores.set(id, []).get(id)).push({ i: x.n, v }); } x.n++; },
    plantilla,
  };
}
// Donde no se publica quién falta, se cuenta con que no juega quien venía jugando casi siempre y lleva `minimo` partidos seguidos o más sin jugar.
export const ausente = (j, minimo) => j.faltas >= minimo && j.fijo >= HABITUAL;
// En los partidos ya jugados no se sabe quién estaba en la lista de lesionados aquel día. Donde se descansa a menudo (béisbol), se cuenta como baja al que faltó varios partidos seguidos, contando ese. partidos: [{ equipos: [a, b], jugaron: [[id], [id]] }], en orden. Devuelve (partido, lado) => { has: (id) => si podía jugar }.
export function quienPodia(partidos) {
  const van = new Map(); const juega = new Map(); const turno = partidos.map((p) => p.equipos.map((e, k) => { const n = van.get(e) ?? 0; van.set(e, n + 1); for (const id of p.jugaron[k]) (juega.get(`${e}|${id}`) || juega.set(`${e}|${id}`, []).get(`${e}|${id}`)).push(n); return n; }));
  return (i, k) => ({ has: (id) => { const l = juega.get(`${partidos[i].equipos[k]}|${id}`) ?? []; const n = turno[i][k]; let a = 0; let z = l.length; while (a < z) { const m = (a + z) >> 1; if (l[m] < n) a = m + 1; else z = m; } return l[a] === n || (l[a] ?? Infinity) - (l[a - 1] ?? -1) - 1 < RACHA; } });
}
// La plantilla de un equipo para guardarla con el modelo. Quien no cambia nada, juegue o no, no se guarda.
export const guardable = (l) => l.filter((j) => j.nivel.some((v) => Math.abs(v) * j.parte > 3e-3)).map((j) => ({ id: j.id, parte: red(j.parte), sano: red(j.sano), faltas: j.faltas, fijo: red(j.fijo), nivel: j.nivel.map(red) }));
// Lo que cambia en un partido que viene. plantilla: la guardada, con `nombre` si la fuente numera a los jugadores a su manera. fuera: Set de ids de los que no juegan. Los demás cuentan con lo que juegan estando sanos.
export const cambioHoy = (plantilla, columnas, fuera) => { const r = new Array(columnas).fill(0); for (const j of plantilla ?? []) { const d = (fuera.has(j.id) ? 0 : j.sano) - j.parte; j.nivel.forEach((v, k) => { r[k] += d * v; }); } return r; };
// Los ids de la plantilla que están en la lista de lesionados de ESPN. bajas: [{ id, nombre }]. Se buscan por su id o, si la plantilla lleva los números de otra fuente (y entonces el nombre), por el nombre.
export function buscarBajas(plantilla, bajas) {
  const r = new Set(); for (const b of bajas) { const j = (plantilla ?? []).find((x) => x.nombre === undefined && x.id === b.id) ?? buscarJugador(b.nombre, (plantilla ?? []).filter((x) => x.nombre !== undefined)); if (j) r.add(j.id); } return r;
}
// Quiénes no juegan hoy en un equipo: los que están en la lista de lesionados y los que llevan varios partidos sin jugar aunque no estén en ella (bajados a filiales, traspasados o sin sitio), menos los que acaban de salir de la lista o son duda, que vuelven. fuera y vuelven: [{ id, nombre, equipo }].
// minimo: donde no se publica quién falta, los partidos seguidos sin jugar con los que se cuenta como baja a un fijo; null donde hay lista.
export function faltanHoy(plantilla, equipo, { fuera = [], vuelven = [] } = {}, minimo = null) {
  const de = (l) => buscarBajas(plantilla, l.filter((b) => b.equipo === equipo)); const vuelve = de(vuelven); return new Set([...de(fuera), ...(plantilla ?? []).filter((j) => (minimo === null ? j.faltas >= RACHA : ausente(j, minimo)) && !vuelve.has(j.id)).map((j) => j.id)]);
}
// Lo que cambia ese día en un partido (dif: uno menos otro; suma: los dos juntos), con lo que pierde o recupera cada equipo. falta: [[…], […]].
export const conFaltas = ({ dif, suma: s }, [a, b]) => ({ dif: [...dif, ...a.map((x, i) => x - b[i])], suma: [...s, ...a.map((x, i) => x + b[i])] });

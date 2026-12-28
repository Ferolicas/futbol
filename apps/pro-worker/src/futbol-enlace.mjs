// Fútbol: qué equipo, partido y jugador de ESPN es cada uno de los que ya estaban en la base con el número de la otra fuente. Lógica pura.
export const NUEVO = 1e9; // el número de casa de un equipo o jugador que solo está en ESPN: este más el suyo
const LETRAS = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };
export const limpio = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øłđðıßæœþ]/g, (c) => LETRAS[c]).replace(/[^a-z0-9]+/g, ' ').trim();
const palabras = (s) => limpio(s).split(' ').filter(Boolean); const comunes = (a, b) => { const x = new Set(palabras(a)); return palabras(b).filter((p) => p.length > 2 && x.has(p)).length; };
// Parejas de mayor a menor puntuación, cada uno una sola vez.
function emparejar(puntos) { const r = new Map(); const usados = new Set(); for (const [a, b, v] of puntos.sort((x, y) => y[2] - x[2])) if (!r.has(a) && !usados.has(b)) { r.set(a, [b, v]); usados.add(b); } return r; }

// ───────── equipos ─────────
// Por el calendario: el que juega en la misma competición a la misma hora, con los mismos goles y un nombre parecido. eventos: filaCalendario() (futbol-espn.mjs). partidos: [{ comp, t, local_id, visitante_id, goles_local, goles_visitante, local, visitante, le, ve }]; le y ve: su número en ESPN, si ya se sabe. ya: los que ya se saben.
// Hace falta que el nombre se parezca, que su rival ya se sepa quién es, o que haya coincidido en tres partidos y en ninguno con otro candidato igual de bueno. Se repite mientras salgan más: cada equipo que se encuentra descubre a sus rivales.
export function enlazarEquipos(eventos, partidos, ya = new Map()) {
  const r = new Map(); for (;;) { const mas = vuelta(eventos, partidos, new Map([...ya, ...r])); if (!mas.size) return r; for (const [a, b] of mas) r.set(a, b); }
}
const SUB = (n) => String(n).match(/\bU-?(\d\d)\b/)?.[1]; // los juveniles no son el primer equipo
function vuelta(eventos, partidos, ya) {
  const por = Map.groupBy(partidos, (p) => p.comp); const votos = new Map(); const puestos = new Set(ya.values());
  for (const e of eventos) for (const p of por.get(e.comp) ?? []) { if (Math.abs(p.t - e.t) > 3 * 36e5) continue; for (const [x, id, n, suyo, g, h, rival, r] of [[e.local, p.local_id, p.local, p.le, e.goles?.[0], p.goles_local, e.visitante, p.visitante_id], [e.visitante, p.visitante_id, p.visitante, p.ve, e.goles?.[1], p.goles_visitante, e.local, p.local_id]]) {
    if (SUB(n) !== SUB(x.nombre) || ya.has(x.espn) || suyo != null || puestos.has(id) || (ya.has(rival.espn) && ya.get(rival.espn) !== r)) continue; const c = comunes(x.nombre, n); const seguro = ya.get(rival.espn) === r;
    const m = votos.get(x.espn) || votos.set(x.espn, new Map()).get(x.espn); const v = m.get(id) ?? { n: 0, puntos: 0, nombre: c, seguro: false }; v.n++; v.puntos += 1 + (g != null && g === h ? 0.5 : 0) + 3 * c + (seguro ? 5 : 0); v.seguro ||= seguro; m.set(id, v);
  } }
  const r = emparejar([...votos].flatMap(([a, m]) => [...m].map(([b, v]) => [a, b, v.puntos]))); return new Map([...r].filter(([a, [b]]) => { const m = votos.get(a); const v = m.get(b); return v.nombre > 0 || v.seguro || (v.n >= 3 && [...m].every(([i, x]) => i === b || x.puntos < 0.7 * v.puntos)); }).map(([a, [b]]) => [a, b]));
}
// Los que no han coincidido en ningún partido: el único equipo sin enlazar que se llama igual. nuevos: [{ espn, nombre }]; suyos: [{ id, nombre }].
export function enlazarNombres(nuevos, suyos) {
  const por = Map.groupBy(suyos, (e) => limpio(e.nombre)); return new Map(nuevos.flatMap((x) => { const l = por.get(limpio(x.nombre)) ?? []; return l.length === 1 && nuevos.filter((y) => limpio(y.nombre) === limpio(x.nombre)).length === 1 ? [[x.espn, l[0].id]] : []; }));
}

// ───────── partidos ─────────
// filas: los de ESPN con los equipos ya enlazados. suyos: los de la base. Primero por su número; si no, los mismos equipos en la misma competición en esos días (un aplazado, en la fecha más cercana). Devuelve Map de ESPN → el de casa.
const CERCA = 3 * 864e5;
export function enlazarPartidos(filas, suyos) {
  const r = new Map(suyos.filter((p) => p.espn_id != null).map((p) => [p.espn_id, p.id])); const libres = Map.groupBy(suyos.filter((p) => p.espn_id == null), (p) => `${p.comp}|${p.local_id}|${p.visitante_id}`); const puntos = [];
  for (const e of filas) if (!r.has(e.espn)) for (const p of libres.get(`${e.comp}|${e.local_id}|${e.visitante_id}`) ?? []) { const d = Math.abs(p.t - e.t); if (d <= CERCA || (p.estado !== 'final' && p.estado !== 'en_juego')) puntos.push([e.espn, p.id, -d]); }
  for (const [a, [b]] of emparejar(puntos)) r.set(a, b);
  // Por jugar y con el campo cambiado: el mismo partido. El campo bueno es el de ESPN.
  const usados = new Set(r.values()); for (const e of filas) if (!r.has(e.espn)) { const p = (libres.get(`${e.comp}|${e.visitante_id}|${e.local_id}`) ?? []).find((x) => !usados.has(x.id) && x.estado === 'programado' && Math.abs(x.t - e.t) <= CERCA); if (p) { r.set(e.espn, p.id); usados.add(p.id); } }
  return r;
}

// ───────── jugadores ─────────
// Cuánto se parecen "Viktor Gyökeres" y "V. Gyökeres": la parte de las palabras del segundo que están en el primero, y menos si la inicial no es la suya.
export function parecido(completo, corto) {
  const x = palabras(completo); const y = palabras(corto); const largas = y.filter((p) => p.length > 1); const iguales = largas.filter((p) => x.includes(p)).length; if (!iguales) return 0; const inicial = y.find((p) => p.length === 1); return (iguales / largas.length) * (!inicial || x.some((p) => p[0] === inicial) ? 1 : 0.4);
}
// Por el nombre, dentro de su equipo y solo si no hay duda. nuevos: [{ id, nombre, equipo }]; suyos: [{ id, nombre, equipo_id }].
export function enlazarJugadores(nuevos, suyos) {
  const iguales = (a, b) => parecido(a.nombre, b.nombre) === 1 || parecido(b.nombre, a.nombre) === 1; const r = new Map(); const unico = (l) => (l.length === 1 ? l[0] : null);
  for (const a of nuevos) { const b = unico(suyos.filter((x) => x.equipo_id === a.equipo && iguales(a, x))); if (b && nuevos.filter((x) => x.equipo === a.equipo && iguales(x, b)).length === 1) r.set(a.id, b.id); } return r;
}

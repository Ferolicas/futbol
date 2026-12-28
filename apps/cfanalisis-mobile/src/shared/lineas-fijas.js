// Lo común de todas las líneas fijas, de jugadores y de equipos, en todos los deportes: salen solo de los partidos de cada uno en la temporada. Lógica pura.
export const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const decimal = (n) => Math.round(n * 10) / 10 || 0;

// El .5 que queda justo debajo del promedio (o el mismo promedio, si acaba en .5): 118,8 → 118,5 y 118,3 → 117,5.
export const medioPunto = (promedio) => Math.floor(promedio - 0.5) + 0.5;
// El número entero al que llega el promedio, para las líneas de "N o más"; null si no llega a 1.
export const entero = (promedio) => (promedio >= 1 ? Math.floor(promedio) : null);

// Rachas de una línea, en partidos seguidos cumpliéndola (reglas del dueño). cumple: si la cumplió en cada partido, del más antiguo al más reciente.
// racha_max: la más larga. racha: los que lleva ahora. racha_fallo: en cuántos suele fallar; al fallar baja a lo que aguantó (0 si falla dos seguidos) y vuelve a subir cuando los que lleva lo superan.
export function rachas(cumple) {
  const r = { racha_max: 0, racha_fallo: 0, racha: 0 };
  for (const si of cumple) {
    if (si) { r.racha++; r.racha_max = Math.max(r.racha_max, r.racha); r.racha_fallo = Math.max(r.racha_fallo, r.racha); } else { r.racha_fallo = r.racha; r.racha = 0; }
  }
  return r;
}

// La línea fija de unos valores (lo que hizo en cada partido, del más antiguo al más reciente): { linea, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora }, o null si no tiene.
// lineaDe(promedio): su línea, que se cumple al llegar a ella. ahora: su nivel de hoy, con todos sus indicadores (tendencia.mjs); null en los mercados de sí o no, que no llevan promedios. Los dos, con un decimal, para enseñarlos; el promedio nunca se redondea hasta la línea siguiente (19,96 → 19,9).
export function lineaDeValores(x, lineaDe, ahora) {
  if (!x.length) return null; const total = media(x); const linea = lineaDe(total); if (linea === null) return null;
  const cumple = x.map((n) => n >= linea);
  return { linea, de: x.length, cumplidos: cumple.filter(Boolean).length, ...rachas(cumple),
    ...(ahora === null ? { promedio: null, ahora: null } : { promedio: lineaDe(decimal(total)) === linea ? decimal(total) : Math.floor(total * 10) / 10, ahora: decimal(ahora) }) };
}
// Los mercados de sí o no: solo tienen línea si lo ha hecho en la mitad de sus partidos o más.
export const siONo = (promedio) => (promedio >= 0.5 ? 1 : null);

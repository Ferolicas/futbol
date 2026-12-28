// Lo común de todas las líneas, de jugadores y de equipos, en todos los deportes: el ,5 que queda justo debajo de lo que se espera hoy, y aparte su promedio de la temporada y cómo le ha ido con esa línea. Lógica pura.
export const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const decimal = (n) => Math.round(n * 10) / 10 || 0;

// El .5 que queda justo debajo de un número (o él mismo, si acaba en .5): 118,8 → 118,5 y 118,3 → 117,5.
export const medioPunto = (promedio) => Math.floor(promedio - 0.5) + 0.5;

// Rachas de una línea, en partidos seguidos cumpliéndola (reglas del dueño). cumple: si la cumplió en cada partido, del más antiguo al más reciente.
// racha_max: la más larga. racha: los que lleva ahora. racha_fallo: en cuántos suele fallar; al fallar baja a lo que aguantó (0 si falla dos seguidos) y vuelve a subir cuando los que lleva lo superan.
export function rachas(cumple) {
  const r = { racha_max: 0, racha_fallo: 0, racha: 0 };
  for (const si of cumple) {
    if (si) { r.racha++; r.racha_max = Math.max(r.racha_max, r.racha); r.racha_fallo = Math.max(r.racha_fallo, r.racha); } else { r.racha_fallo = r.racha; r.racha = 0; }
  }
  return r;
}

// La línea de unos valores (lo que hizo en cada partido, del más antiguo al más reciente): { linea, de, cumplidos, racha_max, racha_fallo, racha, promedio, ahora }, o null si no tiene.
// lineaDe(promedio): su línea, que se cumple al llegar a ella. ahora: lo que se espera hoy, con todos sus indicadores; null en los mercados de sí o no, que no llevan promedios. Los dos, con un decimal, para enseñarlos.
export function lineaDeValores(x, lineaDe, ahora) {
  if (!x.length) return null; const total = media(x); const linea = lineaDe(total); if (linea === null) return null;
  const cumple = x.map((n) => n >= linea);
  return { linea, de: x.length, cumplidos: cumple.filter(Boolean).length, ...rachas(cumple),
    ...(ahora === null ? { promedio: null, ahora: null } : { promedio: decimal(total), ahora: decimal(ahora) }) };
}
// La línea de un mercado con número: el ,5 justo debajo de lo que se espera hoy. desde: lo mínimo para que ese mercado salga; basta con que llegue su promedio o lo de hoy. Quien no lo ha hecho nunca en la temporada no tiene línea. margen: puede ser negativa (los hándicaps).
export function lineaDeHoy(x, ahora, { desde = 0.5, margen = false } = {}) {
  if (!x.length || !Number.isFinite(ahora)) return null; const hoy = decimal(ahora); if (!margen && (hoy < 0.5 || !(media(x) > 0) || Math.max(media(x), hoy) < desde)) return null; return lineaDeValores(x, () => medioPunto(hoy), hoy);
}
// Los mercados de sí o no: solo tienen línea si hoy se cumplen con un 75 % o más. hoy: su probabilidad en este partido; sin ella no salen, que lo hecho en pocos partidos no es un porcentaje.
export const siONo = (hoy, minimo = 0.75) => () => (hoy >= minimo ? 1 : null);

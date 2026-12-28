// La barra que va debajo de cada pick con el partido en juego o terminado: se llena según lo que lleva y se pone verde al cumplirlo. Lógica pura.
// Cada pick dice cómo se mide: { modo, valor, meta, tope }.
//   mas: hay que llegar a la meta. menos: no hay que pasarla. margen: diferencia con el rival, que tiene que superar la meta (tope: a qué distancia de ella la barra está vacía). bin: se cumple (true), no (false) o aún no se sabe (null).
const META = 96.5; // dónde va la marca de la meta, en % del ancho
const TOPE = { nba: 30, ncaab: 30, nfl: 24, ncaaf: 28, nhl: 5, ncaah: 5, mlb: 8, ncaabe: 10 };
const limitar = (x) => Math.min(META, Math.max(0, x)); const conSigno = (n) => (n > 0 ? `+${n}` : `${n}`);

// Lo que se dibuja: { ancho: % lleno, texto: lo que lleva, marca: la meta (null si ya se cumplió o ya se pasó), clase: '', 'ok' o 'mal' }. null si el pick está anulado.
export function dibujarBarra({ modo, valor, meta, tope }, estado = 'activa') {
  if (estado === 'anulada') return null; const fallo = estado === 'fallo';
  if (modo === 'bin') {
    const si = estado === 'acierto' || (valor === true && !fallo); return { ancho: si ? 100 : 0, texto: si ? 'Sí' : valor === null && !fallo ? '–' : 'No', marca: si ? null : 'Sí', clase: si ? 'ok' : fallo ? 'mal' : '' };
  }
  const margen = modo === 'margen'; const n = margen ? conSigno : String; const texto = valor === null ? '–' : n(valor); const marca = n(margen ? Math.ceil(meta) : meta); const lleno = valor === null ? 0 : limitar(margen ? (1 - (meta - valor) / tope) * META : meta > 0 ? (valor / meta) * META : 0);
  if (modo === 'menos') return valor > meta || fallo ? { ancho: 100, texto, marca: null, clase: 'mal' } : { ancho: lleno, texto, marca, clase: estado === 'acierto' ? 'ok' : '' };
  if (estado === 'acierto' || (!fallo && valor !== null && (margen ? valor > meta : valor >= meta))) return { ancho: 100, texto, marca: null, clase: 'ok' };
  return { ancho: lleno, texto, marca, clase: fallo ? 'mal' : '' };
}

// Un pick de equipo o de partido de los deportes sin fútbol. valor: lo que lleva en ese mercado (en ganador y hándicap, la diferencia con el rival); null si esa parte no ha empezado.
export function barraEncuentro(r, valor, deporte) {
  if (r.mercado === 'ganador' || r.mercado === 'handicap') return { modo: 'margen', valor, meta: r.mercado === 'ganador' ? 0.5 : 0 - Number(r.linea), tope: TOPE[deporte] };
  return { modo: r.lado === 'over' ? 'mas' : 'menos', valor: valor ?? 0, meta: Number(r.linea) };
}

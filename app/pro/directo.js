// El directo en el navegador: juntar lo que ha cambiado con lo que ya se ve, y el reloj con segundos. Todo puro menos la hora del servidor.

const LISTAS = ['cuartos', 'recomendaciones', 'recomendacionesJugador', 'encuentro', 'jugadores', 'estadisticas', 'conteo', 'bloqueados'];
// Los datos del día con unos partidos puestos al día. Los partidos siguen en su sitio; cada uno lleva cuándo se actualizó (version).
export function juntar(datos, nuevos) {
  const hay = new Set(datos.partidos.map((p) => p.id)); const de = new Map(nuevos.partidos.filter((p) => hay.has(p.id)).map((p) => [p.id, { ...p, version: nuevos.generado }]));
  return { ...datos, partidos: datos.partidos.map((p) => de.get(p.id) ?? p), ...Object.fromEntries(LISTAS.filter((k) => datos[k]).map((k) => [k, [...datos[k].filter((x) => !de.has(x.partido_id)), ...(nuevos[k] ?? []).filter((x) => de.has(x.partido_id))]])) };
}

// Lo que va adelantado el servidor respecto al reloj del aparato, que puede estar mal puesto. Cada respuesta llega con algo de retraso, así que vale la mayor de las medidas.
let adelanto = null;
export function ponerHora(generado, ahora = Date.now()) { const x = Date.parse(generado) - ahora; if (Number.isFinite(x)) adelanto = adelanto === null || Math.abs(x - adelanto) > 10000 ? x : Math.max(adelanto, x); return adelanto; }
export const horaServidor = (ahora = Date.now()) => ahora + (adelanto ?? 0);

// «62:14»: lo que marca el reloj de un partido que empezó a contar en `cero`.
export function minutoSegundo(cero, ahora) { const s = Math.max(0, Math.floor((ahora - new Date(cero).getTime()) / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }

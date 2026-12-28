import { accesoPro, limitar } from '../../../pro/_lib/acceso';
import { datosPartidos, datosPro } from '../../../pro/_lib/datos';

export const dynamic = 'force-dynamic';

// Los picks sin cuota solo van a quien los pide (la web): las apps instaladas no saben enseñarlos. Tampoco las líneas fijas de equipo ni el fútbol, que no lleva cuotas. En las de jugador, que no llevan frecuencia, se les pone la suya: es lo que enseñan.
const vieja = (r) => !r.fija && ['FG', 'H1', 'Q1'].includes(r.ambito) && r.mercado !== 'ambos' && r.lado !== 'over';
const deJugador = (r) => r.jugador_id !== undefined || r.jugador !== undefined;
const sirve = (r) => r.cuota !== null && (deJugador(r) || vieja(r));
const conFrecuencia = (r) => (r.fija && r.frecuencia == null && r.partidos_previos ? { ...r, frecuencia: r.cumplidos / r.partidos_previos } : r);
const conCuota = (datos) => ({ ...datos, ...Object.fromEntries(['recomendaciones', 'recomendacionesJugador', 'encuentro', 'noCumplieron'].filter((l) => datos[l]).map((l) => [l, datos[l].filter(sirve).map(conFrecuencia)])) });

// Versión gratis en la web de los deportes que traen los picks al abrir cada partido (NCAAB y fútbol): los de los partidos sin terminar salen por api/pro/menos.
const sinAbrir = (datos) => { const fin = new Set(datos.partidos.filter((p) => p.estado === 'final').map((p) => p.id)); return { ...datos, bloqueados: [], ...Object.fromEntries(['recomendaciones', 'recomendacionesJugador', 'encuentro'].filter((l) => datos[l]).map((l) => [l, datos[l].filter((r) => fin.has(r.partido_id))])) }; };

export async function GET(request) {
  const url = new URL(request.url);
  const deporte = url.searchParams.get('deporte'); const partidos = url.searchParams.get('partidos'); // partidos: solo esos, puestos al día (el directo)
  if (partidos !== null && !/^\d{1,10}(,\d{1,10}){0,39}$/.test(partidos)) return Response.json({ error: 'Partidos no válidos' }, { status: 400 });
  const ids = partidos === null ? null : [...new Set(partidos.split(',').map(Number))]; if (ids?.some((id) => id > 2147483647)) return Response.json({ error: 'Partidos no válidos' }, { status: 400 });
  const [{ completo }, todos] = await Promise.all([accesoPro(), ids ? datosPartidos(deporte, ids) : datosPro(deporte, url.searchParams.get('fecha'))]); if (!todos) return Response.json({ error: 'No existe' }, { status: 404 });
  const web = url.searchParams.get('sinCuota') === '1'; const datos = web ? todos : conCuota(todos); const gratis = () => (web && datos.conteo ? sinAbrir(limitar(datos)) : limitar(datos));
  return Response.json(completo ? { ...datos, acceso: 'completo', bloqueados: [] } : gratis(), { headers: { 'Cache-Control': 'private, no-store' } });
}

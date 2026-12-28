import { accesoPro, limitar } from '../../../pro/_lib/acceso';
import { detalleFutbol, detalleNcaab, menosBaloncesto } from '../../../pro/_lib/datos';
import { porCambio } from '../../../pro/_lib/directo';

export const dynamic = 'force-dynamic';

// Lo que se pide al abrir un partido: en la NBA, sus U; en NCAAB, sus U y todos sus picks; en fútbol, todos sus picks. Sin plan las U solo se ven al terminar, y de los picks, los de la versión gratis.
const DETALLE = { ncaab: detalleNcaab, futbol: detalleFutbol };
export async function GET(request) {
  const url = new URL(request.url); const partido = url.searchParams.get('partido') ?? ''; const deporte = url.searchParams.get('deporte'); const detalle = Object.hasOwn(DETALLE, deporte ?? '') ? DETALLE[deporte] : null;
  if (!/^\d{1,10}$/.test(partido) || Number(partido) > 2147483647) return Response.json({ error: 'Partido no válido' }, { status: 400 });
  const id = Number(partido); const [{ completo }, r] = await Promise.all([accesoPro(), porCambio(detalle ? deporte : 'nba', id, 'detalle', 5000, () => (detalle ?? menosBaloncesto)(id))]);
  if (!r) return Response.json({ error: 'No existe' }, { status: 404 });
  const menos = completo || (detalle ? r.partidos[0] : r).estado === 'final' ? r.menos ?? [] : [];
  if (!detalle) return Response.json({ menos }, { headers: { 'Cache-Control': 'private, no-store' } });
  const { recomendaciones, recomendacionesJugador = [], encuentro = [], bloqueados } = completo ? { ...r, bloqueados: [] } : limitar(r);
  return Response.json({ menos, recomendaciones, recomendacionesJugador, encuentro, bloqueados }, { headers: { 'Cache-Control': 'private, no-store' } });
}

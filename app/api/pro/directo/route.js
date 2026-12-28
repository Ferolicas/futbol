import { DEPORTES } from '../../../pro/deportes';
import { cuantosOyen, oir } from '../../../pro/_lib/directo';

export const dynamic = 'force-dynamic';

// El directo de un deporte: una conexión abierta por la que llega el número de cada partido que cambia ('todo': hay que cargar el día). Lo que ha cambiado se pide aparte (api/pro/datos y api/pro/menos), con el acceso de cada uno.
const LATIDO = 20000; const MAXIMO = 3000; const ATASCO = 200; // MAXIMO: pantallas por proceso; ATASCO: avisos sin leer a partir de los que se corta
export function GET(request) {
  const deporte = new URL(request.url).searchParams.get('deporte'); if (!DEPORTES.some((x) => x.id === deporte)) return Response.json({ error: 'Deporte no válido' }, { status: 400 });
  if (cuantosOyen() >= MAXIMO) return Response.json({ error: 'Demasiadas conexiones' }, { status: 503 });
  const letras = new TextEncoder(); let soltar = () => {};
  const flujo = new ReadableStream({
    start(c) {
      let quitar = () => {}; let latido = null;
      soltar = () => { clearInterval(latido); quitar(); soltar = () => {}; try { c.close(); } catch { /* ya cerrado */ } };
      const manda = (t) => { if (c.desiredSize !== null && c.desiredSize < -ATASCO) { soltar(); return; } try { c.enqueue(letras.encode(t)); } catch { soltar(); } };
      manda('retry: 3000\n\n'); quitar = oir(deporte, (partido) => manda(`data: ${partido}\n\n`)); latido = setInterval(() => manda(': .\n\n'), LATIDO); request.signal.addEventListener('abort', () => soltar());
    },
    cancel() { soltar(); },
  });
  return new Response(flujo, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}

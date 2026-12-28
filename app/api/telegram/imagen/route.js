import { z } from 'zod';
import { isCronAuthorized } from '../../../../lib/internal-auth';
import { imagenPartido } from '../../../pro/_lib/imagen';
import { nombreDeporte, publicacion } from '../../../pro/_lib/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  if (!isCronAuthorized(request)) return Response.json({ error: 'No autorizado' }, { status: 401 });
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get('id')); const p = id.success ? await publicacion(id.data) : null; if (!p) return Response.json({ error: 'No encontrada' }, { status: 404 });
  const png = await imagenPartido({ titulo: 'PICKS PREMIUM', deporte: nombreDeporte(p.deporte), partido: p.partido, picks: p.picks });
  return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
}

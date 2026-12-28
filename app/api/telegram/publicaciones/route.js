import { z } from 'zod';
import { isCronAuthorized } from '../../../../lib/internal-auth';
import { marcarEnviada, preparar } from '../../../pro/_lib/telegram';

export const dynamic = 'force-dynamic';

const no = () => Response.json({ error: 'No autorizado' }, { status: 401 });
export async function GET(request) {
  if (!isCronAuthorized(request)) return no();
  const canal = z.enum(['premium']).safeParse(new URL(request.url).searchParams.get('canal')); if (!canal.success) return Response.json({ error: 'Canal no válido' }, { status: 400 });
  return Response.json({ publicaciones: await preparar(canal.data) });
}
export async function POST(request) {
  if (!isCronAuthorized(request)) return no();
  const r = z.object({ id: z.string().uuid(), mensaje_id: z.coerce.number().int().positive() }).safeParse(await request.json().catch(() => null)); if (!r.success) return Response.json({ error: 'Solicitud no válida' }, { status: 400 });
  return Response.json({ ok: await marcarEnviada(r.data.id, r.data.mensaje_id) });
}

import { isCronAuthorized } from '../../../../lib/internal-auth';
import { resumenDelDia } from '../../../pro/_lib/telegram';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  return isCronAuthorized(request) ? Response.json({ texto: await resumenDelDia() }) : Response.json({ error: 'No autorizado' }, { status: 401 });
}

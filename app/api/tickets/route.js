/**
 * /api/tickets — Support tickets via Supabase.
 */
import { INPUT_LIMITS } from '../../../lib/input-limits';
import { createSupabaseServerClient } from '../../../lib/supabase-auth';
import { supabaseAdmin } from '../../../lib/supabase';
import { sendTicketNotification } from '../../../lib/resend-email';
import { logAction } from '../../../lib/audit';
import { jsonError } from '../../../lib/api-error';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { redisRateLimit } from '../../../lib/ratelimit-redis';

export const dynamic = 'force-dynamic';

const ticketSchema = z.object({
  message: z.string().trim().min(1).max(INPUT_LIMITS.message).optional(),
  ticketId: z.string().trim().min(1).max(80).optional(),
  reply: z.string().trim().min(1).max(INPUT_LIMITS.reply).optional(),
}).strict();

// GET: List tickets
export async function GET() {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await supabaseAdmin.from('user_profiles').select('role, name, email').eq('id', user.id).single();
  const isAdmin = ['admin', 'owner'].includes(profile?.role);

  try {
    let query = supabaseAdmin.from('tickets').select('*').order('created_at', { ascending: false });
    if (!isAdmin) query = query.eq('user_id', user.id);

    const { data, error } = await query;
    if (error) {
      if (error.code === '42P01') return Response.json({ tickets: [] }); // table not yet created
      throw error;
    }
    return Response.json({ tickets: data || [] });
  } catch (error) {
    return jsonError(error);
  }
}

// POST: Create a ticket or reply to one
export async function POST(request) {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: profile } = await supabaseAdmin.from('user_profiles').select('role, name, email').eq('id', user.id).single();
  const isAdmin = ['admin', 'owner'].includes(profile?.role);
  const limit = await redisRateLimit(
    'tickets-write',
    user.id,
    isAdmin ? 30 : 3,
    isAdmin ? 60 : 60 * 60,
    { failClosed: true },
  );
  if (!limit.success) return Response.json({ error: 'Demasiadas solicitudes. Espera antes de continuar.' }, { status: 429 });
  const parsed = ticketSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid ticket payload' }, { status: 400 });
  const { message, ticketId: targetTicketId, reply } = parsed.data;

  try {
    if (isAdmin && targetTicketId && reply) {
      const { error } = await supabaseAdmin
        .from('tickets')
        .update({ reply, status: 'replied', replied_at: new Date().toISOString() })
        .eq('ticket_id', targetTicketId);
      if (error) throw error;
      logAction({
        userId: user.id,
        userEmail: profile?.email || user.email,
        action: 'reply-ticket',
        entity: 'ticket',
        entityId: targetTicketId,
        payload: { reply_length: reply.length },
        request,
      }).catch(() => {});
      return Response.json({ success: true });
    }

    if (!message?.trim()) {
      return Response.json({ error: 'Message required' }, { status: 400 });
    }

    // R26 FIX: antes el id era `CFA_${1000+count(*)}` → (a) full scan por ticket,
    // (b) race: dos creaciones simultáneas obtenían el mismo count → mismo id →
    // choque con el UNIQUE. Ahora un id único sin escaneo (timestamp base36 + sufijo).
    const ticketId = `CFA_${Date.now().toString(36).toUpperCase()}${randomBytes(4).toString('hex').toUpperCase()}`;

    const { error } = await supabaseAdmin.from('tickets').insert({
      ticket_id: ticketId,
      user_id: user.id,
      user_name: profile?.name || user.email,
      user_email: profile?.email || user.email,
      message: message.trim(),
      status: 'open',
      created_at: new Date().toISOString(),
    });
    if (error) {
      if (error.code === '42P01') return Response.json({ error: 'Servicio no disponible. Intenta mas tarde.' }, { status: 503 });
      throw error;
    }

    sendTicketNotification({
      ticketId,
      message: message.trim(),
      userEmail: profile?.email || user.email,
      userName: profile?.name || user.email,
    }).catch(() => {});

    return Response.json({ success: true, ticketId });
  } catch (error) {
    console.error('[tickets]', error.message);
    return jsonError(error);
  }
}

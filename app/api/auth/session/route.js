// Sesión actual — auth nativo PG VPS. Lee la cookie httpOnly (JWT), valida
// contra auth_sessions y devuelve user + perfil. Lo consume el AuthProvider
// del cliente (no puede leer la cookie httpOnly directamente).
import { getCurrentUser, renewSession } from '../../../../lib/auth-pg';
import { supabaseAdmin } from '../../../../lib/supabase';
import { currentLegalAcceptance, LEGAL_DOCUMENT_VERSION } from '../../../../lib/legal';

const PROFILE_COLUMNS = 'id, email, name, role, plan, subscription_status, timezone, custom_league_ids';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) return Response.json({ user: null });

    // Un fallo al renovar no debe dejar fuera a quien ya tiene sesión válida.
    await renewSession().catch(err => console.error('[auth/session] renew', err.message));

    const { data: profile } = await supabaseAdmin
      .from('user_profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', user.id)
      .single();

    const legalAcceptance = await currentLegalAcceptance(user.id);

    return Response.json({
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
        ...(profile || {}),
        legalAcceptanceRequired: !legalAcceptance,
        legalDocumentVersion: LEGAL_DOCUMENT_VERSION,
        legalAcceptedAt: legalAcceptance?.accepted_at || null,
      },
    });
  } catch (err) {
    console.error('[auth/session]', err.message);
    // 503 y no { user: null }: la app móvil borra su token guardado si el
    // servidor le dice que no hay usuario, y un fallo puntual no es eso.
    return Response.json({ error: 'Servicio temporalmente no disponible.' }, { status: 503 });
  }
}

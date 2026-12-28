// ──────────────────────────────────────────────────────────────────────────
// Gate de plan de pago.
//
// Recibe el usuario YA autenticado. El caller es responsable de resolver la
// sesión y devolver 401 ('Unauthorized') si el usuario es null ANTES de llamar
// aquí. Esta función solo decide el acceso de pago (no toca la sesión).
//
// Devuelve true si el usuario tiene acceso (admin/owner o plan active/trialing),
// false en caso contrario.
// ──────────────────────────────────────────────────────────────────────────
import { supabaseAdmin } from './supabase';
import { hasActiveEntitlement } from './entitlements';

export async function userHasActivePlan(user) {
  if (!user?.id) return false;
  const { data: profile } = await supabaseAdmin
    .from('user_profiles')
    .select('role, subscription_status, plan_expires_at, subscription_current_period_end, cancel_at_period_end')
    .eq('id', user.id)
    .single();
  return hasActiveEntitlement(profile);
}

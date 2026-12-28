// Sesión del usuario en el servidor. Todo sale de lib/auth-pg.js (PostgreSQL propio);
// la forma `cliente.auth.getUser()` se conserva porque la usan las rutas y los layouts.

async function _pgGetUser() {
  const { getCurrentUser } = await import('./auth-pg');
  const u = await getCurrentUser();
  if (!u) return { data: { user: null }, error: null };
  // Devolver shape compatible con Supabase user
  return {
    data: {
      user: {
        id: u.id,
        email: u.email,
        email_confirmed_at: u.emailVerified ? new Date().toISOString() : null,
        user_metadata: { display_name: u.displayName },
      },
    },
    error: null,
  };
}

export function createSupabaseServerClient() {
  return {
    auth: {
      async getUser()    { return await _pgGetUser(); },
      async getSession() {
        const r = await _pgGetUser();
        if (!r.data?.user) return { data: { session: null }, error: null };
        return { data: { session: { user: r.data.user } }, error: null };
      },
      // signOut → delegamos a logoutUser
      async signOut() {
        const { logoutUser } = await import('./auth-pg');
        await logoutUser();
        return { error: null };
      },
    },
  };
}

export async function getSession() {
  const client = createSupabaseServerClient();
  const { data: { session }, error } = await client.auth.getSession();
  if (error) console.error('[auth:getSession]', error.message);
  return session;
}

export async function getUser() {
  const client = createSupabaseServerClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (error) return null;
  return user;
}

export async function getUserProfile() {
  const user = await getUser();
  if (!user) return null;

  const { supabaseAdmin } = await import('./supabase');
  const { data, error } = await supabaseAdmin
    .from('user_profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error) {
    console.error('[auth:getUserProfile]', error.message);
    return null;
  }
  return { ...user, ...data };
}

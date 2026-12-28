import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra || {}) as Record<string, string | undefined>;

function trimSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function trustedEndpoint(value: string) {
  const normalized = trimSlash(value);
  if (normalized === 'https://cfanalisis.com') return normalized;
  if (__DEV__ && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(normalized)) return normalized;
  throw new Error('Configuración API no permitida');
}

/** URL base de la API (la misma web Next.js que sirve cfanalisis.com). */
export const API_URL = trustedEndpoint(process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || 'https://cfanalisis.com');

export const STRIPE_PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';

/** Convierte una ruta relativa de la web (/Bet365-Logo.png) en URL absoluta. */
export function assetUrl(path: string | null | undefined) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

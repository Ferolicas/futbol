# CF Análisis — app móvil nativa (React Native + Expo)

App nativa iOS/Android **separada** de la web. No modifica el Next.js de la raíz:
consume la misma API (`https://cfanalisis.com/api/*`). Sin WebView.

## Cómo se conecta al backend existente

| Web | Móvil |
|---|---|
| Cookie httpOnly `cf_session` (JWT) | El mismo JWT se captura del `Set-Cookie` de `/api/auth/login` o `/api/register`, se guarda en SecureStore y viaja como cabecera `Cookie` en cada petición (`src/lib/api.ts`). |
| `/api/auth/session`, `/api/auth/logout` | Idénticos (`src/lib/auth-context.tsx`). |
| Free vs Pro decidido en servidor | `POST /api/free/visit` devuelve `paid`/`showPlans`; la app nunca decide el acceso (`src/lib/access-context.tsx`). |
| Stripe PaymentElement | `POST /api/checkout` → `clientSecret` → PaymentSheet nativo de Stripe. |
| Mercado Pago (Colombia) | El Brick es web: se abre `cfanalisis.com/planes` en el navegador del sistema. |

Los textos y mercados de PRO se copian de la web en `src/shared/` con
`npm run sync:pro`. La prueba `tests/movil-pro.test.js` avisa si se quedan atrás.

## Pantallas

- Login, registro, verificación en dos pasos y recuperación de contraseña.
- Inicio (`src/app/(app)/index.tsx`, piezas en `src/pro/`): deportes, días,
  partidos con sus picks y estadísticas, rendimiento, favoritos
  con avisos, combinadas, buscador, chat y soporte.
- Planes y estado del pago, privacidad y legal.

## Puesta en marcha

```bash
cd apps/cfanalisis-mobile
cp .env.example .env            # rellena EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY
npm install
npm run typecheck
npx expo run:android            # o npx expo run:ios (requiere Xcode)
```

La app usa módulos nativos (Stripe, SecureStore, SVG), así que necesita un
**development build** (`expo run:*` o EAS Build); no funciona en Expo Go.

Producción: `eas build --platform all` con `EXPO_PUBLIC_*` definidas en el
perfil de EAS. Nunca pongas secretos de servidor (`AUTH_JWT_SECRET`, claves privadas) en la app.

## Pendiente de backend (no incluido para no tocar la web)

- Notificaciones push nativas: la web usa Web Push (VAPID). Un endpoint que
  acepte tokens de Expo/APNs/FCM permitiría avisos en el móvil.
- Restablecer contraseña abre el enlace del email en la web; el nuevo password
  vale igual para la app.

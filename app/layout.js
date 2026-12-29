import './globals.css';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import Providers from '../components/providers';

// FE-2: fuentes auto-hospedadas via next/font (reemplaza el @import render-blocking
// de Google Fonts). Mismos pesos que el @import previo. Expuestas como CSS vars
// para que globals.css las use con var(--font-*).
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-jakarta',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-mono',
});

export const metadata = {
  title: 'CF Análisis',
  description: 'Picks de NBA, NCAAB, fútbol, NFL, NCAAF, NHL y MLB calculados con las estadísticas de la temporada, combinadas y marcadores en vivo.',
  keywords: 'nba, fútbol, nfl, nhl, mlb, apuestas, picks, estadísticas, combinadas, probabilidades',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'CFanalisis',
  },
  // Equivalente estándar (Chrome/Android) del apple-mobile-web-app-capable.
  // Chrome avisa que el meta apple-* está deprecado y pide este también.
  other: { 'mobile-web-app-capable': 'yes' },
  icons: {
    icon: [
      { url: '/cf-favicon.ico', sizes: 'any' },
      { url: '/cf-icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/cf-icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/cf-favicon.ico',
    apple: [
      { url: '/cf-apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#05070d',
};

export default async function RootLayout({ children }) {
  // La CSP usa un nonce nuevo por respuesta. Leer los headers del proxy hace
  // que Next renderice el HTML por request y aplique ese nonce a sus scripts;
  // un HTML estático no podría cumplir una CSP estricta sin unsafe-inline.
  await headers();
  return (
    <html lang="es" className={`${jakarta.variable} ${jetbrainsMono.variable}`}>
      <body>
        <div className="sin-conexion" role="status">Sin conexión</div>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}

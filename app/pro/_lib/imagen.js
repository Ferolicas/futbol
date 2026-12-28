// Imagen de un partido con sus picks para Telegram.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';
import { hora, pct } from '../textos.js';

const ORIGENES = new Set(['a.espncdn.com', 'media.api-sports.io', 'secure.espncdn.com']);
const C = { fondo: '#05070d', caja: '#101725', linea: '#222b3b', t1: '#f4f7fb', t2: '#9aa7bd', oro: '#f7b500' };
const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter((x) => x !== null && x !== undefined) } });
const t = (texto, style) => h('div', style, String(texto));
let fuentes; const leerFuentes = () => (fuentes ??= [['Inter-Regular.ttf', 400], ['Inter-SemiBold.ttf', 600], ['Inter-Bold.ttf', 700]].map(([f, weight]) => ({ name: 'Inter', weight, style: 'normal', data: readFileSync(join(process.cwd(), 'public/fonts', f)) })));

async function escudo(url) {
  try {
    const u = new URL(url); if (u.protocol !== 'https:' || !ORIGENES.has(u.hostname)) return null;
    const r = await fetch(u, { signal: AbortSignal.timeout(6000), redirect: 'error' }); if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer()); if (b.length > 2e6) return null;
    return `data:image/png;base64,${(await sharp(b).resize(240, 240, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()).toString('base64')}`;
  } catch { return null; }
}
const equipo = (nombre, logo) => h('div', { flexDirection: 'column', alignItems: 'center', width: 320, gap: 12 },
  logo ? { type: 'img', props: { src: logo, width: 120, height: 120 } } : t(nombre.slice(0, 3).toUpperCase(), { width: 120, height: 120, borderRadius: 60, background: C.linea, alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 700 }),
  t(nombre, { fontSize: 28, fontWeight: 700, textAlign: 'center', justifyContent: 'center' }));
const dato = (texto, color, fondo) => t(texto, { padding: '7px 14px', borderRadius: 10, background: fondo, color, fontSize: 20, fontWeight: 600 });

export async function imagenPartido({ titulo, deporte, partido, picks }) {
  const [local, visitante, logo] = await Promise.all([escudo(partido.local_logo), escudo(partido.visitante_logo), sharp(join(process.cwd(), 'public/logo-cf.png')).resize({ height: 110 }).png().toBuffer({ resolveWithObject: true })]);
  const fecha = new Date(partido.inicio).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', timeZone: 'Europe/Madrid' });
  const grupos = new Map(); for (const p of picks) { const k = p.jugador ?? ''; (grupos.get(k) || grupos.set(k, []).get(k)).push(p); }
  // Con muchos picks, dos columnas equilibradas: la imagen se sigue leyendo en el móvil.
  const dos = picks.length > 8; const ancho = dos ? 1700 : 900; const alto = (l) => (l[0].jugador ? 60 : 0) + 60 + l.length * 105;
  const columnas = dos ? [[], []] : [[]]; const altos = columnas.map(() => 0);
  for (const g of [...grupos].sort(([, a], [, b]) => alto(b) - alto(a))) { const i = altos.indexOf(Math.min(...altos)); columnas[i].push(g); altos[i] += alto(g[1]); }
  const raiz = h('div', { width: ancho, flexDirection: 'column', background: C.fondo, color: C.t1, fontFamily: 'Inter', padding: 40, gap: 22 },
    h('div', { justifyContent: 'space-between', alignItems: 'center' }, { type: 'img', props: { src: `data:image/png;base64,${logo.data.toString('base64')}`, height: 55, width: Math.round(logo.info.width / 2) } }, t(titulo, { fontSize: 26, fontWeight: 700, color: C.oro })),
    h('div', { flexDirection: 'column', alignItems: 'center', background: C.caja, border: `1px solid ${C.linea}`, borderRadius: 24, padding: 28, gap: 18 },
      t(`${deporte}${partido.competicion ? ` · ${partido.competicion}` : ''}`, { fontSize: 20, color: C.t2 }),
      h('div', { alignItems: 'center', justifyContent: 'space-between', width: '100%' }, equipo(partido.local, local), t('VS', { fontSize: 44, fontWeight: 700, color: C.oro }), equipo(partido.visitante, visitante)),
      t(`${fecha} · ${hora(partido.inicio)} (España)`, { fontSize: 20, color: C.t2 })),
    h('div', { gap: 22, alignItems: 'flex-start' }, columnas.map((col) => h('div', { flexDirection: 'column', gap: 22, flexGrow: 1, width: 0 }, col.map(([jugador, l]) => h('div', { flexDirection: 'column', background: C.caja, border: `1px solid ${C.linea}`, borderRadius: 20, padding: '20px 24px', gap: 18 },
      jugador ? t(jugador, { fontSize: 26, fontWeight: 700, color: C.oro }) : null,
      l.map((p) => h('div', { flexDirection: 'column', gap: 10 },
        h('div', { alignItems: 'baseline', flexWrap: 'wrap', gap: 12 }, t(p.titulo, { fontSize: 26, fontWeight: 600 }), p.titulo.includes(p.mercado) ? null : t(p.mercado, { fontSize: 19, color: C.t2 })),
        h('div', { gap: 10 }, p.porcentaje == null ? null : dato(p.cuenta ? `${p.cuenta.cumplidos}/${p.cuenta.de} · ${pct(p.cuenta.cumplidos / p.cuenta.de)}` : pct(p.porcentaje), C.t1, C.linea), dato(`Cuota ${Number(p.cuota).toFixed(2)}`, C.oro, '#33290c'))))))))),
    t('cfanalisis.com', { justifyContent: 'center', fontSize: 20, color: C.t2 }));
  const svg = await satori(raiz, { width: ancho, fonts: leerFuentes() });
  return sharp(Buffer.from(svg)).png().toBuffer();
}

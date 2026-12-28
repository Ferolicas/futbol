import { DEPORTES_ESPN } from '../shared/espn-deportes';
import { hora, pestanaDe, signo } from '../shared/textos';
import type { Datos, Fila, Partido } from './contexto';

export interface Juego { p: Partido; recs: Fila[]; enc: Fila[]; recsJ: Fila[]; cerrados: Fila[]; jugadores: Fila[]; cuartos: Fila[]; estadisticas: Fila[]; total: number }
export interface Vista { vista: string; sub: string }
type Nombre = (n: number) => string;
const cuarto: Nombre = (n) => (n <= 4 ? `C${n}` : `P${n - 4}`);
// Periodos de cada deporte: cuántos tiene un partido normal y cómo se llama cada uno, también los añadidos.
export const PERIODOS: Record<string, { base: number; nombre: Nombre }> = {
  nba: { base: 4, nombre: cuarto }, ncaab: { base: 2, nombre: (n) => (n <= 2 ? `M${n}` : `P${n - 2}`) }, nfl: { base: 4, nombre: cuarto }, ncaaf: { base: 4, nombre: cuarto },
  nhl: { base: 3, nombre: (n) => (n <= 3 ? `P${n}` : n === 4 ? 'PR' : 'PEN') }, ncaah: { base: 3, nombre: (n) => (n <= 3 ? `P${n}` : n === 4 ? 'PR' : 'PEN') }, mlb: { base: 9, nombre: (n) => `${n}` }, ncaabe: { base: 9, nombre: (n) => `${n}` },
};
const BEISBOL = new Set(['mlb', 'ncaabe']);
export const esEspn = (deporte: string) => !!(DEPORTES_ESPN as any)[deporte];

/** Reparte las listas de datosPro() por partido una sola vez. */
export function porPartido(d: Datos): Juego[] {
  const grupo = (l?: Fila[]) => { const m = new Map<number, Fila[]>(); for (const x of l ?? []) { const g = m.get(x.partido_id); if (g) g.push(x); else m.set(x.partido_id, [x]); } return m; };
  const r = grupo(d.recomendaciones); const en = grupo(d.encuentro); const j = grupo(d.recomendacionesJugador); const b = grupo(d.bloqueados); const ca = grupo(d.jugadores); const cu = grupo(d.cuartos); const es = grupo(d.estadisticas);
  return d.partidos.map((p) => { const x = { p, recs: r.get(p.id) ?? [], enc: en.get(p.id) ?? [], recsJ: j.get(p.id) ?? [], cerrados: b.get(p.id) ?? [], jugadores: ca.get(p.id) ?? [], cuartos: cu.get(p.id) ?? [], estadisticas: es.get(p.id) ?? [] }; return { ...x, total: x.recs.length + x.enc.length + x.recsJ.length + x.cerrados.length }; });
}

/** Pestañas de la tarjeta, cuál está a la vista y qué picks cerrados tiene. Las mismas reglas que la web. */
export function pestanas(deporte: string, g: Juego, { vista, sub }: Vista) {
  const futbol = deporte === 'futbol'; const mitades = deporte === 'ncaab'; const espn = esEspn(deporte); const cerrado = (v: string, s: string) => g.cerrados.some((b) => b.vista === v && b.sub === s);
  const hayJ = (futbol ? g.recsJ : g.recs).length > 0 || g.cerrados.some((b) => b.sub === 'jugadores');
  const hayE = (futbol ? g.recs.some((r) => r.ambito === 'total') : g.enc.some((r) => r.ambito === 'FG')) || cerrado('picks', 'encuentro'); const ambas = hayJ && hayE;
  const conSub = espn ? false : futbol || mitades ? vista === 'picks' && ambas : vista === 'picks' || vista === 'q1';
  const elegido = espn ? 'jugadores' : futbol || mitades ? (ambas ? sub : hayJ ? 'jugadores' : 'encuentro') : sub;
  const actual = futbol ? (vista === 'picks' ? elegido : 'encuentro') : vista !== 'h1' && elegido === 'jugadores' ? 'jugadores' : 'encuentro';
  const tabs: [string, string][] = futbol ? [['picks', 'Total'], ['h1', '1ª parte'], ['h2', '2ª parte'], ['caja', 'Stats']] : espn ? [['picks', 'Total'], ['caja', 'Stats']] : mitades ? [['picks', 'Total'], ['h1', '1ª mitad'], ['caja', 'Stats']] : [['picks', 'Total'], ['q1', '1º cuarto'], ['h1', '1ª mitad'], ['caja', 'Stats']];
  // Orden al deslizar: con subpestañas, primero jugadores y luego encuentro.
  const orden: Vista[] = tabs.flatMap(([v]) => ((futbol || mitades ? v === 'picks' && ambas : !espn && (v === 'picks' || v === 'q1')) ? [{ vista: v, sub: 'jugadores' }, { vista: v, sub: 'encuentro' }] : [{ vista: v, sub }]));
  const aqui = ([v, s]: string[]) => v === vista && s === actual; const cerrados = g.cerrados.filter((b) => aqui([b.vista, b.sub]));
  const abiertos = g.recs.some((r) => aqui(pestanaDe(deporte, 'recomendaciones', r))) || g.enc.some((r) => aqui(pestanaDe(deporte, 'encuentro', r))) || g.recsJ.some((r) => aqui(pestanaDe(deporte, 'recomendacionesJugador', r)));
  const indice = orden.findIndex((o) => o.vista === vista && (o.sub === actual || !orden.some((x) => x.vista === vista && x.sub !== o.sub)));
  return { tabs, conSub, actual, orden, indice, cerrados, abiertos };
}

const ESTADO_FUT: Record<string, string> = { HT: 'Descanso', ET: 'Prórroga', BT: 'Descanso prórroga', P: 'Penaltis', INT: 'Interrumpido', SUSP: 'Suspendido', PST: 'Aplazado', CANC: 'Cancelado', ABD: 'Abandonado', AWD: 'Adjudicado', WO: 'Walkover' };
export function etiquetaPartido(deporte: string, g: Juego) {
  const { p } = g; const vivo = p.estado === 'en_juego'; const fin = p.estado === 'final'; const inicio = `${hora(p.inicio)} · España`;
  if (deporte === 'futbol') return vivo ? ESTADO_FUT[p.estado_api] ?? `${p.minuto ?? ''}'` : fin ? (p.estado_api === 'AET' ? 'Final / prórroga' : p.estado_api === 'PEN' ? 'Final / penaltis' : 'Final') : p.estado === 'aplazado' ? ESTADO_FUT[p.estado_api] ?? 'Aplazado' : inicio;
  const { base, nombre } = PERIODOS[deporte]; const n = new Set(g.cuartos.map((c) => c.periodo)).size;
  return vivo ? (BEISBOL.has(deporte) ? `${p.periodo ?? 1}ª entrada` : `${p.periodo ? nombre(p.periodo) : '·'} · ${p.reloj ?? ''}`) : fin ? (n > base ? (BEISBOL.has(deporte) ? `Final / ${n}` : 'Final / prórroga') : 'Final') : p.estado === 'aplazado' ? 'Aplazado' : inicio;
}

// Valor real de un mercado de jugador en NBA y NCAAB.
export function estadistica(m: string, j: Fila): number | null {
  if (j.pts === null || j.pts === undefined) return null; const dobles = [j.pts, j.reb, j.ast, j.stl, j.blk].filter((x) => x >= 10).length;
  const f: Record<string, number> = { pts: j.pts, reb: j.reb, ast: j.ast, tpm: j.tpm, pra: j.pts + j.reb + j.ast, pr: j.pts + j.reb, pa: j.pts + j.ast, ar: j.ast + j.reb, stl: j.stl, blk: j.blk, sb: j.stl + j.blk, q1pts: j.q1_pts, q1reb: j.q1_reb, q1ast: j.q1_ast, dd: dobles, td: dobles };
  return f[m] ?? null;
}

// Puntos reales de un equipo en el ámbito del pick (FG todo el partido, H1 primera mitad, Q1 primer cuarto).
function puntos(cuartos: Fila[], equipo: number, ambito: string, mitades: boolean) {
  const l = cuartos.filter((c) => c.equipo_id === equipo); if (!l.length) return null;
  return l.filter((c) => (ambito === 'FG' ? true : ambito === 'H1' ? c.periodo <= (mitades ? 1 : 2) : c.periodo === 1)).reduce((s, c) => s + c.puntos, 0);
}
export function avanceEncuentro(r: Fila, g: Juego, mitades: boolean): { real: string; meta: string; ok: boolean } | null {
  const { p } = g; const equipo = r.equipo_id ?? p.local_id; const rival = equipo === p.local_id ? p.visitante_id : p.local_id; const fin = p.estado === 'final'; const linea = Number(r.linea);
  const a = puntos(g.cuartos, equipo, r.ambito, mitades); const b = puntos(g.cuartos, rival, r.ambito, mitades); if (a === null) return null;
  if (r.mercado === 'total_equipo') return { real: `${fin ? 'Hizo' : 'Lleva'} ${a}`, meta: `Línea ${linea}`, ok: a < linea };
  if (b === null) return null;
  if (r.mercado === 'ganador') return { real: `Margen ${signo(a - b)}`, meta: 'Necesita ganar', ok: a > b };
  if (r.mercado === 'total_partido') return { real: `${fin ? 'Hubo' : 'Lleva'} ${a + b}`, meta: `Línea ${linea}`, ok: a + b < linea };
  return { real: `Margen ${signo(a - b)}`, meta: `Cubre con ${signo(a - b + linea)}`, ok: a - b + linea > 0 };
}

export const sumaDia = (fecha: string, d: number) => { const f = new Date(`${fecha}T12:00:00Z`); f.setUTCDate(f.getUTCDate() + d); return f.toISOString().slice(0, 10); };
const luz = (hex?: string | null) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const conAlmohadilla = (c: string) => (c.startsWith('#') ? c : `#${c}`);
export const colorEquipo = (c?: string | null, alt?: string | null) => (c && luz(c) > 0.07 ? conAlmohadilla(c) : alt && luz(alt) > 0.07 ? conAlmohadilla(alt) : '#2b4a8f');

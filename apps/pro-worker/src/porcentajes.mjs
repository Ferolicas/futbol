// Los porcentajes de los mercados de sí o no: que lo que se dice sea lo que pasa. Lógica pura.
import { resolver } from './indicadores-baloncesto.mjs';

const suma = (v) => v.reduce((a, b) => a + b, 0);
export const aplica = ({ pesos, fijo }, x) => { let s = fijo; for (let k = 0; k < x.length; k++) s += pesos[k] * x[k]; return s; };
export const logit = (p) => { const q = Math.min(0.999, Math.max(0.001, p)); return Math.log(q / (1 - q)); };
export const curva = (z) => 1 / (1 + Math.exp(-z));
// La probabilidad de 1 según x: cada columna en la misma escala y frenada. base: lo que ya decía otra medida (en logit), si esta solo la corrige. Devuelve { pesos, fijo } para aplica().
export function logistica(X, y, castigo = 30, base = null) {
  const n = X.length; const P = X[0].length; const mu = new Float64Array(P); const sd = new Float64Array(P); for (const x of X) for (let k = 0; k < P; k++) mu[k] += x[k] / n; for (const x of X) for (let k = 0; k < P; k++) sd[k] += (x[k] - mu[k]) ** 2 / n; for (let k = 0; k < P; k++) sd[k] = Math.sqrt(sd[k]) || 1;
  const m = suma(y) / n; let fijo = base ? 0 : logit(Math.min(0.999, Math.max(0.001, m))); let w = new Float64Array(P); const t = new Float64Array(P + 1); t[P] = 1;
  for (let v = 0; v < 8; v++) {
    const A = Array.from({ length: P + 1 }, () => new Float64Array(P + 1)); const z = new Float64Array(P + 1);
    X.forEach((x, i) => { const b = base ? base[i] : 0; let s = fijo + b; for (let k = 0; k < P; k++) { t[k] = (x[k] - mu[k]) / sd[k]; s += w[k] * t[k]; } const p = curva(s); const f = Math.max(p * (1 - p), 1e-6); const r = y[i] - p + f * (s - b); for (let k = 0; k <= P; k++) { z[k] += t[k] * r; const a = f * t[k]; const fila = A[k]; for (let j = 0; j <= k; j++) fila[j] += a * t[j]; } });
    for (let k = 0; k < P; k++) A[k][k] += castigo; const s = resolver(A, z, 1e-6); const cambio = Math.max(Math.abs(s[P] - fijo), ...w.map((q, k) => Math.abs(s[k] - q))); w = Float64Array.from(s.slice(0, P)); fijo = s[P]; if (cambio < 1e-4) break;
  }
  const pesos = [...w].map((q, k) => q / sd[k]); return { pesos, fijo: fijo - suma(pesos.map((q, k) => q * mu[k])) };
}

// Lo que se dice contra lo que pasó. p: lo que se decía de cada caso antes de que pasara; y: 1 si pasó. Con pocos casos se queda casi en lo que se decía; con muchos, en lo que pasó de verdad.
// La mitad de arriba se corrige aparte, que es donde se promete de más, y nunca se dice más de lo que se ha cumplido en los SEGUROS casos más altos (o en más), quitando el margen de error: por mucho que suba el cálculo, ahí la realidad deja de subir.
// Devuelve lo que necesita corregido(), para guardarlo, o null si no hay casos.
const FRENO = 10; const NECESARIOS = 100; const SEGUROS = 100; const BASTA = 0.98; const dicho = (p) => logit(Math.min(BASTA, p)); const lados = (p) => { const z = dicho(p); return [z, Math.max(0, z)]; };
// Lo máximo que se puede decir: lo que se ha cumplido en los SEGUROS casos más altos (o en más), quitando el margen de error.
export function topeDe(p, y) { const orden = p.map((_, i) => i).sort((i, j) => p[j] - p[i]); let si = 0; let tope = 0; orden.forEach((i, k) => { si += y[i]; const n = k + 1; if (n >= SEGUROS) tope = Math.max(tope, si / n - Math.sqrt((si / n) * (1 - si / n) / n)); }); return tope; }
export function corrector(p, y) {
  if (p.length < NECESARIOS) return null; const { pesos, fijo } = logistica(p.map(lados), y, FRENO, p.map(dicho)); const a = Math.max(-1, pesos[0]); return { pesos: [a, Math.max(-1 - a, pesos[1])], fijo, tope: topeDe(p, y) }; // nunca baja al subir lo que se decía
}
export const corregido = (m, p) => (m ? Math.min(m.tope, curva(dicho(p) + aplica(m, lados(p)))) : p);

import test from 'node:test';
import assert from 'node:assert/strict';
import { corrector, corregido, topeDe } from '../src/porcentajes.mjs';

let semilla = 7; const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
const casos = (n, real) => { const p = Array.from({ length: n }, () => 0.05 + 0.94 * azar()); return [p, p.map((x) => +(azar() < real(x)))]; };
test('porcentajes: lo que se decía de más se corrige con lo que pasó, y lo que ya cuadraba se queda igual', () => {
  const inflado = (x) => (x < 0.5 ? x : 0.5 + (x - 0.5) * 0.5); const m = corrector(...casos(20000, inflado)); for (const x of [0.2, 0.4, 0.7, 0.9]) assert.ok(Math.abs(corregido(m, x) - inflado(x)) < 0.04, `${x}: ${corregido(m, x)}`);
  const bien = corrector(...casos(20000, (x) => x)); for (const x of [0.2, 0.5, 0.8, 0.9]) assert.ok(Math.abs(corregido(bien, x) - x) < 0.03, `${x}: ${corregido(bien, x)}`);
});
test('porcentajes: nunca se dice más de lo que se ha cumplido en los casos más altos, ni baja al subir el cálculo', () => {
  const plano = (x) => Math.min(x, 0.6); const m = corrector(...casos(20000, plano)); assert.ok(corregido(m, 0.99) < 0.65); let antes = 0; for (let x = 0.01; x < 1; x += 0.01) { const y = corregido(m, x); assert.ok(y >= antes - 1e-9 && y <= m.tope); antes = y; }
  assert.equal(topeDe(new Array(50).fill(0.9), new Array(50).fill(1)), 0); // con pocos casos no se puede asegurar nada
});
test('porcentajes: sin casos para medirlo se deja lo que decía el cálculo', () => { assert.equal(corrector([0.5], [1]), null); assert.equal(corregido(null, 0.8), 0.8); });

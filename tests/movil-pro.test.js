const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

test('la app móvil usa los mismos textos y mercados que la web', async () => {
  const { COPIAS, copia, destino } = await import('../apps/cfanalisis-mobile/scripts/sincronizar-pro.mjs');
  for (const [origen, nombre] of COPIAS) assert.equal(readFileSync(destino(nombre), 'utf8'), copia(origen), `${nombre} no está al día: node apps/cfanalisis-mobile/scripts/sincronizar-pro.mjs copiar`);
});

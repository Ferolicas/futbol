// Copia a src/shared los textos y mercados de PRO que usa la web, para que la app diga siempre lo mismo. La prueba tests/movil-pro.test.js avisa si se quedan atrás.
import { readFileSync, writeFileSync } from 'node:fs';

const raiz = new URL('../../../', import.meta.url);
export const COPIAS = [
  ['app/pro/textos.js', 'textos.js'], ['app/pro/deportes.js', 'deportes.js'], ['apps/pro-worker/src/futbol-mercados.mjs', 'futbol-mercados.js'],
  ['apps/pro-worker/src/espn-deportes.mjs', 'espn-deportes.js'], ['apps/pro-worker/src/avisos-opciones.mjs', 'avisos-opciones.js'], ['apps/pro-worker/src/lineas-fijas.mjs', 'lineas-fijas.js'],
];
export const copia = (origen) => readFileSync(new URL(origen, raiz), 'utf8').replace(/from '[^']*\/([\w-]+)\.mjs'/g, "from './$1.js'");
export const destino = (nombre) => new URL(`../src/shared/${nombre}`, import.meta.url);

if (process.argv[2] === 'copiar') for (const [origen, nombre] of COPIAS) writeFileSync(destino(nombre), copia(origen));

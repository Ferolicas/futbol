// Las mediciones van en un proceso aparte, para no parar los partidos en vivo, y de una en una: cada una ocupa cerca de 1 GB y varias a la vez no caben en el servidor.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

let cola = Promise.resolve();
export const enFila = (f) => { const r = cola.then(f); cola = r.catch(() => {}); return r; };
// Ejecuta un archivo y devuelve lo que escribe en su última línea. limite: lo que puede tardar, sin contar la espera.
export const medirAparte = (archivo, args, limite) => enFila(async () => { const { stdout } = await promisify(execFile)(process.execPath, ['--max-old-space-size=900', archivo, ...args], { env: process.env, timeout: limite, maxBuffer: 1 << 24 }); return JSON.parse(stdout.trim().split('\n').at(-1)); });

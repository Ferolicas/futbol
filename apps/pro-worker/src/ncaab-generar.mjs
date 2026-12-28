// Líneas de los jugadores de NCAAB de unos partidos: node src/ncaab-generar.mjs <id> <id>…
import { pool } from './db.mjs';
import { generarRecomendaciones } from './picks.mjs';

const ids = process.argv.slice(2);
generarRecomendaciones(ids.map(Number), null, { deporte: 'ncaab' }).then((creadas) => { console.log(JSON.stringify({ creadas })); return pool.end(); }).catch((e) => { console.error(e.message); process.exit(1); });

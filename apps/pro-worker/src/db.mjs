import pg from 'pg';
import { requerida } from './config.mjs';

pg.types.setTypeParser(pg.types.builtins.INT8, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => (v === null ? null : Number(v)));

export const pool = new pg.Pool({ connectionString: requerida('PRO_DATABASE_URL'), max: 10 });
export const q = (texto, params) => pool.query(texto, params);

// En cancha neutral la fuente puede cambiar quién es el local, y en las finales de un torneo los equipos salen después: se guarda lo último que diga. Con el partido terminado ya no cambia.
export const LADOS = (tabla) => ['local_id', 'visitante_id'].map((c) => `${c} = CASE WHEN ${tabla}.estado = 'final' THEN ${tabla}.${c} ELSE EXCLUDED.${c} END`).join(', ');
// Al guardar el marcador, los lados son los de ese marcador (n: número del primer parámetro).
export const LADOS_CAJA = (equipos, n, suyo = '') => ['local_id', 'visitante_id'].map((c, i) => `${c} = COALESCE((SELECT id FROM ${equipos} WHERE ${suyo}id = $${n + i}), ${c})`).join(', ');

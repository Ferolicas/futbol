import pg from 'pg';

// Conexión propia de PRO: base de datos picks_pro, rol picks_pro.
const globalForPro = globalThis;

export function proPool() {
  if (!globalForPro.__proPool) {
    const url = process.env.PRO_DATABASE_URL;
    if (!url) throw new Error('Falta PRO_DATABASE_URL');
    globalForPro.__proPool = new pg.Pool({ connectionString: url, max: 5 });
    pg.types.setTypeParser(pg.types.builtins.INT8, (v) => (v === null ? null : Number(v)));
    pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => (v === null ? null : Number(v)));
  }
  return globalForPro.__proPool;
}

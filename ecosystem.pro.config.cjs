// PRO — proceso propio, independiente de los workers de CF Análisis.
// Lee su configuración de apps/pro-worker/.env (base de datos picks_pro y clave de API-Sports).
module.exports = {
  apps: [
    {
      name: 'pro-worker',
      cwd: '/apps/futbol/apps/pro-worker',
      script: 'src/index.mjs',
      interpreter: 'node',
      uid: 'cfanalisis',
      gid: 'cfanalisis',
      out_file: '/var/log/cfanalisis/pro-worker-out.log',
      error_file: '/var/log/cfanalisis/pro-worker-error.log',
      merge_logs: true,
      autorestart: true,
      max_memory_restart: '600M',
    },
  ],
};

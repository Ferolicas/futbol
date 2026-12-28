// Panel /ferney: memoria, procesador, disco y procesos del servidor.
import { readdir, readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import { getUserProfile } from '../../../../lib/supabase-auth';
import { jsonError } from '../../../../lib/api-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const tiempos = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y, 0); return { total: a.total + t, libre: a.libre + c.times.idle }; }, { total: 0, libre: 0 });

export async function GET() {
  const p = await getUserProfile(); if (!p || !['admin', 'owner'].includes(p.role)) return Response.json({ error: 'No autorizado' }, { status: 401 });
  try {
    const a = tiempos(); await new Promise((r) => setTimeout(r, 300)); const b = tiempos();
    const [mem, disco, proc] = await Promise.all([readFile('/proc/meminfo', 'utf8'), statfs('/'), readdir('/proc')]);
    const kb = (k) => Number(mem.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] ?? 0) * 1024; const total = kb('MemTotal'); const libre = kb('MemAvailable');
    const dTotal = disco.blocks * disco.bsize; const dLibre = disco.bavail * disco.bsize; const dUsado = (disco.blocks - disco.bfree) * disco.bsize; const [l1, l5, l15] = os.loadavg().map((x) => Number(x.toFixed(2)));
    return Response.json({
      ram: { total, free: libre, used: total - libre, percent: Math.round(((total - libre) / total) * 100) },
      cpu: { cores: os.cpus().length, percent: Math.round((1 - (b.libre - a.libre) / Math.max(1, b.total - a.total)) * 100), loadAvg1: l1, loadAvg5: l5, loadAvg15: l15 },
      disk: { total: dTotal, free: dLibre, used: dUsado, percent: Math.round((dUsado / (dUsado + dLibre)) * 100) },
      processes: proc.filter((x) => /^\d+$/.test(x)).length, uptimeSec: Math.round(os.uptime()),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return jsonError(e); }
}

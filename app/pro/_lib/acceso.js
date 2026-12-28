import { getCurrentUser } from '../../../lib/auth-pg';
import { userHasActivePlan } from '../../../lib/require-active-plan';
import { normalizarPick, pestanaDe } from '../textos';

// completo: plan activo, pagado o asignado a mano. El resto ve la versión gratis.
export async function accesoPro() {
  const user = await getCurrentUser();
  return { user, completo: user ? await userHasActivePlan(user) : false };
}

// Versión gratis: de cada partido sin terminar se ve un pick, el de menor porcentaje de la primera pestaña que tenga (Jugadores, Encuentro y después las partes); de los demás solo sale su porcentaje (nunca el mercado, el jugador, la línea ni
// la cuota). Al terminar el partido se ven todos con su resultado. Función pura.
const LISTAS = ['recomendaciones', 'encuentro', 'recomendacionesJugador'];
export function limitar(datos) {
  const abiertos = new Set(datos.partidos.filter((p) => p.estado !== 'final').map((p) => p.id));
  const por = new Map();
  for (const lista of LISTAS) for (const r of datos[lista] ?? []) {
    if (!abiertos.has(r.partido_id)) continue;
    const { porcentaje } = normalizarPick(datos.deporte, lista, r); const [vista, sub] = pestanaDe(datos.deporte, lista, r);
    (por.get(r.partido_id) || por.set(r.partido_id, []).get(r.partido_id)).push({ lista, id: r.id, porcentaje, vista, sub });
  }
  const orden = (p) => (p.vista !== 'picks' ? 2 : p.sub === 'jugadores' ? 0 : 1);
  const visibles = new Set(); const bloqueados = [];
  for (const [partido, picks] of por) {
    picks.sort((a, b) => orden(a) - orden(b) || (a.porcentaje ?? 2) - (b.porcentaje ?? 2) || a.lista.localeCompare(b.lista) || a.id - b.id);
    visibles.add(`${picks[0].lista}:${picks[0].id}`);
    for (const p of picks.slice(1).sort((a, b) => (b.porcentaje ?? -1) - (a.porcentaje ?? -1))) bloqueados.push({ partido_id: partido, porcentaje: p.porcentaje, vista: p.vista, sub: p.sub });
  }
  const queda = (lista) => (datos[lista] ?? []).filter((r) => !abiertos.has(r.partido_id) || visibles.has(`${lista}:${r.id}`));
  return { ...datos, ...Object.fromEntries(LISTAS.filter((l) => datos[l]).map((l) => [l, queda(l)])), acceso: 'gratis', bloqueados };
}

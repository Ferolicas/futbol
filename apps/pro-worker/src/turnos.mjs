// Horario de los análisis de todos los deportes (hora de España): a las 5:00 el de todos los partidos hasta las 5:00 del día siguiente;
// a las 12:00 y a las 18:00 solo lo que siga pendiente de cuota.
export const TURNOS = [5, 12, 18];
const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function madrid(d = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour), minuto: Number(p.minute) };
}

// Instante en el que en España son las `hora`:00 de ese día (dias: días a sumar). Tiene en cuenta los cambios de hora.
export function instanteMadrid(fecha, hora, dias = 0) {
  const [a, m, d] = fecha.split('-').map(Number); const buscado = Date.UTC(a, m - 1, d + dias, hora); let t = buscado;
  for (let i = 0; i < 2; i++) { const x = madrid(new Date(t)); const [y, n, e] = x.fecha.split('-').map(Number); t += buscado - Date.UTC(y, n - 1, e, x.hora, x.minuto); }
  return new Date(t);
}

// Turno que toca ahora. hechos: turnos ya hechos hoy (Set de horas). null si no toca nada.
// { turno, soloPendientes, desde, hasta }: si hoy todavía no se ha hecho ninguno (p. ej. el worker estaba parado), se hace el análisis completo.
export function turnoPendiente(hechos, ahora = new Date()) {
  const m = madrid(ahora); const turno = TURNOS.filter((h) => h <= m.hora).at(-1);
  if (turno === undefined || hechos.has(turno)) return null;
  return { fecha: m.fecha, turno, soloPendientes: hechos.size > 0, desde: instanteMadrid(m.fecha, turno), hasta: instanteMadrid(m.fecha, TURNOS[0], 1) };
}

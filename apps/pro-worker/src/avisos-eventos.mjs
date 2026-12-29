import { bajan, suceso } from './futbol-rapido-calculo.mjs';

// Qué ha pasado entre dos lecturas del mismo partido. Funciones puras: la lectura anterior se guarda en avisos_estado.
// lectura: { estado, periodo, marcador: [local, visitante], equipos: [local, visitante], jugadores: { id: { n, s: { métrica: número } } }, … }
// La de fútbol (lecturaFutbol, futbol-rapido-calculo.mjs) lleva además cuentas, fuentes, sucesos y penaltis; y topes, hasta dónde se ha avisado de cada cosa.
const pl = (n, uno, varios) => (n === 1 ? uno : varios);
const J = (tipo, texto) => ({ tipo, texto });
const BALONCESTO = {
  pts: J('puntos', (n, d, t) => `🏀 ${n}: +${d} ${pl(d, 'punto', 'puntos')} (${t} pts)`), tpm: J('triples', (n, d, t) => `🎯 ${n}: ${pl(d, 'triple', `+${d} triples`)} (${t} en el partido)`),
  reb: J('rebotes', (n, d, t) => `💪 ${n}: +${d} ${pl(d, 'rebote', 'rebotes')} (${t} reb)`), ast: J('asistencias', (n, d, t) => `🤝 ${n}: +${d} ${pl(d, 'asistencia', 'asistencias')} (${t} ast)`),
  stl: J('robos', (n, d, t) => `🖐️ ${n}: ${pl(d, 'robo', `+${d} robos`)} (${t} en el partido)`), blk: J('tapones', (n, d, t) => `🛡️ ${n}: ${pl(d, 'tapón', `+${d} tapones`)} (${t} en el partido)`),
};
const AMERICANO = {
  tds: J('touchdowns', (n, d, t) => `🏈 Touchdown de ${n}${t > 1 ? ` (${t} en el partido)` : ''}`), goles_campo: J('goles_campo', (n, d, t) => `🥅 Gol de campo de ${n} (${t} en el partido)`),
  intercepciones: J('intercepciones', (n, d, t) => `🛑 Intercepción de ${n}${t > 1 ? ` (${t})` : ''}`), capturas: J('capturas', (n, d, t) => `💥 Captura de ${n} (${t} en el partido)`), perdidos: J('perdidos', (n) => `⚠️ Balón suelto perdido por ${n}`),
};
export const METRICAS = {
  nba: BALONCESTO, ncaab: BALONCESTO, nfl: AMERICANO, ncaaf: AMERICANO,
  nhl: { goles: J('goles', (n, d, t) => `🏒 Gol de ${n}${t > 1 ? ` (${t} en el partido)` : ''}`), asist: J('asistencias', (n, d, t) => `🤝 Asistencia de ${n}${t > 1 ? ` (${t} en el partido)` : ''}`) },
  mlb: { jonrones: J('jonrones', (n, d, t) => `⚾ Jonrón de ${n}${t > 1 ? ` (${t} en el partido)` : ''}`), hits: J('hits', (n, d, t) => `🏏 Hit de ${n} (${t} en el partido)`) },
};
const TOTALES = { corners: ['corners', '🚩 Córner'], tiros: ['tiros', '◉ Remate'], tiros_puerta: ['tiros_puerta', '🎯 Remate a puerta'], faltas: ['faltas', '⚠️ Falta'] };
const periodo = (deporte, n) => {
  if (deporte === 'ncaab') return n <= 2 ? `la ${n}ª mitad` : 'la prórroga';
  if (deporte === 'nhl') return n <= 3 ? `el ${n}º periodo` : 'la prórroga';
  return n <= 4 ? `el ${n}º cuarto` : 'la prórroga';
};

// Lo del fútbol. Quién ha sido y en qué minuto llegan después que el dato: el aviso sale en cuanto pasa y se completa cuando se sabe (completar).
const quien = (x, equipo) => [x?.jugador, equipo].filter(Boolean).join(' · '); const min = (x) => (x?.min ? `${x.min}' ` : '');
const UNO = {
  goles: (x, equipo, linea) => ({ tipo: x?.detalle === 'Penalty' ? 'goles|penaltis' : 'goles', texto: `⚽ ${min(x)}Gol${x?.detalle === 'Penalty' ? ' de penalti' : x?.detalle === 'Own Goal' ? ' en propia puerta' : ''} · ${x?.detalle === 'Own Goal' ? [x.jugador, `para ${equipo}`].filter(Boolean).join(' · ') : quien(x, equipo)} · ${linea}` }),
  fallados: (x, equipo) => ({ tipo: 'penaltis', texto: `❌ ${min(x)}Penalti fallado · ${quien(x, equipo)}` }),
  amarillas: (x, equipo) => ({ tipo: 'tarjetas', texto: `🟨 ${min(x)}Amarilla · ${quien(x, equipo)}` }), rojas: (x, equipo) => ({ tipo: 'tarjetas', texto: `🟥 ${min(x)}Roja · ${quien(x, equipo)}` }),
  cambios: (x, equipo) => ({ tipo: 'cambios', texto: `🔄 ${min(x)}Cambio en ${equipo}${x?.jugador || x?.otro ? `: ${[x.jugador, x.otro].filter(Boolean).join(' / ')}` : ''}` }),
};
// falta: qué suceso es (dato, lado, número y marcador de entonces), si aún no se sabe quién ha sido.
const uno = (lectura, k, i, n, linea) => { const x = suceso(lectura, k, i, n); return { ...UNO[k](x, lectura.equipos[i], linea), ...(x?.jugador ? {} : { falta: { k, i, n, linea } }) }; };
function eventosFutbol(antes, ahora, linea) {
  if (!antes.cuentas) return []; const r = []; // de una lectura de antes de haber cuentas no se puede comparar
  for (const k of Object.keys(UNO)) for (const i of [0, 1]) {
    const n = ahora.cuentas[k]?.[i]; const t = antes.topes?.[k]?.[i]; if (n == null || t == null) continue;
    for (let x = t + 1; x <= n; x++) r.push(uno(ahora, k, i, x, linea)); if (k === 'goles' && n < t && bajan(antes, ahora, k, i)) r.push({ tipo: 'goles', texto: `🚫 Gol anulado · ${ahora.equipos[i]} · ${linea}` });
  }
  if (antes.fuentes?.penaltis === ahora.fuentes.penaltis) for (const p of ahora.penaltis) if (!(antes.penaltis ?? []).some((x) => Math.abs(x.min - p.min) <= 2)) r.push({ tipo: 'penaltis', texto: `🅿️ ${p.min}' ${p.texto}` });
  for (const [k, [tipo, nombre]] of Object.entries(TOTALES)) for (const i of [0, 1]) { const b = ahora.cuentas[k]; const t = antes.topes?.[k]; if (b && t && b[i] > t[i]) r.push({ tipo, texto: `${nombre} de ${ahora.equipos[i]} (${b[0]}-${b[1]})` }); }
  if (ahora.estado === 'final' && antes.estado !== 'final') r.push({ tipo: 'goles', texto: `🏁 Final: ${linea}` }); return r;
}
// Los avisos ya enviados a los que les faltaba quién ha sido: [{ tag, t, eventos }]. Devuelve los que se pueden completar ahora y los que siguen pendientes.
const ESPERA = 240000;
export function completar(pendientes, lectura, ahora = Date.now()) {
  const completos = []; const siguen = [];
  for (const a of pendientes ?? []) {
    const eventos = a.eventos.map((e) => { const x = e.falta ? uno(lectura, e.falta.k, e.falta.i, e.falta.n, e.falta.linea) : e; return { ...x, nuevo: x.texto !== e.texto }; }); const nuevo = { ...a, eventos };
    if (eventos.some((e) => e.nuevo)) completos.push(nuevo); if (eventos.some((e) => e.falta) && ahora - a.t < ESPERA) siguen.push(nuevo);
  }
  return { completos, siguen };
}

export function eventosEntre(deporte, antes, ahora) {
  if (!antes || !ahora) return [];
  const r = []; const [l, v] = ahora.marcador; const linea = `${ahora.equipos[0]} ${l ?? 0}-${v ?? 0} ${ahora.equipos[1]}`;
  if (deporte === 'futbol') return eventosFutbol(antes, ahora, linea);
  for (const [k, { tipo, texto }] of Object.entries(METRICAS[deporte] ?? {})) for (const [id, j] of Object.entries(ahora.jugadores)) {
    const t = j.s[k] ?? 0; const d = t - (antes.jugadores[id]?.s[k] ?? 0); if (d > 0) r.push({ tipo, texto: texto(j.n, d, t) });
  }
  const cambia = l !== antes.marcador[0] || v !== antes.marcador[1];
  if (ahora.estado === 'final' && antes.estado !== 'final') r.push({ tipo: 'marcador', texto: `🏁 Final: ${linea}` });
  else if (!['mlb', 'ncaabe'].includes(deporte) && ahora.periodo > antes.periodo && antes.periodo > 0) r.push({ tipo: 'marcador', texto: `⏱️ Fin de ${periodo(deporte, antes.periodo)}: ${linea}`.replace('de el ', 'del ') });
  else if (cambia && !['nba', 'ncaab'].includes(deporte)) r.push({ tipo: 'marcador', texto: `📊 Marcador: ${linea}` });
  return r;
}
export const losSuyos = (eventos, avisos) => { const s = new Set(avisos); return eventos.filter((e) => e.tipo.split('|').some((t) => s.has(t))); };

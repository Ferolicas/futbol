// Qué ha pasado entre dos lecturas del mismo partido. Funciones puras: la lectura anterior se guarda en avisos_estado.
// lectura: { estado, periodo, marcador: [local, visitante], equipos: [local, visitante], jugadores: { id: { n, s: { métrica: número } } }, eventos: [...], totales: { métrica: [local, visitante] } }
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

export function eventosEntre(deporte, antes, ahora) {
  if (!antes || !ahora) return [];
  const r = []; const [l, v] = ahora.marcador; const linea = `${ahora.equipos[0]} ${l ?? 0}-${v ?? 0} ${ahora.equipos[1]}`;
  if (deporte === 'futbol') {
    const vistos = new Set(antes.eventos);
    for (const e of ahora.eventos) {
      if (vistos.has(e)) continue;
      const { m, tipo, detalle, jugador, asistente, equipo } = JSON.parse(e); const min = `${m}'`; const quien = [jugador, equipo].filter(Boolean).join(' · ');
      if (tipo === 'Goal' && detalle === 'Missed Penalty') r.push({ tipo: 'penaltis', texto: `❌ ${min} Penalti fallado · ${quien}` });
      else if (tipo === 'Goal') r.push({ tipo: detalle === 'Penalty' ? 'goles|penaltis' : 'goles', texto: `⚽ ${min} Gol${detalle === 'Penalty' ? ' de penalti' : detalle === 'Own Goal' ? ' en propia puerta' : ''} · ${quien} · ${linea}` });
      else if (tipo === 'Card') r.push({ tipo: 'tarjetas', texto: `${detalle === 'Red Card' ? '🟥' : '🟨'} ${min} ${detalle === 'Red Card' ? 'Roja' : 'Amarilla'} · ${quien}` });
      else if (tipo === 'subst') r.push({ tipo: 'cambios', texto: `🔄 ${min} Cambio en ${equipo ?? ''}: ${[asistente, jugador].filter(Boolean).join(' / ')}` });
      else if (tipo === 'Var' && /^Goal cancelled/.test(detalle ?? '')) r.push({ tipo: 'goles', texto: `🚫 ${min} Gol anulado · ${quien} · ${linea}` });
      else if (tipo === 'Var' && /^Penalty confirmed/.test(detalle ?? '')) r.push({ tipo: 'penaltis', texto: `🅿️ ${min} Penalti · ${quien}` });
    }
    for (const [k, [tipo, nombre]] of Object.entries(TOTALES)) {
      const a = antes.totales[k]; const b = ahora.totales[k]; if (!a || !b) continue;
      for (const i of [0, 1]) if (b[i] > a[i]) r.push({ tipo, texto: `${nombre} de ${ahora.equipos[i]} (${b[0]}-${b[1]})` });
    }
    if (ahora.estado === 'final' && antes.estado !== 'final') r.push({ tipo: 'goles', texto: `🏁 Final: ${linea}` });
    return r;
  }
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

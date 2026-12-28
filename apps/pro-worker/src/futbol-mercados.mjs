// Mercados de fútbol con picks: nombre en español, y pestaña donde se muestran. Sin dependencias: lo usan el worker y la pantalla.
const M = (nombre, ambito = 'total') => ({ nombre, ambito });
export const MERCADOS = {
  1: M('Ganador del partido'), 2: M('Ganador (sin empate)'), 3: M('Ganador 2ª parte', 'h2'),
  13: M('Ganador 1ª parte', 'h1'), 4: M('Hándicap asiático'), 19: M('Hándicap asiático 1ª parte', 'h1'),
  5: M('Goles más/menos'), 6: M('Goles 1ª parte más/menos', 'h1'), 26: M('Goles 2ª parte más/menos', 'h2'),
  50: M('Línea de goles'), 72: M('Línea de goles 1ª parte', 'h1'), 16: M('Goles del local más/menos'), 17: M('Goles del visitante más/menos'),
  8: M('Ambos marcan'), 34: M('Ambos marcan 1ª parte', 'h1'), 35: M('Ambos marcan 2ª parte', 'h2'),
  9: M('Hándicap (3 resultados)'), 18: M('Hándicap 1ª parte (3 resultados)', 'h1'),
  11: M('Parte con más goles'), 12: M('Doble oportunidad'), 20: M('Doble oportunidad 1ª parte', 'h1'),
  21: M('Goles par/impar'), 22: M('Goles par/impar 1ª parte', 'h1'), 63: M('Goles par/impar 2ª parte', 'h2'),
  23: M('Goles del local par/impar'), 60: M('Goles del visitante par/impar'),
  7: M('Descanso / final'), 24: M('Resultado y ambos marcan'), 25: M('Resultado y goles'),
  78: M('Resultado y goles 1ª parte', 'h1'), 47: M('Margen de victoria'), 49: M('Goles y ambos marcan'),
  349: M('Número de goles'), 32: M('Gana las dos partes'), 39: M('Gana alguna parte'),
  48: M('Marca en las dos partes'), 192: M('Parte con más goles del local'), 193: M('Parte con más goles del visitante'),
  14: M('Primer equipo en marcar'), 15: M('Último equipo en marcar'), 59: M('Gol en propia puerta'),
  99: M('Marca un penalti'), 100: M('Falla un penalti'), 222: M('Gana remontando'),
  250: M('Primera tarjeta'), 224: M('Se decide por penaltis'), 225: M('Se decide en la prórroga'),
  298: M('Forma de victoria'),
  45: M('Córners más/menos'), 55: M('Córners: ganador'), 56: M('Córners: hándicap asiático'), 57: M('Córners del local más/menos'),
  58: M('Córners del visitante más/menos'), 85: M('Córners (3 opciones)'), 239: M('Córners: hándicap (3 resultados)'),
  295: M('Córners: rango'),
  79: M('Tarjetas: hándicap (3 resultados)'), 80: M('Tarjetas más/menos'), 81: M('Tarjetas: hándicap asiático'),
  82: M('Tarjetas del local más/menos'), 83: M('Tarjetas del visitante más/menos'),
  87: M('Tiros a puerta más/menos'), 211: M('Tiros más/menos'), 176: M('Tiros a puerta: ganador'), 340: M('Tiros: ganador'),
  164: M('Fueras de juego más/menos'), 167: M('Fueras de juego del local más/menos'), 168: M('Fueras de juego del visitante más/menos'),
};

// Mercados que ya no se ofrecen ni se muestran: empate no apuesta; ganador, doble oportunidad y hándicap de 3 resultados (no llegan al 80 % con ningún filtro); córners de 3 opciones;
// y los que nunca llegan al 80 %: descanso/final, par/impar, margen de victoria, resultado y goles, parte con más goles.
export const MERCADOS_RETIRADOS = [2, 1, 13, 3, 12, 20, 9, 18, 239, 79, 85, 7, 21, 22, 63, 23, 60, 47, 25, 78, 11, 192, 193];
// Picks de equipo que se ven: las líneas fijas y, de antes, los del modelo. Los anteriores (casa, frecuencia, temporada) ya no se muestran en ningún sitio.
export const TIPOS_VIGENTES = ['fija', 'modelo'];

// Orden de aparición de los mercados en la pantalla.
export const ORDEN_MERCADOS = [1, 2, 12, 13, 3, 20, 4, 19, 9, 18, 5, 50, 6, 72, 26, 16, 17, 8, 34, 35, 11, 192, 193, 21, 22, 63, 23, 60, 7, 24, 25, 78, 49, 47, 349, 32, 39, 48,
  14, 15, 59, 99, 100, 222, 224, 225, 298, 45, 85, 295, 55, 56, 57, 58, 239, 80, 81, 82, 83, 79, 250, 87, 211, 176, 340, 164, 167, 168];

const signo = (n) => (n > 0 ? `+${n}` : `${n}`);
const parte = { '1st Half': '1ª parte', '2nd Half': '2ª parte', Draw: 'Empate' };
const MAS_MENOS = new Set([5, 6, 26, 50, 72, 16, 17, 45, 57, 58, 80, 82, 83, 87, 211, 164, 167, 168]);
const DE_LOCAL = new Set([16, 57, 82, 167, 23, 192]);
const DE_VISITANTE = new Set([17, 58, 83, 168, 60, 193]);

// Texto de una selección de Bet365 en español. linea = hándicap efectivo ya orientado (hándicaps).
export function traducirSeleccion(mid, seleccion, local, visitante, linea = null) {
  const s = String(seleccion).trim();
  const eq = (x) => (x === 'Home' ? local : x === 'Away' ? visitante : 'Empate');
  const ou = (t) => t.replace(/^Over /, 'Más de ').replace(/^Under /, 'Menos de ');
  if ([4, 19, 56, 81].includes(mid)) return `${s.startsWith('Home') ? local : visitante} ${signo(linea ?? Number(s.split(' ')[1]))}`;
  if ([9, 18, 239, 79].includes(mid)) {
    const h = signo(linea ?? 0);
    if (s.startsWith('Home')) return `${local} (${h})`;
    if (s.startsWith('Draw')) return `Empate con ${local} (${h})`;
    return `${visitante} (gana a ${local} ${h})`;
  }
  if (MAS_MENOS.has(mid)) {
    const pre = DE_LOCAL.has(mid) ? `${local} · ` : DE_VISITANTE.has(mid) ? `${visitante} · ` : '';
    return pre + ou(s);
  }
  if (mid === 85) return s.replace(/^Over /, 'Más de ').replace(/^Under /, 'Menos de ').replace(/^Exactly /, 'Exactamente ');
  if (mid === 295) return s.replace(/^Over /, 'Más de ').replace(/^Under /, 'Menos de ').replace(/^(\d+) - (\d+)$/, '$1 a $2');
  if ([8, 34, 35, 59, 224, 225].includes(mid)) return s === 'Yes' ? 'Sí' : 'No';
  if ([21, 22, 63, 23, 60].includes(mid)) {
    const pre = mid === 23 ? `${local} · ` : mid === 60 ? `${visitante} · ` : '';
    return pre + (s === 'Odd' ? 'Impar' : 'Par');
  }
  if ([12, 20].includes(mid)) return s === 'Home/Draw' ? `${local} o empate` : s === 'Draw/Away' ? `Empate o ${visitante}` : `${local} o ${visitante}`;
  if ([11, 192, 193].includes(mid)) return (DE_LOCAL.has(mid) ? `${local} · ` : DE_VISITANTE.has(mid) ? `${visitante} · ` : '') + (parte[s] ?? s);
  if (mid === 7) { const [a, b] = s.split('/'); return `Descanso ${eq(a)} · Final ${eq(b)}`; }
  if (mid === 24) { const [a, b] = s.split('/'); return `${eq(a)} y ${b === 'Yes' ? 'ambos marcan' : 'no marcan ambos'}`; }
  if (mid === 25 || mid === 78) { const m = s.match(/^(Home|Draw|Away)\/(Over|Under) (.+)$/); return m ? `${eq(m[1])} y ${m[2] === 'Over' ? 'más' : 'menos'} de ${m[3]} goles` : s; }
  if (mid === 49) { const m = s.match(/^([ou])\/(yes|no) (.+)$/); return m ? `${m[1] === 'o' ? 'Más' : 'Menos'} de ${m[3]} y ${m[2] === 'yes' ? 'ambos marcan' : 'no marcan ambos'}` : s; }
  if (mid === 47) { const m = s.match(/^([12]) by (\d)(\+?)$/); return m ? `${m[1] === '1' ? local : visitante} gana por ${m[2]}${m[3] ? ' o más' : ''}` : s; }
  if (mid === 349) return s.replace('Under 2 goals', 'Menos de 2 goles').replace('2 or 3 goals', '2 o 3 goles').replace('Over 3 goals', 'Más de 3 goles');
  if (mid === 32) return `${eq(s)} gana las dos partes`;
  if (mid === 39) return `${eq(s)} gana alguna parte`;
  if (mid === 48) return `${eq(s)} marca en las dos partes`;
  if (mid === 14) return s === 'No goal' ? 'Sin goles' : `${eq(s)} marca primero`;
  if (mid === 15) return s === 'No goal' ? 'Sin goles' : `${eq(s)} marca el último`;
  if (mid === 250) return s === 'Draw' ? 'Ninguna tarjeta' : `${eq(s)} recibe la primera`;
  if (mid === 99) return `${eq(s)} marca un penalti`;
  if (mid === 100) return `${eq(s)} falla un penalti`;
  if (mid === 222) return `${eq(s)} gana remontando`;
  if (mid === 298) { const m = s.match(/^([12])\/(.+)$/); const f = { '90 Mins': 'en los 90 minutos', 'Extra Time': 'en la prórroga', Penalties: 'en los penaltis' }; return m ? `${m[1] === '1' ? local : visitante} gana ${f[m[2]]}` : s; }
  if ([1, 2, 3, 13, 55, 176, 340].includes(mid)) return s === 'Draw' ? 'Empate' : `${eq(s)} gana`;
  return s;
}

// Mercados de jugador: nombre y texto de la línea.
const desdeN = (n) => (n % 1 ? `Más de ${n}` : `${n} o más`);
export const MERCADOS_JUGADOR_TEXTO = {
  92: () => 'Marca en cualquier momento', 231: () => 'Marca en cualquier momento', 218: () => 'Marca en cualquier momento',
  257: () => 'Marca o asiste', 354: () => 'Da una asistencia', 350: () => 'Recibe tarjeta',
  240: (n) => `${desdeN(n)} tiros`, 241: (n) => `${desdeN(n)} tiros`, 213: (n) => `${desdeN(n)} entradas`, 266: (n) => `${desdeN(n)} faltas cometidas`, 267: (n) => `${desdeN(n)} paradas`,
};
export const NOMBRES_MERCADOS_JUGADOR = {
  92: 'Marca en cualquier momento', 231: 'Marca en cualquier momento (local)', 218: 'Marca en cualquier momento (visitante)', 257: 'Marca o asiste',
  354: 'Da una asistencia', 350: 'Recibe tarjeta', 240: 'Tiros del jugador (local)', 241: 'Tiros del jugador (visitante)', 213: 'Entradas', 266: 'Faltas cometidas', 267: 'Paradas del portero',
};
export const nombreMercadoFutbol = (id) => MERCADOS[id]?.nombre ?? NOMBRES_MERCADOS_JUGADOR[id] ?? String(id);

// Estadística de una fila de jugador (fut_jugador_partido) para cada mercado de jugador.
export const STAT_JUGADOR = {
  92: (j) => j.goles, 231: (j) => j.goles, 218: (j) => j.goles, 257: (j) => (j.goles ?? 0) + (j.asistencias ?? 0), 354: (j) => j.asistencias,
  350: (j) => (j.amarillas ?? 0) + (j.rojas ?? 0), 240: (j) => j.tiros, 241: (j) => j.tiros, 213: (j) => j.entradas, 266: (j) => j.faltas_cometidas, 267: (j) => j.paradas,
};
const UNIDAD_JUGADOR = { 213: ['entrada', 'entradas'], 92: ['gol', 'goles'], 231: ['gol', 'goles'], 218: ['gol', 'goles'], 257: ['gol o asistencia', 'goles + asistencias'], 354: ['asistencia', 'asistencias'], 350: ['tarjeta', 'tarjetas'], 240: ['tiro', 'tiros'], 241: ['tiro', 'tiros'], 266: ['falta', 'faltas'], 267: ['parada', 'paradas'] };
// Lo que lleva el jugador y si, tal como va, la pick se cumple. fila = fila del jugador en el partido (undefined si no ha jugado).
export function avanceJugador(rec, fila) {
  const stat = STAT_JUGADOR[rec.mercado_id];
  if (!stat || !fila) return null;
  const n = stat(fila) ?? 0;
  return { real: `Lleva ${n} ${UNIDAD_JUGADOR[rec.mercado_id][n === 1 ? 0 : 1]}`, meta: desdeN(Number(rec.linea)), ok: n >= Number(rec.linea), modo: 'mas', valor: n, objetivo: Number(rec.linea) };
}

// Hacia dónde va cada línea: el nivel de hoy de un jugador o de un equipo en cada mercado, con todos los indicadores que forman ese mercado (minutos, ritmo, USG%, tiros, puntería, ocasiones de rebote…). Lógica pura.
// Cada indicador se mira en la temporada, en sus últimos 10 partidos y en los últimos 5. Lo que cuenta cada tramo no es una regla a dedo: es lo que mejor ha avisado del partido siguiente en la temporada 2026-27
// (el volumen —minutos, ritmo, USG%— se mantiene cuando cambia; la puntería casi nunca, y por eso pesa la de la temporada).
const TRAMOS = [Infinity, 10, 5];
const suma = (v) => v.reduce((a, b) => a + b, 0);

// indicador: [lo que hizo, de cuántas ocasiones (null: por partido), [temporada, últimos 10, últimos 5]]. Devuelve [en la temporada, hoy]; null si ningún partido trae el dato, y 0 si lo traen pero no ha tenido ocasiones (quien no tira triples).
function indicador(partidos, [hecho, de, pesos]) {
  const x = partidos.map((p) => [hecho(p), de ? de(p) : 1]); const conDato = ([a, b]) => Number.isFinite(a) && Number.isFinite(b); if (!x.some(conDato)) return null;
  const v = TRAMOS.map((n) => { const t = x.slice(-n).filter(conDato); const veces = suma(t.map(([, b]) => b)); return veces > 0 ? suma(t.map(([a]) => a)) / veces : null; });
  return v[0] === null ? [0, 0] : [v[0], suma(v.map((n, i) => (n ?? v[0]) * pesos[i]))];
}
// Cuánto ha cambiado cada mercado respecto a su promedio de la temporada (1: igual; 0,9: un 10 % menos). partidos: los suyos, del más antiguo al más reciente.
// Cada mercado tiene sus fórmulas: sumas de productos de indicadores, con el número por el que se multiplican. Vale la primera de la que hay datos.
export function cambios({ indicadores, mercados }, partidos) {
  const v = Object.fromEntries(Object.entries(indicadores).map(([k, i]) => [k, indicador(partidos, i)]));
  const nivel = (formula, cuando) => suma(formula.map(([n, ...ks]) => ks.reduce((a, k) => a * v[k][cuando], n)));
  return Object.fromEntries(Object.entries(mercados).map(([m, formulas]) => {
    const f = formulas.find((x) => x.every(([, ...ks]) => ks.every((k) => v[k]))); const temporada = f ? nivel(f, 0) : 0; return [m, temporada > 0 ? nivel(f, 1) / temporada : 1];
  }));
}

// ───────── baloncesto ─────────
// Jugadores: cada partido trae lo suyo (minutos, fga…), lo de su equipo (eq) y lo del rival (riv). parte: qué parte del partido estuvo en pista; sin ella (caja incompleta) ese partido solo cuenta para los minutos.
const CAJA_COMPLETA = 160; // minutos que suma, como poco, la caja entera de un equipo
export const conParte = (p) => ({ ...p, parte: p.minutos > 0 && p.eq?.minutos >= CAJA_COMPLETA && p.riv?.minutos >= CAJA_COMPLETA ? p.minutos / (p.eq.minutos / 5) : null });
const enPista = (f) => (p) => (p.parte === null ? null : f(p));
const jugadas = (x) => x.fga + 0.44 * x.fta + x.tov; // las que acaba: tiros, tiros libres y pérdidas
const minutos = enPista((p) => p.minutos);
const deJugador = (w) => ({
  indicadores: {
    min: [(p) => p.minutos, null, w.min], ritmo: [enPista((p) => jugadas(p.eq) * p.parte), minutos, w.ritmo], usg: [enPista((p) => jugadas(p)), enPista((p) => jugadas(p.eq) * p.parte), w.usg],
    tpa: [enPista((p) => p.tpa), enPista(jugadas), w.tpa], dpa: [enPista((p) => p.fga - p.tpa), enPista(jugadas), w.dpa], fta: [enPista((p) => p.fta), enPista(jugadas), w.fta],
    tpp: [enPista((p) => p.tpm), enPista((p) => p.tpa), w.tpp], dpp: [enPista((p) => p.fgm - p.tpm), enPista((p) => p.fga - p.tpa), w.dpp], ftp: [enPista((p) => p.ftm), enPista((p) => p.fta), w.ftp],
    ocasionesOreb: [enPista((p) => (p.eq.fga - p.eq.fgm) * p.parte), minutos, w.ocasionesOreb], oreb: [enPista((p) => p.oreb), enPista((p) => (p.eq.fga - p.eq.fgm) * p.parte), w.oreb],
    ocasionesDreb: [enPista((p) => (p.riv.fga - p.riv.fgm) * p.parte), minutos, w.ocasionesDreb], dreb: [enPista((p) => p.dreb), enPista((p) => (p.riv.fga - p.riv.fgm) * p.parte), w.dreb],
    ocasionesAst: [enPista((p) => Math.max(0, p.eq.fga * p.parte - p.fga)), minutos, w.ocasionesAst], ast: [enPista((p) => p.ast), enPista((p) => Math.max(0, p.eq.fga * p.parte - p.fga)), w.ast],
    ocasionesStl: [enPista((p) => p.riv.tov * p.parte), minutos, w.ocasionesStl], stl: [enPista((p) => p.stl), enPista((p) => p.riv.tov * p.parte), w.stl],
    ocasionesBlk: [enPista((p) => (p.riv.fga - p.riv.tpa) * p.parte), minutos, w.ocasionesBlk], blk: [enPista((p) => p.blk), enPista((p) => (p.riv.fga - p.riv.tpa) * p.parte), w.blk],
  },
  mercados: {
    pts: [[[3, 'min', 'ritmo', 'usg', 'tpa', 'tpp'], [2, 'min', 'ritmo', 'usg', 'dpa', 'dpp'], [1, 'min', 'ritmo', 'usg', 'fta', 'ftp']], [[1, 'min']]], tpm: [[[1, 'min', 'ritmo', 'usg', 'tpa', 'tpp']], [[1, 'min']]],
    reb: [[[1, 'min', 'ocasionesOreb', 'oreb'], [1, 'min', 'ocasionesDreb', 'dreb']], [[1, 'min']]], ast: [[[1, 'min', 'ocasionesAst', 'ast']], [[1, 'min']]], stl: [[[1, 'min', 'ocasionesStl', 'stl']], [[1, 'min']]], blk: [[[1, 'min', 'ocasionesBlk', 'blk']], [[1, 'min']]],
  },
});
// Equipos (todos los deportes): cada partido es lo que hizo un lado, el equipo o los rivales que se ha encontrado; así se sabe lo que mete y lo que le meten.
const deEquipo = (w) => ({
  indicadores: {
    pts: [(p) => p.pts, null, w.pts], jugadas: [jugadas, null, w.jugadas], tpa: [(p) => p.tpa, jugadas, w.tpa], dpa: [(p) => p.fga - p.tpa, jugadas, w.dpa], fta: [(p) => p.fta, jugadas, w.fta],
    tpp: [(p) => p.tpm, (p) => p.tpa, w.tpp], dpp: [(p) => p.fgm - p.tpm, (p) => p.fga - p.tpa, w.dpp], ftp: [(p) => p.ftm, (p) => p.fta, w.ftp],
  },
  mercados: { pts: [[[3, 'jugadas', 'tpa', 'tpp'], [2, 'jugadas', 'dpa', 'dpp'], [1, 'jugadas', 'fta', 'ftp']], [[1, 'pts']]] },
});
const T = [1, 0, 0]; // solo la temporada

// ───────── fútbol americano ─────────
const veces = (x) => (x ? (x.pases ?? 0) + (x.acarreos ?? 0) : null); // jugadas de ataque de un equipo
const AMERICANO = {
  jugador: {
    indicadores: {
      eqAcarreos: [(p) => p.eq?.acarreos, null, [0.9, 0, 0.1]], acarreos: [(p) => (p.eq ? p.acarreos : null), (p) => p.eq?.acarreos, [0.45, 0, 0.55]], eqRecepciones: [(p) => p.eq?.completados, null, [0.7, 0, 0.3]], recepciones: [(p) => (p.eq ? p.recepciones : null), (p) => p.eq?.completados, [0.35, 0.45, 0.2]],
      largaRec: [(p) => p.recepcion_larga, (p) => p.recepciones, [0.85, 0.15, 0]], ataqueRival: [(p) => (p.riv ? (p.riv.acarreos ?? 0) + (p.riv.completados ?? 0) : null), null, [0.7, 0.1, 0.2]], asistidas: [(p) => (p.riv ? p.asistidas : null), (p) => (p.riv ? (p.riv.acarreos ?? 0) + (p.riv.completados ?? 0) : null), [0.8, 0.05, 0.15]],
      eqJugadas: [(p) => veces(p.eq), null, [0.75, 0.1, 0.15]], pases: [(p) => (p.eq ? p.pases : null), (p) => veces(p.eq), [0.15, 0.15, 0.7]], completados: [(p) => p.completados, (p) => p.pases, [0.75, 0, 0.25]], interceptados: [(p) => p.interceptados, (p) => p.pases, [0.5, 0.5, 0]], largaPase: [(p) => p.pase_largo, (p) => p.completados, [0, 0.9, 0.1]],
      eqPuntos: [(p) => p.eq?.pts, null, [0.5, 0.05, 0.45]], puntosPie: [(p) => (p.eq ? p.puntos_pie : null), (p) => p.eq?.pts, T],
    },
    mercados: {
      acarreos: [[[1, 'eqAcarreos', 'acarreos']]], recepciones: [[[1, 'eqRecepciones', 'recepciones']]], recepcion_larga: [[[1, 'eqRecepciones', 'recepciones', 'largaRec']]], asistidas: [[[1, 'ataqueRival', 'asistidas']]], pases: [[[1, 'eqJugadas', 'pases']]],
      completados: [[[1, 'eqJugadas', 'pases', 'completados']]], interceptados: [[[1, 'eqJugadas', 'pases', 'interceptados']]], pase_largo: [[[1, 'eqJugadas', 'pases', 'completados', 'largaPase']]], puntos_pie: [[[1, 'eqPuntos', 'puntosPie']]],
    },
  },
  equipo: {
    indicadores: { pts: [(p) => p.pts, null, [0.35, 0.35, 0.3]], jugadas: [(p) => veces(p.pases == null ? null : p), null, [0.4, 0.45, 0.15]], tds: [(p) => p.tds, (p) => veces(p.pases == null ? null : p), [0.25, 0.5, 0.25]], pie: [(p) => (p.pases == null ? null : p.puntos_pie ?? 0), (p) => veces(p.pases == null ? null : p), [0.95, 0, 0.05]] },
    mercados: { pts: [[[6, 'jugadas', 'tds'], [1, 'jugadas', 'pie']], [[1, 'pts']]] },
  },
};
// ───────── hockey ─────────
const HOCKEY = {
  jugador: {
    indicadores: {
      min: [(p) => p.pista, null, [0.4, 0.15, 0.45]], tiros: [(p) => p.tiros, (p) => p.pista, [0.95, 0.05, 0]], goles: [(p) => p.goles, (p) => p.tiros, T], asist: [(p) => p.asist, (p) => p.pista, [0.95, 0, 0.05]], pp: [(p) => p.pp, (p) => p.pista, [0.95, 0, 0.05]],
      tirosRival: [(p) => (p.riv && p.pista ? (p.riv.tiros * p.pista) / 60 : null), (p) => (p.riv ? p.pista : null), [0.9, 0, 0.1]], bloqueos: [(p) => (p.riv ? p.bloqueos : null), (p) => (p.riv && p.pista ? (p.riv.tiros * p.pista) / 60 : null), [0.95, 0, 0.05]],
      porteria: [(p) => p.porteria, null, [0.9, 0, 0.1]], recibidos: [(p) => p.paradas + p.encajados, (p) => p.porteria, T], paradas: [(p) => p.paradas, (p) => p.paradas + p.encajados, T],
    },
    mercados: { tiros: [[[1, 'min', 'tiros']]], asist: [[[1, 'min', 'asist']]], puntos: [[[1, 'min', 'tiros', 'goles'], [1, 'min', 'asist']]], pp: [[[1, 'min', 'pp']]], bloqueos: [[[1, 'min', 'tirosRival', 'bloqueos']], [[1, 'min']]], paradas: [[[1, 'porteria', 'recibidos', 'paradas']]] },
  },
  equipo: { indicadores: { pts: [(p) => p.pts, null, [0.9, 0, 0.1]], tiros: [(p) => p.tiros, null, [0.9, 0, 0.1]], goles: [(p) => (p.tiros == null ? null : p.pts), (p) => p.tiros, [0.9, 0, 0.1]] }, mercados: { pts: [[[1, 'tiros', 'goles']], [[1, 'pts']]] } },
};
// ───────── béisbol ─────────
// Bateadores: cuántos turnos tiene, lo que saca de cada uno y cuántas carreras hace su equipo. Lanzadores (solo los partidos que abren): cuántos lanzamientos hace, a cuántos bateadores llega con ellos y lo que pasa con cada uno.
const turno = (p) => p.turnos; const porTurno = (f, pesos) => [f, turno, pesos]; const deEquipoTurno = (p) => (p.eq?.turnos > 0 ? (p.turnos * p.eq.pts) / p.eq.turnos : null); // las carreras de su equipo que le tocan por sus turnos
const enfrentados = (p) => p.outs + p.p_hits + p.p_bases; const porBateador = (f, pesos) => [f, enfrentados, pesos]; const conLanzamientos = (p) => (p.p_lanzamientos > 0 ? p.p_lanzamientos : null);
const BEISBOL = {
  jugador: {
    indicadores: {
      turnos: [turno, null, [0.6, 0.25, 0.15]], sencillos: porTurno((p) => p.hits - p.dobles - p.triples - p.jonrones, [0.95, 0.05, 0]), dobles: porTurno((p) => p.dobles, T), triples: porTurno((p) => p.triples, T), jonrones: porTurno((p) => p.jonrones, [0.95, 0, 0.05]), bases: porTurno((p) => p.bases, [0.9, 0.05, 0.05]), ponches: porTurno((p) => p.ponches, [0.95, 0.05, 0]), robos: porTurno((p) => p.robos, T),
      eqCarreras: [(p) => (p.eq ? p.eq.pts : null), (p) => p.eq?.turnos, [0.95, 0.05, 0]], carreras: [(p) => (p.eq ? p.carreras : null), deEquipoTurno, [0.95, 0.05, 0]], impulsadas: [(p) => (p.eq ? p.impulsadas : null), deEquipoTurno, [0.95, 0, 0.05]],
    },
    mercados: (() => {
      const m = (n, ...ks) => [n, 'turnos', ...ks]; const hits = [m(1, 'sencillos'), m(1, 'dobles'), m(1, 'triples'), m(1, 'jonrones')]; const carreras = m(1, 'eqCarreras', 'carreras'); const impulsadas = m(1, 'eqCarreras', 'impulsadas'); const robos = m(1, 'robos'); const bases = m(1, 'bases'); const una = (...f) => [f, [[1, 'turnos']]];
      return { hits: una(...hits), sencillos: una(m(1, 'sencillos')), dobles: una(m(1, 'dobles')), triples: una(m(1, 'triples')), jonrones: una(m(1, 'jonrones')), extrabase: una(m(1, 'dobles'), m(1, 'triples'), m(1, 'jonrones')), totales: una(m(1, 'sencillos'), m(2, 'dobles'), m(3, 'triples'), m(4, 'jonrones')), carreras: una(carreras), impulsadas: una(impulsadas), robos: una(robos), bases: una(bases), ponches: una(m(1, 'ponches')),
        hci: una(...hits, carreras, impulsadas), hcr: una(...hits, carreras, robos), ci: una(carreras, impulsadas), hr: una(...hits, robos), hbr: una(...hits, bases, robos) };
    })(),
  },
  lanzador: {
    indicadores: { lanzamientos: [conLanzamientos, null, [0.55, 0.15, 0.3]], aguanta: [(p) => (conLanzamientos(p) ? enfrentados(p) : null), conLanzamientos, T], enfrentados: [enfrentados, null, [0.6, 0.05, 0.35]], outs: porBateador((p) => p.outs, [0.85, 0.1, 0.05]), p_ponches: porBateador((p) => p.p_ponches, [0.85, 0, 0.15]), p_hits: porBateador((p) => p.p_hits, [0.8, 0.2, 0]), p_bases: porBateador((p) => p.p_bases, [0.9, 0, 0.1]), p_carreras: porBateador((p) => p.p_carreras, [0.9, 0.1, 0]) },
    mercados: Object.fromEntries(['outs', 'p_ponches', 'p_hits', 'p_bases', 'p_carreras'].map((k) => [k, [[[1, 'lanzamientos', 'aguanta', k]], [[1, 'enfrentados', k]]]])),
  },
  equipo: { indicadores: { pts: [(p) => p.pts, null, [0.9, 0.1, 0]], hits: [(p) => p.hits, null, [0.95, 0.05, 0]], carrerasHit: [(p) => (p.hits == null ? null : p.pts), (p) => p.hits, [0.95, 0.05, 0]] }, mercados: { pts: [[[1, 'hits', 'carrerasHit']], [[1, 'pts']]] } },
};
// ───────── fútbol ─────────
// Equipos: posesión, tiros, tiros a puerta y goles; faltas y tarjetas. Sin estadísticas en esa competición, sus goles.
const FUTBOL = {
  jugador: { indicadores: { min: [(p) => p.minutos, null, [0.9, 0.05, 0.05]], ...Object.fromEntries(['tiros', 'entradas', 'faltas_cometidas', 'paradas'].map((k) => [k, [(p) => (p.sin?.includes(k) ? null : p[k] ?? 0), (p) => p.minutos, [0.95, 0.05, 0]]])) }, mercados: Object.fromEntries(['tiros', 'entradas', 'faltas_cometidas', 'paradas'].map((k) => [k, [[[1, 'min', k]]]])) },
  equipo: {
    indicadores: {
      goles: [(p) => p.goles, null, [0.95, 0, 0.05]], posesion: [(p) => p.posesion, null, [0.8, 0.15, 0.05]], tirosPosesion: [(p) => (p.posesion == null ? null : p.tiros), (p) => p.posesion, [0.7, 0.2, 0.1]], tiros: [(p) => p.tiros, null, [0.75, 0.2, 0.05]], puerta: [(p) => (p.tiros == null ? null : p.puerta), (p) => p.tiros, T],
      acierto: [(p) => (p.puerta == null ? null : p.goles), (p) => p.puerta, T], corners: [(p) => p.corners, null, [0.95, 0, 0.05]], cornersPosesion: [(p) => (p.posesion == null ? null : p.corners), (p) => p.posesion, [0.9, 0.05, 0.05]], faltas: [(p) => p.faltas, null, [0.75, 0.2, 0.05]], tarjetasFalta: [(p) => (p.faltas == null ? null : p.tarjetas), (p) => p.faltas, [0.95, 0.05, 0]],
      tarjetas: [(p) => p.tarjetas, null, [0.9, 0.05, 0.05]], fuera: [(p) => p.fuera, null, [0.85, 0.05, 0.1]],
    },
    mercados: {
      goles: [[[1, 'posesion', 'tirosPosesion', 'puerta', 'acierto']], [[1, 'tiros', 'puerta', 'acierto']], [[1, 'goles']]], corners: [[[1, 'posesion', 'cornersPosesion']], [[1, 'corners']]], tarjetas: [[[1, 'faltas', 'tarjetasFalta']], [[1, 'tarjetas']]],
      puerta: [[[1, 'posesion', 'tirosPosesion', 'puerta']], [[1, 'tiros', 'puerta']]], tiros: [[[1, 'posesion', 'tirosPosesion']], [[1, 'tiros']]], fuera: [[[1, 'fuera']]],
    },
  },
};

export const MODELOS = {
  nba: {
    jugador: deJugador({ min: [0.2, 0.3, 0.5], ritmo: [0.55, 0.1, 0.35], usg: [0.5, 0.5, 0], tpa: [0.8, 0.1, 0.1], dpa: [0.8, 0.05, 0.15], fta: [0.9, 0.1, 0], tpp: T, dpp: T, ftp: T, ocasionesOreb: [0.75, 0.15, 0.1], oreb: [0.95, 0, 0.05], ocasionesDreb: [0.85, 0.15, 0], dreb: [0.85, 0.1, 0.05],
      ocasionesAst: [0.55, 0.35, 0.1], ast: [0.9, 0.05, 0.05], ocasionesStl: [0.85, 0, 0.15], stl: [0.85, 0.15, 0], ocasionesBlk: [0.8, 0.05, 0.15], blk: [0.8, 0.2, 0] }),
    equipo: deEquipo({ pts: [0.8, 0, 0.2], jugadas: [0.45, 0.2, 0.35], tpa: [0.85, 0, 0.15], dpa: [0.75, 0.05, 0.2], fta: [0.9, 0, 0.1], tpp: [0.7, 0.3, 0], dpp: [0.8, 0.2, 0], ftp: [0.75, 0.15, 0.1] }),
  },
  ncaab: {
    jugador: deJugador({ min: [0.5, 0.05, 0.45], ritmo: [0.6, 0, 0.4], usg: [0.85, 0.1, 0.05], tpa: T, dpa: T, fta: [0.95, 0, 0.05], tpp: T, dpp: T, ftp: [0.95, 0, 0.05], ocasionesOreb: T, oreb: [0.95, 0, 0.05], ocasionesDreb: [0.95, 0.05, 0], dreb: [0.95, 0, 0.05],
      ocasionesAst: [0.85, 0, 0.15], ast: [0.8, 0.2, 0], ocasionesStl: [0.45, 0.4, 0.15], stl: T, ocasionesBlk: [0.8, 0.2, 0], blk: [0.7, 0.2, 0.1] }),
    equipo: deEquipo({ pts: [0.7, 0.2, 0.1], jugadas: [0.45, 0.25, 0.3], tpa: [0.95, 0, 0.05], dpa: [0.95, 0, 0.05], fta: T, tpp: T, dpp: [0.9, 0.1, 0], ftp: [0.8, 0.2, 0] }),
  },
  nfl: AMERICANO, ncaaf: AMERICANO, nhl: HOCKEY, mlb: BEISBOL, ncaabe: BEISBOL, futbol: FUTBOL,
  ncaah: { equipo: { indicadores: { pts: [(p) => p.pts, null, [0.8, 0.2, 0]] }, mercados: { pts: [[[1, 'pts']]] } } }, // solo hay marcador
};

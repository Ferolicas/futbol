// Lo que se mide de los jugadores de cada deporte y con qué se cuenta (jugadores-cruces.mjs). Los mercados son los de espn-deportes.mjs, escritos con las cuentas de cada deporte. Lo que pesa lo reciente, lo de la temporada pasada y cada freno se ha elegido pronosticando la temporada 2026 solo con lo de antes. Lógica pura.
// previsto: antes del partido no se publica quién falta, y se cuenta con que no juega el fijo que lleva esos partidos sin jugar.
import { CUENTAS_AMERICANO, INDICADORES_AMERICANO } from './americano-jugadores.mjs';
import { faltanHoy } from './bajas.mjs';
import { CUENTAS_ACTA, CUENTAS_BEISBOL, INDICADORES_ACTA, INDICADORES_BEISBOL } from './beisbol-jugadores.mjs';
import { buscadorJugadores, buscarJugador } from './espn-deportes.mjs';
import { CUENTAS_NHL, INDICADORES_NHL } from './hockey-jugadores.mjs';
import { esperarGente } from './jugadores-cruces.mjs';

const uno = (k, extra = {}) => ({ de: [[k]], minimo: 0.2, ...extra });
const AMERICANO = {
  cuentas: CUENTAS_AMERICANO, principal: 'jugador', larga: 10, corta: 2, freno: 3, arrastre: 0.4, castigo: { propio: 3000, partido: 20000 }, equipo: { vida: 10, freno: 4, puesto: 10 }, plantilla: { vida: 6, freno: 2, ventana: 17 },
  papeles: { jugador: { indicadores: INDICADORES_AMERICANO, mercados: {
    pases: uno('pases', { uso: 'pases', minimo: 12 }), completados: uno('completados', { uso: 'pases', minimo: 7 }), interceptados: uno('interceptados', { uso: 'pases', minimo: 0.3 }), pase_largo: uno('largo_pase', { uso: 'largo_pase', minimo: 12 }), acarreos: uno('acarreos', { minimo: 0.4 }), recepciones: uno('recepciones', { minimo: 0.3 }), recepcion_larga: uno('largo_recepcion', { minimo: 3 }),
    td: uno('marca', { si: true }), td2: uno('marca2', { si: true, minimo: 0.05 }), asistidas: uno('asistidas', { minimo: 0.3 }), puntos_pie: uno('puntos_pie', { uso: 'extra_intentos', minimo: 3 }),
  } } },
};
const NHL = {
  cuentas: CUENTAS_NHL, principal: 'jugador', temporadas: 4, larga: 20, corta: 4, freno: 15, arrastre: 0.5, castigo: { propio: 10000, partido: 60000 }, equipo: { vida: 50, freno: 8, puesto: 15 }, plantilla: {},
  papeles: {
    jugador: { indicadores: INDICADORES_NHL.jugador, contra: 'portero', mercados: { puntos: uno('puntos'), asist: uno('asistencias'), gol: uno('marca', { si: true }), gol2: uno('marca2', { si: true, minimo: 0.04 }), gol3: uno('marca3', { si: true, minimo: 0.01 }), tiros: uno('tiros', { minimo: 0.3 }), bloqueos: uno('bloqueos', { minimo: 0.3 }), pp: uno('puntos_sup', { minimo: 0.1 }) } },
    portero: { indicadores: INDICADORES_NHL.portero, mercados: { paradas: uno('paradas', { minimo: 5 }) } },
  },
};
const suma = (...l) => ({ de: l.map((k) => [k]) }); // sin mínimo propio: los llevan todos los que juegan lo bastante (`desde`)
const BATEADOR = {
  hits: suma('hits'), sencillos: suma('single'), dobles: suma('double'), triples: suma('triple'), jonrones: suma('home_run'), extrabase: suma('extrabase'), totales: suma('bases'), carreras: suma('carreras'), impulsadas: suma('impulsadas'), robos: suma('robos'), bases: suma('boletos'), ponches: suma('ponches'),
  hci: suma('hits', 'carreras', 'impulsadas'), hcr: suma('hits', 'carreras', 'robos'), ci: suma('carreras', 'impulsadas'), hr: suma('hits', 'robos'), hbr: suma('hits', 'boletos', 'robos'),
};
const BEISBOL = { principal: 'bateador', larga: 100, corta: 12, freno: 40, arrastre: 0.5, castigo: { propio: 30000, partido: 200000 }, equipo: { vida: 50, freno: 10, puesto: 20 }, plantilla: { vida: 20, freno: 10, ventana: 50 } };
const MLB = { ...BEISBOL, cuentas: CUENTAS_BEISBOL, temporadas: 4, papeles: {
  bateador: { indicadores: INDICADORES_BEISBOL.bateador, contra: 'lanzador', desde: ['turnos', 2.5], mercados: BATEADOR },
  lanzador: { indicadores: INDICADORES_BEISBOL.lanzador, desde: ['outs', 9], mercados: { outs: suma('outs'), p_ponches: suma('ponches'), p_hits: suma('hits'), p_bases: suma('boletos'), p_carreras: suma('limpias'), ganador: { ...suma('gana'), si: true } } },
} };
// El universitario, con las actas. Los abridores no se anuncian: ni hay líneas suyas ni se sabe a quién se enfrenta el bateador.
const UNIVERSITARIO = { ...BEISBOL, cuentas: CUENTAS_ACTA, temporadas: 3, previsto: 8, larga: 40, corta: 8, freno: 15, equipo: { vida: 25, freno: 8, puesto: 15 }, papeles: { bateador: { indicadores: INDICADORES_ACTA, desde: ['turnos', 2.5], mercados: BATEADOR } } };
export const JUGADORES = { nfl: AMERICANO, ncaaf: { ...AMERICANO, previsto: 1 }, nhl: NHL, mlb: MLB, ncaabe: UNIVERSITARIO };

// ───────── los jugadores de los partidos que vienen ─────────
// guardado: el modelo de ajustarGente() con, si la fuente numera a los jugadores a su manera, `nombres` ({ id: nombre }), y `casa`, lo del día en el campo de cada equipo ({ equipo: [n] }: el techo, el estadio).
// Devuelve ({ equipos: [local, visitante], inicio, neutral, abridores, bajas }) → ({ id, nombre, equipo }) → { mercado: lo que se espera de él hoy }, o null si no se sabe nada de él. Los jugadores y los abridores ([{ id, nombre } o null, …]: el portero o el lanzador anunciado) llevan los números de ESPN; bajas: { fuera, vuelven } (bajasDe, equipos-picks.mjs).
export function hoyJugadores(deporte, guardado) {
  const c = JUGADORES[deporte]; const esperar = esperarGente(c, guardado); const { nombres, casa } = guardado; const D = Object.values(casa ?? {})[0]?.length ?? 0; const contra = Object.values(c.papeles).map((p) => p.contra).find(Boolean); const equipoDe = new Map(Object.entries(guardado.jugadores).map(([id, x]) => [Number(id), Object.values(x)[0].equipo]));
  const lista = nombres && Object.entries(nombres).map(([id, nombre]) => ({ id: Number(id), nombre, equipo: equipoDe.get(Number(id)) })); const porEquipo = lista && Map.groupBy(lista, (x) => x.equipo); const entreTodos = lista && buscadorJugadores(lista); const idDe = (j) => (lista ? (buscarJugador(j.nombre, porEquipo.get(j.equipo) ?? []) ?? entreTodos(j.nombre))?.id : j.id);
  return ({ equipos, inicio, neutral, abridores, bajas }) => {
    const cuando = new Date(inicio).getTime(); const plantillas = equipos.map((e) => (guardado.plantillas[e] ?? []).map((x) => (nombres ? { ...x, nombre: nombres[x.id] ?? '' } : x))); const faltan = equipos.map((e, k) => faltanHoy(plantillas[k], e, bajas, c.previsto ?? null)); const lados = [[faltan[0], faltan[1]], [faltan[1], faltan[0]]];
    const sale = equipos.map((e, k) => (contra && abridores?.[k] ? idDe({ ...abridores[k], equipo: e }) : undefined)); const del = neutral ? new Array(D).fill(0) : casa?.[equipos[0]] ?? new Array(D).fill(0);
    return (j) => { const k = equipos.indexOf(j.equipo); const id = k < 0 ? undefined : idDe(j); if (id === undefined) return null; const fuera = faltan[k].has(id) ? [new Set([...faltan[k]].filter((x) => x !== id)), faltan[1 - k]] : lados[k]; // si se cuenta con él, no falta
      return esperar({ jugador: id, equipo: j.equipo, rival: equipos[1 - k], inicio: cuando, campo: neutral ? 0 : k ? -0.5 : 0.5, fuera, delante: sale[1 - k] ? { [contra]: sale[1 - k] } : null, del }); };
  };
}

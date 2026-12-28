// NHL: lo que hizo cada jugador y cada portero en cada partido, en todos los indicadores que se miden en este deporte, para el cálculo de los jugadores (jugadores-cruces.mjs). Sale del jugada a jugada y de las actas (hockey-abiertos.mjs). Lógica pura.
export const CUENTAS_NHL = ['minutos', 'turnos', 'goles', 'asistencias', 'puntos', 'marca', 'marca2', 'marca3', 'tiros', 'fallados', 'taponados', 'intentos', 'xg', 'peligro', 'goles_sup', 'puntos_sup', 'tiros_sup', 'goles_inf', 'puntos_inf', 'primer_gol', 'gol_victoria', 'gol_prorroga', 'bloqueos', 'golpes', 'golpes_recibidos', 'robos', 'perdidas', 'saques', 'saques_ganados', 'castigo', 'castigos', 'provocados', 'mas_menos',
  'porteria', 'sale', 'paradas', 'encajados', 'tiros_contra', 'esperados_contra', 'encajados_sup', 'tiros_contra_sup', 'a_cero', 'gana', 'pierde', 'pierde_prorroga'];
const I = Object.fromEntries(CUENTAS_NHL.map((k, i) => [k, i])); const DE_PORTERO = I.porteria; const cada = (l) => Object.fromEntries(l.map((k) => [k, [k]]));
export const INDICADORES_NHL = {
  jugador: { ...cada(CUENTAS_NHL.slice(0, DE_PORTERO).filter((k) => !k.startsWith('marca'))), acierto: ['goles', 'tiros'], puerta: ['tiros', 'intentos'], calidad: ['xg', 'intentos'], por_minuto: ['tiros', 'minutos'], puntos_minuto: ['puntos', 'minutos'], bloqueos_minuto: ['bloqueos', 'minutos'], golpes_minuto: ['golpes', 'minutos'], saques_acierto: ['saques_ganados', 'saques'] },
  portero: { ...cada(CUENTAS_NHL.slice(DE_PORTERO).filter((k) => k !== 'sale')), paradas_acierto: ['paradas', 'tiros_contra'], encajados_media: ['encajados', 'porteria'], sobre_lo_esperado: ['encajados', 'esperados_contra'], paradas_sup: ['encajados_sup', 'tiros_contra_sup'] },
};

// Una jugada, a los que la hacen. gente: Map jugador → [CUENTAS_NHL]; lista: los goles del partido, en orden. k: 0 si es del local; sup e inf: el que tira tiene uno más o uno menos; xg: los goles que se esperaban de ese tiro.
export function sumarAccion(gente, lista, x, { k, sup, inf, xg }) {
  const mas = (id, c, v = 1) => { if (!(id > 0)) return; let g = gente.get(id); if (!g) gente.set(id, g = new Float32Array(CUENTAS_NHL.length)); g[I[c]] += v; }; const [a, b, c] = [x.event_player_1_id, x.event_player_2_id, x.event_player_3_id];
  switch (x.event_type) {
    case 'FACEOFF': mas(a, 'saques'); mas(a, 'saques_ganados'); mas(b, 'saques'); return; case 'HIT': mas(a, 'golpes'); mas(b, 'golpes_recibidos'); return; case 'GIVEAWAY': mas(a, 'perdidas'); return; case 'TAKEAWAY': mas(a, 'robos'); return;
    case 'PENALTY': mas(a, 'castigos'); mas(b, 'provocados'); return; case 'BLOCKED_SHOT': mas(a, 'taponados'); mas(a, 'intentos'); return; default: break;
  }
  mas(a, 'intentos'); mas(a, 'xg', xg); if (xg >= 0.15) mas(a, 'peligro'); if (x.event_type === 'MISSED_SHOT') { mas(a, 'fallados'); return; } mas(a, 'tiros'); if (sup) mas(a, 'tiros_sup'); const p = x.event_goalie_id; const gol = x.event_type === 'GOAL';
  if (p && !x.empty_net) { mas(p, 'tiros_contra'); mas(p, 'esperados_contra', xg); if (sup) mas(p, 'tiros_contra_sup'); if (gol) { mas(p, 'encajados'); if (sup) mas(p, 'encajados_sup'); } else mas(p, 'paradas'); }
  if (!gol) return; if (!lista.length) mas(a, 'primer_gol'); lista.push([a, k]); mas(a, 'goles'); if (x.period > 3) mas(a, 'gol_prorroga'); for (const id of [a, b, c]) { mas(id, 'puntos'); if (id !== a) mas(id, 'asistencias'); if (sup) mas(id, 'puntos_sup'); if (inf) mas(id, 'puntos_inf'); } if (sup) mas(a, 'goles_sup'); if (inf) mas(a, 'goles_inf');
}
// Las filas de un partido: [[las del local], [las del visitante]], { id, papel, puesto, c }. actas: lo que dicen las actas de cada equipo, { jugadores: [{ id, puesto, minutos, turnos, bloqueos, castigo, mas_menos }], porteros: [{ id, sale, minutos, decide }] }. final: el resultado.
export function filasNhl({ gente, lista }, actas, final) {
  const gana = final[0] > final[1] ? 0 : 1; let van = 0; for (const [id, k] of lista) if (k === gana && ++van === final[1 - gana] + 1) gente.get(id)[I.gol_victoria] = 1;
  return actas.map(({ jugadores, porteros }) => [
    ...jugadores.filter((j) => j.minutos > 0).map((j) => { const c = Float32Array.from(gente.get(j.id) ?? new Float32Array(CUENTAS_NHL.length)); for (const k of ['minutos', 'turnos', 'bloqueos', 'castigo', 'mas_menos']) c[I[k]] = j[k] ?? 0; const g = c[I.goles]; c[I.marca] = g > 0 ? 1 : 0; c[I.marca2] = g > 1 ? 1 : 0; c[I.marca3] = g > 2 ? 1 : 0; return { id: j.id, papel: 'jugador', puesto: j.puesto === 'D' ? 'D' : j.puesto === 'C' ? 'C' : 'A', c }; }),
    ...porteros.filter((p) => p.sale && p.minutos > 0).map((p) => { const c = Float32Array.from(gente.get(p.id) ?? new Float32Array(CUENTAS_NHL.length)); c[I.porteria] = p.minutos; c[I.sale] = 1; c[I.a_cero] = c[I.encajados] ? 0 : 1; c[I.gana] = p.decide === 'W' ? 1 : 0; c[I.pierde] = p.decide === 'L' ? 1 : 0; c[I.pierde_prorroga] = p.decide === 'O' ? 1 : 0; return { id: p.id, papel: 'portero', puesto: 'P', c }; }),
  ]);
}

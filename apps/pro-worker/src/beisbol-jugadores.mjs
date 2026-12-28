// Béisbol: lo que hizo cada bateador y cada lanzador que abre en cada partido, en todos los indicadores que se miden en este deporte (bateo, corredores, lanzamiento y defensa), para el cálculo de los jugadores (jugadores-cruces.mjs). La MLB sale de cada lanzamiento y de cada movimiento de corredor (beisbol-abiertos.mjs); la universitaria, de las actas (beisbol-universitario.mjs). Lógica pura.
// Las que valen para los dos papeles son lo que hace el bateador y lo que le hacen al lanzador.
const DE_LOS_DOS = ['turnos', 'oficiales', 'hits', 'single', 'double', 'triple', 'home_run', 'extrabase', 'bases', 'outs', 'boletos', 'intencionados', 'golpeados', 'ponches', 'toques', 'sacrificios', 'errores', 'dobles_matanzas', 'rodados', 'elevados', 'embasadas', 'opciones', 'caidos', 'en_juego', 'carreras', 'robos', 'cazados', 'intentos',
  'lanzamientos', 'strikes', 'bateados', 'fallados', 'cantados', 'en_zona', 'valor', 'woba_de', 'woba', 'xwoba', 'golpes', 'golpe', 'duros', 'barriles', 'ground_ball', 'fly_ball', 'line_drive', 'popup'];
const DEL_BATEADOR = ['impulsadas', 'en_base', 'victoria', 'sorprendido', 'titular', 'defensa', 'lances', 'puestas', 'asistencias', 'fallos', 'jugadas_dobles', 'jugadas_triples', 'robos_contra', 'cazados_contra', 'pasados'];
const DEL_LANZADOR = ['limpias', 'paso', 'rectas', 'velocidad', 'descontrolados', 'balks', 'sorprendidos', 'gana', 'pierde', 'completo', 'blanqueo', 'calidad'];
export const CUENTAS_BEISBOL = [...DE_LOS_DOS, ...DEL_BATEADOR, ...DEL_LANZADOR];
// Las que trae el acta de un partido universitario: ni los lanzamientos, ni la fuerza de los golpes, ni cómo se hizo cada out.
const SIN_ACTA = new Set([...DE_LOS_DOS.slice(DE_LOS_DOS.indexOf('lanzamientos')), ...DEL_LANZADOR, 'errores', 'rodados', 'elevados', 'en_base', 'victoria']); export const CUENTAS_ACTA = CUENTAS_BEISBOL.filter((k) => !SIN_ACTA.has(k)); const DE_ACTA = CUENTAS_ACTA.map((k) => CUENTAS_BEISBOL.indexOf(k));
const I = Object.fromEntries(CUENTAS_BEISBOL.map((k, i) => [k, i])); const cada = (l) => Object.fromEntries(l.map((k) => [k, [k]]));
const COMUNES = { media: ['hits', 'oficiales'], embasado: ['embasadas', 'opciones'], slugging: ['bases', 'oficiales'], babip: ['caidos', 'en_juego'], woba_media: ['woba', 'woba_de'], xwoba_media: ['xwoba', 'woba_de'], jonrones_turno: ['home_run', 'turnos'], jonrones_oficial: ['home_run', 'oficiales'], ponches_turno: ['ponches', 'turnos'], boletos_turno: ['boletos', 'turnos'], ponches_boleto: ['ponches', 'boletos'], extrabase_hit: ['extrabase', 'hits'], rodados_elevados: ['rodados', 'elevados'], robos_acierto: ['robos', 'intentos'],
  lanzamientos_turno: ['lanzamientos', 'turnos'], strikes_parte: ['strikes', 'lanzamientos'], batea: ['bateados', 'lanzamientos'], falla: ['fallados', 'bateados'], zona: ['en_zona', 'lanzamientos'], fuerza: ['golpe', 'golpes'], duros_parte: ['duros', 'golpes'], barriles_parte: ['barriles', 'golpes'], por_tierra: ['ground_ball', 'golpes'] };
export const INDICADORES_BEISBOL = {
  bateador: { ...cada([...DE_LOS_DOS, ...DEL_BATEADOR]), ...COMUNES, hits_turno: ['hits', 'turnos'], bases_turno: ['bases', 'turnos'], carreras_turno: ['carreras', 'turnos'], carreras_embasado: ['carreras', 'embasadas'], impulsadas_turno: ['impulsadas', 'turnos'], fildeo: ['fallos', 'lances'], rango: ['lances', 'defensa'] },
  lanzador: { ...cada([...DE_LOS_DOS, ...DEL_LANZADOR]), ...COMUNES, efectividad: ['limpias', 'outs'], carreras_entrada: ['carreras', 'outs'], embasados_entrada: ['paso', 'outs'], ponches_entrada: ['ponches', 'outs'], boletos_entrada: ['boletos', 'outs'], jonrones_entrada: ['home_run', 'outs'], hits_entrada: ['hits', 'outs'], lanzamientos_entrada: ['lanzamientos', 'outs'], recta: ['velocidad', 'rectas'] },
};
export const INDICADORES_ACTA = Object.fromEntries(Object.entries(INDICADORES_BEISBOL.bateador).filter(([, l]) => l.every((k) => !SIN_ACTA.has(k))));
// Una fila, con lo que sale de sumar otras cuentas. o: { cuenta: n }.
const fila = (id, papel, puesto, o) => {
  const c = new Float32Array(CUENTAS_BEISBOL.length); const n = (k) => o[k] ?? 0; for (const k of CUENTAS_BEISBOL) c[I[k]] = n(k);
  c[I.extrabase] = n('double') + n('triple') + n('home_run'); c[I.embasadas] = n('hits') + n('boletos') + n('golpeados'); c[I.opciones] = n('oficiales') + n('boletos') + n('golpeados') + n('sacrificios'); c[I.caidos] = n('hits') - n('home_run'); c[I.en_juego] = n('oficiales') - n('ponches') - n('home_run') + n('sacrificios'); c[I.intentos] = n('robos') + n('cazados'); if (papel === 'lanzador') c[I.paso] = n('hits') + n('boletos');
  return { id, papel, puesto, c };
};
const PUESTO = (n) => (n === 2 ? 'C' : n >= 3 && n <= 6 ? 'I' : n >= 7 ? 'O' : 'B'); // receptor, cuadro, jardines y bateador designado
// Las filas de un partido de la MLB: [[las del local], [las del visitante]]. bateadores y lanzadores: las cuentas de cada uno (beisbol-abiertos.mjs); de los lanzadores, solo el que abre.
export const filasBeisbol = (bateadores, lanzadores) => [0, 1].map((k) => { const l = bateadores[k].filter((b) => b.turnos > 0).sort((a, b) => a.primero - b.primero); l.slice(0, 9).forEach((b) => { b.titular = 1; }); return [...l.map((b) => fila(b.id, 'bateador', PUESTO(Number(Object.entries(b.donde ?? {}).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0)), b)), ...(lanzadores[k][0]?.turnos > 0 ? [fila(lanzadores[k][0].id, 'lanzador', 'L', lanzadores[k][0])] : [])]; });
// Lo mismo con las actas universitarias, donde cada uno va por su nombre. bateadores: filas del acta, con lo que hizo en defensa; id: el número de cada nombre.
const PUESTO_ACTA = (p) => { const s = String(p ?? '').split('/')[0].toUpperCase(); return s === 'C' ? 'C' : /^(1B|2B|3B|SS|IF)$/.test(s) ? 'I' : /^(LF|CF|RF|OF)$/.test(s) ? 'O' : 'B'; };
export const filasActa = (bateadores, id) => bateadores.map((b) => ({ b, o: cuentasActa(b), puesto: PUESTO_ACTA(b.posicion) })).filter(({ o }) => o.turnos > 0).map(({ b, o, puesto }) => { const titular = o.turnos >= 3 ? 1 : 0; const x = fila(id(b.nombre), 'bateador', puesto, { ...o, titular, defensa: titular && puesto !== 'B' ? 27 : 0, lances: b.tc, puestas: b.po, asistencias: b.a, fallos: b.e, jugadas_dobles: b.idp, jugadas_triples: b.tp, robos_contra: b.sba, cazados_contra: b.csb, pasados: b.pb }); return { ...x, c: Float32Array.from(DE_ACTA, (i) => x.c[i]) }; });
export const cuentasActa = (b) => ({ turnos: b.ab + b.bb + b.hbp + b.sf + b.sh, oficiales: b.ab, hits: b.h, single: b.h - b['2b'] - b['3b'] - b.hr, double: b['2b'], triple: b['3b'], home_run: b.hr, bases: b.h + b['2b'] + 2 * b['3b'] + 3 * b.hr, outs: b.ab - b.h, boletos: b.bb, intencionados: b.ibb, golpeados: b.hbp, ponches: b.k, toques: b.sh, sacrificios: b.sf, dobles_matanzas: b.opp_dp, carreras: b.r, robos: b.sb, cazados: b.cs, impulsadas: b.rbi, sorprendido: b.picked });

// ───────── corredores ─────────
const mas = (o, k, v = 1) => { if (o) o[k] = (o[k] ?? 0) + v; };
// Los movimientos de corredores de un partido: carreras, impulsadas, robos, eliminados en las bases, carreras limpias, lanzamientos descontrolados y bolas pasadas. g: { bateadores, lanzadores, turnos: { turno: { k, b, p, r } } } (k: el lado que batea; b, p y r: el bateador, el lanzador y el receptor); l: sus filas.
export function sumarCorredores(g, l) {
  for (const p of Object.values(g.lanzadores)) p.outs = 0; const vistos = new Set(); const una = (clave) => !vistos.has(clave) && vistos.add(clave);
  for (const x of l) {
    const t = g.turnos[x.at_bat_index + 1]; if (!t) continue; const { k } = t; const suyo = (id) => (g.bateadores[`${k}|${id}`] ??= { id }); const lanza = (id) => g.lanzadores[`${1 - k}|${id}`]; const p = lanza(t.p); const receptor = t.r && g.bateadores[`${1 - k}|${t.r}`]; const e = String(x.event_type ?? ''); const turno = x.at_bat_index;
    if (x.is_out) mas(p, 'outs');
    if (x.end_base === 'score') { mas(suyo(x.runner_id), 'carreras'); const de = lanza(x.responsible_pitcher_id) ?? p; mas(de, 'carreras'); if (x.earned) mas(de, 'limpias'); if (x.rbi) mas(suyo(t.b), 'impulsadas'); }
    if (e.startsWith('stolen_base') && String(x.movement_reason).startsWith('r_stolen_base')) { mas(suyo(x.runner_id), 'robos'); mas(p, 'robos'); mas(receptor, 'robos_contra'); }
    if (/caught_stealing/.test(e) && x.is_out) { mas(suyo(x.runner_id), 'cazados'); mas(p, 'cazados'); mas(receptor, 'cazados_contra'); } if (/^pickoff/.test(e) && x.is_out) { mas(suyo(x.runner_id), 'sorprendido'); mas(p, 'sorprendidos'); }
    if (e === 'wild_pitch' && una(`w${turno}|${x.start_base}`) && una(`w${turno}`)) mas(p, 'descontrolados'); if (e === 'passed_ball' && una(`p${turno}`)) mas(receptor, 'pasados'); if (e === 'balk' && una(`b${turno}`)) mas(p, 'balks');
  }
}
// Quién gana y quién pierde, los partidos completos y las salidas de calidad, en las cuentas de cada lanzador; y los partidos salvados, los sostenidos y los que se malogran, de cada equipo: [{ salvados, sostenidos, malogrados }, …]. de: los lanzadores de cada lado, en orden; turnos: los del partido, en orden: [{ k, p, despues: [local, visitante] }].
export function decidir(de, turnos, final) {
  const w = final[0] > final[1] ? 0 : 1; const lleva = (m, k) => m[k] - m[1 - k]; let antes = [0, 0]; let clave = null; const entrada = new Map(); const peor = new Map(); const salida = new Map(); let ultimo = [de[0][0], de[1][0]];
  const quien = (k, id) => de[k].find((p) => p.id === id);
  for (const t of turnos) {
    const k = 1 - t.k; const p = quien(k, t.p); if (p) { ultimo[k] = p; if (!entrada.has(p)) entrada.set(p, lleva(antes, k)); peor.set(p, Math.min(peor.get(p) ?? Infinity, lleva(t.despues, k))); salida.set(p, lleva(t.despues, k)); }
    if (lleva(t.despues, w) > 0 && lleva(antes, w) <= 0) clave = { gana: ultimo[w], pierde: ultimo[1 - w] }; antes = t.despues;
  }
  const equipo = [0, 1].map(() => ({ salvados: 0, sostenidos: 0, malogrados: 0 })); if (!clave) return equipo; const relevos = de[w].slice(1); const abre = de[w][0]; let gana = clave.gana; if (gana === abre && (abre.outs ?? 0) < 15 && relevos.length) gana = relevos.reduce((a, b) => ((b.outs ?? 0) > (a.outs ?? 0) ? b : a)); gana.gana = 1; clave.pierde.pierde = 1;
  de.forEach((l, k) => { if (l.length === 1) { l[0].completo = 1; if (!final[1 - k]) l[0].blanqueo = 1; } if ((l[0].outs ?? 0) >= 18 && (l[0].limpias ?? 0) <= 3) l[0].calidad = 1;
    l.slice(1).forEach((p, i) => { const e = entrada.get(p); if (!(e >= 1 && e <= 3)) return; const cierra = i === l.length - 2; if (peor.get(p) <= 0) equipo[k].malogrados++; else if (cierra && k === w && p !== gana) equipo[k].salvados++; else if (!cierra && p.outs > 0 && salida.get(p) > 0) equipo[k].sostenidos++; }); });
  return equipo;
}

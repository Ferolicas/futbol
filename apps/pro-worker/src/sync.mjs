import { LADOS, LADOS_CAJA, pool, q } from './db.mjs';
import { getJson } from './http.mjs';
import { ESPN_WEB, TEMPORADA } from './config.mjs';
import { guardarCajas } from './equipos.mjs';
import { cerrarPartido } from './indicadores-equipo.mjs';
import { liquidarPartido, anularPartido } from './picks.mjs';

// ───────── fechas ─────────
const fmtET = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const fechaET = (d) => fmtET.format(d); // YYYY-MM-DD
export function* fechasET(desde, hasta) {
  const d = new Date(`${desde}T12:00:00Z`);
  const fin = new Date(`${hasta}T12:00:00Z`);
  while (d <= fin) {
    yield d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

// ───────── estado ESPN → estado propio ─────────
export function estadoPartido(status) {
  const t = status?.type || {};
  if (['STATUS_POSTPONED', 'STATUS_CANCELED', 'STATUS_SUSPENDED'].includes(t.name)) return 'aplazado';
  if (t.state === 'in') return 'en_juego';
  if (t.state === 'post') return t.completed ? 'final' : 'en_juego';
  return 'programado';
}

// ───────── calendario ─────────
export async function sincronizarCalendario(desde, hasta) {
  let partidos = 0;
  for (const dia of fechasET(desde, hasta)) {
    const sb = await getJson(`${ESPN_WEB}/scoreboard?dates=${dia.replaceAll('-', '')}&limit=100`);
    for (const ev of sb.events || []) {
      if (ev.season?.type !== 2) continue; // solo temporada regular
      const comp = ev.competitions?.[0];
      const local = comp?.competitors?.find((c) => c.homeAway === 'home');
      const visita = comp?.competitors?.find((c) => c.homeAway === 'away');
      if (!local || !visita) continue;
      for (const c of [local, visita]) {
        await q(
          `INSERT INTO equipos (id, nombre, abreviatura, logo, color, color_alt) VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, abreviatura = EXCLUDED.abreviatura,
             logo = COALESCE(EXCLUDED.logo, equipos.logo), color = COALESCE(EXCLUDED.color, equipos.color),
             color_alt = COALESCE(EXCLUDED.color_alt, equipos.color_alt)`,
          [Number(c.team.id), c.team.displayName, c.team.abbreviation, c.team.logo || null,
            c.team.color ? `#${c.team.color}` : null, c.team.alternateColor ? `#${c.team.alternateColor}` : null],
        );
      }
      const estado = estadoPartido(ev.status);
      await q(
        `INSERT INTO partidos (id, temporada, inicio, estado, local_id, visitante_id)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO UPDATE SET inicio = EXCLUDED.inicio, ${LADOS('partidos')},
           estado = CASE WHEN partidos.estado = 'final' THEN 'final' ELSE EXCLUDED.estado END,
           actualizado_en = now()`,
        [Number(ev.id), TEMPORADA, ev.date, estado, Number(local.team.id), Number(visita.team.id)],
      );
      partidos++;
    }
  }
  return partidos;
}

// ───────── caja de puntuación ─────────
const entero = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};
const par = (v) => {
  const [a, b] = String(v ?? '0-0').split('-');
  return [entero(a), entero(b)];
};

export function parsearCaja(sm) {
  const filas = [];
  for (const eq of sm.boxscore?.players || []) {
    const equipoId = Number(eq.team.id);
    const bloque = eq.statistics?.[0];
    if (!bloque) continue;
    const idx = Object.fromEntries(bloque.labels.map((l, i) => [l, i]));
    for (const a of bloque.athletes || []) {
      if (!(Number(a.athlete?.id) > 0)) continue; // en directo, ESPN a veces aún no ha dicho quién es
      const s = a.stats || [];
      const get = (k) => (idx[k] === undefined ? undefined : s[idx[k]]);
      const minutos = a.didNotPlay || !s.length ? 0 : entero(get('MIN'));
      const [fgm, fga] = par(get('FG'));
      const [tpm, tpa] = par(get('3PT'));
      const [ftm, fta] = par(get('FT'));
      filas.push({
        jugador_id: Number(a.athlete.id),
        nombre: a.athlete.displayName,
        equipo_id: equipoId,
        jugo: !a.didNotPlay && s.length > 0 && minutos > 0,
        titular: !!a.starter,
        minutos,
        pts: entero(get('PTS')), reb: entero(get('REB')), ast: entero(get('AST')),
        stl: entero(get('STL')), blk: entero(get('BLK')),
        tpm, tpa, fgm, fga, ftm, fta,
        tov: entero(get('TO')), pf: entero(get('PF')),
        oreb: entero(get('OREB')), dreb: entero(get('DREB')),
        mas_menos: get('+/-') === undefined || get('+/-') === '--' ? null : entero(get('+/-')),
        motivo: a.didNotPlay ? (a.reason || 'NO JUEGA') : null,
      });
    }
  }
  return filas;
}

// Lo que hizo cada equipo en el partido (indicadores-equipo.mjs): [{ partido_id, equipo_id, datos }], o [] si la fuente no lo da entero. Los puntos de segunda oportunidad no vienen aquí: los pone la carga diaria (nba-indicadores.mjs).
export function parsearEquipos(sm, id) {
  const comp = sm.header?.competitions?.[0]; const lados = (sm.boxscore?.teams || []).map((t) => {
    const s = Object.fromEntries((t.statistics || []).map((x) => [x.name, x])); const n = (k) => (/^\d+$/.test(s[k]?.displayValue ?? '') ? Number(s[k].displayValue) : null); const dos = (k) => { const m = /^(\d+)-(\d+)$/.exec(s[k]?.displayValue ?? ''); return m ? [Number(m[1]), Number(m[2])] : [null, null]; };
    const [fgm, fga] = dos('fieldGoalsMade-fieldGoalsAttempted'); const [tpm, tpa] = dos('threePointFieldGoalsMade-threePointFieldGoalsAttempted'); const [ftm, fta] = dos('freeThrowsMade-freeThrowsAttempted'); const pts = Number(comp?.competitors?.find((c) => c.team.id === t.team.id)?.score ?? NaN);
    return { equipo_id: Number(t.team.id), encajados: /conceded/i.test(s.turnoverPoints?.label ?? ''), pts, fgm, fga, tpm, tpa, ftm, fta, oreb: n('offensiveRebounds'), dreb: n('defensiveRebounds'), ast: n('assists'), stl: n('steals'), blk: n('blocks'), tov: n('totalTurnovers'), pf: n('fouls'), pintura: n('pointsInPaint'), contra: n('fastBreakPoints'), perdidas: n('turnoverPoints'), ventaja: n('largestLead'), delante: n('leadPercentage') };
  });
  const c = lados.length === 2 ? cerrarPartido(lados, { encajados: lados[0].encajados }) : null; return c ? c.map((datos, i) => ({ partido_id: id, equipo_id: lados[i].equipo_id, datos })) : [];
}

// Estadísticas por cuarto a partir de la jugada a jugada.
export function estadisticasPorCuarto(plays) {
  const mapa = new Map(); // `${jugador}|${periodo}` → stats
  const vistos = new Set();
  const fila = (jugador, periodo) => {
    const k = `${jugador}|${periodo}`;
    if (!mapa.has(k)) mapa.set(k, { jugador_id: Number(jugador), periodo, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 });
    return mapa.get(k);
  };
  for (const p of plays || []) {
    if (p.id && vistos.has(p.id)) continue;
    if (p.id) vistos.add(p.id);
    const periodo = p.period?.number;
    if (!periodo) continue;
    const parts = (p.participants || []).map((x) => x.athlete?.id).filter(Boolean);
    const tipo = p.type?.text || '';
    const texto = p.text || '';
    if (p.scoringPlay && p.scoreValue > 0 && parts[0]) {
      const f = fila(parts[0], periodo);
      f.pts += p.scoreValue;
      if (p.scoreValue === 3 && p.shootingPlay) f.tpm += 1;
      if (parts[1] && /assists/.test(texto)) fila(parts[1], periodo).ast += 1;
    }
    if (/Rebound$/.test(tipo) && parts[0]) fila(parts[0], periodo).reb += 1;
    if (parts[1] && /\bsteals\b/.test(texto)) fila(parts[1], periodo).stl += 1;
    if (parts[1] && p.shootingPlay && /\bblocks\b/.test(texto)) fila(parts[1], periodo).blk += 1;
  }
  return [...mapa.values()];
}

// ───────── procesar un partido (en vivo o final) ─────────
// doc: el resumen si ya se tiene (el directo, directo.mjs); si no, se pide.
export async function procesarPartido(id, doc = null) {
  const sm = doc ?? await getJson(`${ESPN_WEB}/summary?event=${id}`);
  const comp = sm.header?.competitions?.[0];
  if (!comp) throw new Error(`Partido ${id} sin cabecera`);
  const estado = estadoPartido(comp.status);
  const local = comp.competitors.find((c) => c.homeAway === 'home');
  const visita = comp.competitors.find((c) => c.homeAway === 'away');
  const cliente = await pool.connect();
  let paso = false;
  try {
    await cliente.query('BEGIN');
    const previo = (await cliente.query('SELECT estado FROM partidos WHERE id=$1 FOR UPDATE', [id])).rows[0]?.estado;
    if (!previo) throw new Error(`Partido ${id} no está en la tabla partidos`);
    if (previo === 'final' && estado === 'final') {
      const conCaja = (await cliente.query('SELECT 1 FROM jugador_partido WHERE partido_id=$1 LIMIT 1', [id])).rowCount > 0;
      if (conCaja) {
        await cliente.query('ROLLBACK');
        return { id, estado, sinCambios: true };
      }
    }
    const nuevo = estado === 'programado' ? previo : estado;
    await cliente.query(
      `UPDATE partidos SET estado=$2, periodo=$3, reloj=$4, puntos_local=$5, puntos_visitante=$6, ${LADOS_CAJA('equipos', 7)},
         actualizado_en=now(), finalizado_en = CASE WHEN $2='final' THEN COALESCE(finalizado_en, now()) ELSE finalizado_en END
       WHERE id=$1`,
      [id, nuevo, comp.status?.period ?? null, comp.status?.displayClock ?? null,
        local.score === undefined ? null : entero(local.score), visita.score === undefined ? null : entero(visita.score), Number(local.team.id), Number(visita.team.id)],
    );
    for (const c of [local, visita]) {
      const eqId = Number(c.team.id);
      const ls = c.linescores || [];
      for (let i = 0; i < ls.length; i++) {
        await cliente.query(
          `INSERT INTO partido_cuartos (partido_id, equipo_id, periodo, puntos) VALUES ($1,$2,$3,$4)
           ON CONFLICT (partido_id, equipo_id, periodo) DO UPDATE SET puntos = EXCLUDED.puntos`,
          [id, eqId, i + 1, entero(ls[i].displayValue ?? ls[i].value)],
        );
      }
    }
    for (const f of parsearCaja(sm)) {
      await cliente.query(
        `INSERT INTO jugadores (id, nombre, equipo_id) VALUES ($1,$2,$3)
         ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre`,
        [f.jugador_id, f.nombre, f.equipo_id],
      );
      await cliente.query(
        `INSERT INTO jugador_partido (partido_id, jugador_id, equipo_id, jugo, titular, minutos, pts, reb, ast, stl, blk,
           tpm, tpa, fgm, fga, ftm, fta, tov, pf, oreb, dreb, mas_menos, motivo_no_juega, actualizado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23, now())
         ON CONFLICT (partido_id, jugador_id) DO UPDATE SET
           equipo_id=EXCLUDED.equipo_id, jugo=EXCLUDED.jugo, titular=EXCLUDED.titular, minutos=EXCLUDED.minutos,
           pts=EXCLUDED.pts, reb=EXCLUDED.reb, ast=EXCLUDED.ast, stl=EXCLUDED.stl, blk=EXCLUDED.blk,
           tpm=EXCLUDED.tpm, tpa=EXCLUDED.tpa, fgm=EXCLUDED.fgm, fga=EXCLUDED.fga, ftm=EXCLUDED.ftm, fta=EXCLUDED.fta,
           tov=EXCLUDED.tov, pf=EXCLUDED.pf, oreb=EXCLUDED.oreb, dreb=EXCLUDED.dreb, mas_menos=EXCLUDED.mas_menos,
           motivo_no_juega=EXCLUDED.motivo_no_juega, actualizado_en=now()`,
        [id, f.jugador_id, f.equipo_id, f.jugo, f.titular, f.minutos, f.pts, f.reb, f.ast, f.stl, f.blk,
          f.tpm, f.tpa, f.fgm, f.fga, f.ftm, f.fta, f.tov, f.pf, f.oreb, f.dreb, f.mas_menos, f.motivo],
      );
    }
    if (estado === 'final') await guardarCajas(cliente, 'nba', parsearEquipos(sm, id));
    const cuartos = estadisticasPorCuarto(sm.plays);
    const conocidos = new Set((await cliente.query('SELECT jugador_id FROM jugador_partido WHERE partido_id=$1', [id])).rows.map((r) => r.jugador_id));
    for (const c of cuartos) {
      if (!conocidos.has(c.jugador_id)) continue;
      await cliente.query(
        `INSERT INTO jugador_cuarto (partido_id, jugador_id, periodo, pts, reb, ast, stl, blk, tpm)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (partido_id, jugador_id, periodo) DO UPDATE SET
           pts=EXCLUDED.pts, reb=EXCLUDED.reb, ast=EXCLUDED.ast, stl=EXCLUDED.stl, blk=EXCLUDED.blk, tpm=EXCLUDED.tpm`,
        [id, c.jugador_id, c.periodo, c.pts, c.reb, c.ast, c.stl, c.blk, c.tpm],
      );
    }
    await cliente.query('COMMIT');
    paso = true;
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    cliente.release();
  }
  if (paso && estado === 'final') await liquidarPartido(id);
  if (paso && estado === 'aplazado') await anularPartido(id);
  return { id, estado };
}

// Lógica pura del fútbol (sin base de datos): registro del partido, vista por equipo, interpretación de las selecciones de Bet365 y avance en vivo.

// ───────────────────────────── registro del partido y vista ─────────────────────────────
// Registro: datos de un partido terminado (90 minutos) con las estadísticas y eventos si existen.
export function crearRegistro(p, est, ev) {
  const r = {
    id: p.id, comp: p.competicion_id, t: new Date(p.inicio).getTime(), L: p.local_id, V: p.visitante_id,
    ftl: p.ft_local ?? p.goles_local, ftv: p.ft_visitante ?? p.goles_visitante,
    // durante la 1ª parte el marcador actual es el de la 1ª parte
    htl: p.estado_api === '1H' ? p.goles_local : p.ht_local, htv: p.estado_api === '1H' ? p.goles_visitante : p.ht_visitante,
    fin: p.estado_api, est: null, ev: null,
    wf: p.estado_api === 'PEN' ? (p.pen_local > p.pen_visitante ? 'L' : p.pen_visitante > p.pen_local ? 'V' : null)
      : p.estado_api === 'AET' ? (p.goles_local > p.goles_visitante ? 'L' : p.goles_visitante > p.goles_local ? 'V' : null)
        : ((p.ft_local ?? p.goles_local) > (p.ft_visitante ?? p.goles_visitante) ? 'L' : (p.ft_visitante ?? p.goles_visitante) > (p.ft_local ?? p.goles_local) ? 'V' : null),
  };
  // Con prórroga, las estadísticas de la fuente suman los 120 minutos y los mercados son de 90: no sirven.
  const conProrroga = ['AET', 'ET', 'P'].includes(p.estado_api) || (p.estado_api === 'PEN' && p.et_local != null);
  if (est?.length && !conProrroga) {
    const l = est.find((e) => e.equipo_id === p.local_id); const v = est.find((e) => e.equipo_id === p.visitante_id);
    if (l && v) r.est = { l, v };
  }
  if (ev) {
    const goles = ev.filter((e) => e.tipo === 'Goal' && e.detalle !== 'Missed Penalty').sort((a, b) => a.minuto - b.minuto || (a.extra ?? 0) - (b.extra ?? 0));
    const lado = (id) => (id === p.local_id ? 'L' : id === p.visitante_id ? 'V' : null);
    const tarjetas = ev.filter((e) => e.tipo === 'Card').sort((a, b) => a.minuto - b.minuto || (a.extra ?? 0) - (b.extra ?? 0));
    const sec = goles.filter((g) => g.minuto <= 90); // goles en tiempo reglamentario
    let rl = 0; let rv = 0; let atrasL = false; let atrasV = false;
    for (const g of sec) {
      if (lado(g.equipo_id) === 'L') rl++; else if (lado(g.equipo_id) === 'V') rv++;
      if (rl < rv) atrasL = true; if (rv < rl) atrasV = true;
    }
    r.ev = {
      primero: sec.length ? lado(sec[0].equipo_id) : null, ultimo: sec.length ? lado(sec[sec.length - 1].equipo_id) : null,
      autogol: sec.some((e) => e.detalle === 'Own Goal'),
      penL: sec.filter((e) => e.detalle === 'Penalty' && lado(e.equipo_id) === 'L').length,
      penV: sec.filter((e) => e.detalle === 'Penalty' && lado(e.equipo_id) === 'V').length,
      falloL: ev.filter((e) => e.detalle === 'Missed Penalty' && lado(e.equipo_id) === 'L' && e.minuto <= 90).length,
      falloV: ev.filter((e) => e.detalle === 'Missed Penalty' && lado(e.equipo_id) === 'V' && e.minuto <= 90).length,
      remL: atrasL && rl > rv, remV: atrasV && rv > rl,
      primeraTarjeta: tarjetas.length ? lado(tarjetas[0].equipo_id) : null,
    };
  }
  return r;
}

const nul = (...xs) => xs.some((x) => x === null || x === undefined);

// Vista de un registro desde un equipo: el equipo es el lado A (rol 'A') o el B (rol 'B') del evento.
export function vista(r, esLocal, rol) {
  const d = {};
  const par = (clave, propio, rival) => {
    d['A' + clave] = rol === 'A' ? propio : rival; d['B' + clave] = rol === 'A' ? rival : propio;
  };
  par('', esLocal ? r.ftl : r.ftv, esLocal ? r.ftv : r.ftl);
  const h1o = esLocal ? r.htl : r.htv; const h1r = esLocal ? r.htv : r.htl;
  par('1', h1o ?? null, h1r ?? null);
  const own = esLocal ? r.ftl : r.ftv; const opp = esLocal ? r.ftv : r.ftl;
  par('2', nul(h1o, h1r) ? null : own - h1o, nul(h1o, h1r) ? null : opp - h1r);
  if (r.est) {
    const o = esLocal ? r.est.l : r.est.v; const x = esLocal ? r.est.v : r.est.l;
    // la fuente manda vacío (no 0) cuando no hubo rojas o amarillas: solo falta el dato si faltan las dos
    const c = (e) => (e.amarillas == null && e.rojas == null ? null : (e.amarillas ?? 0) + (e.rojas ?? 0));
    par('c', o.corners, x.corners); par('s', o.tiros, x.tiros); par('g', o.tiros_puerta, x.tiros_puerta);
    par('o', o.fueras_juego, x.fueras_juego); par('t', c(o), c(x)); par('f', o.faltas, x.faltas); par('p', o.posesion, x.posesion);
  } else for (const k of ['c', 's', 'g', 'o', 't', 'f', 'p']) par(k, null, null);
  if (r.ev) {
    const e = r.ev; const propioLado = esLocal ? 'L' : 'V';
    const quien = (v) => (v === null ? 'N' : (v === propioLado) === (rol === 'A') ? 'A' : 'B');
    d.primero = quien(e.primero); d.ultimo = quien(e.ultimo); d.primeraTarjeta = quien(e.primeraTarjeta); d.autogol = e.autogol;
    par('pen', esLocal ? e.penL : e.penV, esLocal ? e.penV : e.penL);
    par('fal', esLocal ? e.falloL : e.falloV, esLocal ? e.falloV : e.falloL);
    par('rem', esLocal ? e.remL : e.remV, esLocal ? e.remV : e.remL);
  }
  d.fin = r.fin;
  d.ganaFinal = (r.wf === null ? 'N' : (r.wf === (esLocal ? 'L' : 'V')) === (rol === 'A') ? 'A' : 'B');
  return d;
}

// ───────────────────────────── selecciones ─────────────────────────────
const num = (s) => Number(s);
const cuartoDePunto = (x) => Math.abs(x * 2 - Math.round(x * 2)) > 1e-9; // líneas .25/.75 no se evalúan
const res3 = (a, b) => (a > b ? 'Home' : b > a ? 'Away' : 'Draw');
const cmpOU = (total, linea, mas) => (total === linea ? null : (total > linea) === mas ? 1 : 0);

// Orientación del hándicap por escalera de cuotas (ver equipos.mjs): X o -X según correlación con la cuota.
export function orientacionLadder(valores, patron = /^(Home|Away) ([+-]?\d+(?:\.\d+)?)$/) {
  const por = { Home: [], Away: [] };
  for (const v of valores) {
    const m = String(v.v).trim().match(patron);
    if (m && v.o > 1) por[m[1]].push([Number(m[2]), Math.log(v.o)]);
  }
  const out = {};
  for (const [lado, pts] of Object.entries(por)) {
    if (pts.length < 6) continue;
    const n = pts.length; const mx = pts.reduce((a, [x]) => a + x, 0) / n; const my = pts.reduce((a, [, y]) => a + y, 0) / n;
    let sxy = 0; let sxx = 0; let syy = 0;
    for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
    if (!sxx || !syy) continue;
    const r = sxy / Math.sqrt(sxx * syy);
    if (Math.abs(r) < 0.5) continue;
    out[lado] = r < 0 ? 1 : -1;
  }
  return out;
}

const sinNulos = (f, ...claves) => (d) => (claves.some((k) => d[k] === null || d[k] === undefined) ? undefined : f(d));

// Total (O/U) sobre una suma de estadísticas A+B del sufijo dado; ambos lados.
function totalOU(sel, suf, soloLado) {
  const m = sel.match(/^(Over|Under) (\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const linea = num(m[2]); if (cuartoDePunto(linea)) return null;
  const mas = m[1] === 'Over';
  const lado = m[1].toLowerCase();
  if (soloLado === 'A') return { persp: 'home', fn: sinNulos((d) => cmpOU(d['A' + suf], linea, mas), 'A' + suf), lado, linea };
  if (soloLado === 'B') return { persp: 'away', fn: sinNulos((d) => cmpOU(d['B' + suf], linea, mas), 'B' + suf), lado, linea };
  return { persp: 'both', fn: sinNulos((d) => cmpOU(d['A' + suf] + d['B' + suf], linea, mas), 'A' + suf, 'B' + suf), lado, linea };
}

// Hándicap asiático sobre una estadística (goles, córners, tarjetas).
function handicapAsiatico(sel, suf, orient) {
  const m = sel.match(/^(Home|Away) ([+-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const n = num(m[2]); if (cuartoDePunto(n)) return null;
  const o = orient[m[1]]; if (!o) return null;
  const h = o * n;
  const A = 'A' + suf; const B = 'B' + suf;
  if (m[1] === 'Home') return { persp: 'home', fn: sinNulos((d) => { const r = d[A] + h - d[B]; return r === 0 ? null : +(r > 0); }, A, B), lado: 'local', linea: h };
  return { persp: 'away', fn: sinNulos((d) => { const r = d[B] + h - d[A]; return r === 0 ? null : +(r > 0); }, A, B), lado: 'visitante', linea: h };
}

// Hándicap de 3 resultados (Home/Draw/Away con una línea).
function handicap3(sel, suf, orient) {
  const m = sel.match(/^(Home|Draw|Away) ([+-]?\d+(?:\.\d+)?)$/);
  if (!m || !orient.Home) return null;
  const h = orient.Home * num(m[2]);
  const A = 'A' + suf; const B = 'B' + suf;
  const sd = m[1];
  return {
    persp: sd === 'Home' ? 'home' : sd === 'Away' ? 'away' : 'both',
    fn: sinNulos((d) => { const r = d[A] + h - d[B]; return sd === 'Home' ? +(r > 0) : sd === 'Draw' ? +(r === 0) : +(r < 0); }, A, B),
    familia: String(h), linea: h,
  };
}

// Mercado ganador 1X2 de una estadística (goles por periodo, córners, tiros...).
function ganador3(sel, suf) {
  const A = 'A' + suf; const B = 'B' + suf;
  if (sel === 'Home') return { persp: 'home', fn: sinNulos((d) => +(d[A] > d[B]), A, B) };
  if (sel === 'Away') return { persp: 'away', fn: sinNulos((d) => +(d[B] > d[A]), A, B) };
  if (sel === 'Draw') return { persp: 'both', fn: sinNulos((d) => +(d[A] === d[B]), A, B) };
  return null;
}

const yesNo = (sel) => (sel === 'Yes' ? true : sel === 'No' ? false : null);

// Devuelve { persp, fn, lado?, linea?, familia? } o null si la selección no se evalúa.
export function parsearSeleccion(mid, seleccion, orient = {}) {
  const s = String(seleccion).trim();
  switch (mid) {
    case 1: return ganador3(s, '');
    case 13: return ganador3(s, '1');
    case 3: return ganador3(s, '2');
    case 55: return ganador3(s, 'c');
    case 176: return ganador3(s, 'g');
    case 340: return ganador3(s, 's');
    case 2:
      if (s === 'Home') return { persp: 'home', fn: (d) => (d.A === d.B ? null : +(d.A > d.B)) };
      if (s === 'Away') return { persp: 'away', fn: (d) => (d.A === d.B ? null : +(d.B > d.A)) };
      return null;
    case 5: case 50: return totalOU(s, '');
    case 6: case 72: return totalOU(s, '1');
    case 26: return totalOU(s, '2');
    case 16: return totalOU(s, '', 'A');
    case 17: return totalOU(s, '', 'B');
    case 45: return totalOU(s, 'c');
    case 57: return totalOU(s, 'c', 'A');
    case 58: return totalOU(s, 'c', 'B');
    case 80: return totalOU(s, 't');
    case 82: return totalOU(s, 't', 'A');
    case 83: return totalOU(s, 't', 'B');
    case 87: return totalOU(s, 'g');
    case 211: return totalOU(s, 's');
    case 164: return totalOU(s, 'o');
    case 167: return totalOU(s, 'o', 'A');
    case 168: return totalOU(s, 'o', 'B');
    case 4: return handicapAsiatico(s, '', orient);
    case 19: return handicapAsiatico(s, '1', orient);
    case 56: return handicapAsiatico(s, 'c', orient);
    case 81: return handicapAsiatico(s, 't', orient);
    case 9: return handicap3(s, '', orient);
    case 18: return handicap3(s, '1', orient);
    case 239: return handicap3(s, 'c', orient);
    case 79: return handicap3(s, 't', orient);
    case 85: {
      const m = s.match(/^(Over|Under|Exactly) (\d+)$/);
      if (!m) return null;
      const n = num(m[2]);
      const f = m[1] === 'Over' ? (t) => +(t > n) : m[1] === 'Under' ? (t) => +(t < n) : (t) => +(t === n);
      return { persp: 'both', fn: sinNulos((d) => f(d.Ac + d.Bc), 'Ac', 'Bc'), lado: m[1] === 'Over' ? 'over' : m[1] === 'Under' ? 'under' : 'exacto', linea: n };
    }
    case 295: {
      let lo; let hi;
      let m = s.match(/^Under (\d+)$/); if (m) { lo = -Infinity; hi = num(m[1]) - 1; }
      if (!m) { m = s.match(/^Over (\d+)$/); if (m) { lo = num(m[1]) + 1; hi = Infinity; } }
      if (!m) { m = s.match(/^(\d+) - (\d+)$/); if (m) { lo = num(m[1]); hi = num(m[2]); } }
      if (!m) return null;
      return { persp: 'both', fn: sinNulos((d) => +(d.Ac + d.Bc >= lo && d.Ac + d.Bc <= hi), 'Ac', 'Bc') };
    }
    case 8: case 34: case 35: {
      const y = yesNo(s); if (y === null) return null;
      const suf = mid === 8 ? '' : mid === 34 ? '1' : '2';
      return { persp: 'both', fn: sinNulos((d) => +(((d['A' + suf] > 0) && (d['B' + suf] > 0)) === y), 'A' + suf, 'B' + suf) };
    }
    case 11: {
      if (!['1st Half', '2nd Half', 'Draw'].includes(s)) return null;
      return { persp: 'both', fn: sinNulos((d) => { const a = d.A1 + d.B1; const b = d.A2 + d.B2; return +((a > b ? '1st Half' : b > a ? '2nd Half' : 'Draw') === s); }, 'A1', 'B1', 'A2', 'B2') };
    }
    case 192: case 193: {
      if (!['1st Half', '2nd Half', 'Draw'].includes(s)) return null;
      const k = mid === 192 ? 'A' : 'B';
      return { persp: mid === 192 ? 'home' : 'away', fn: sinNulos((d) => { const a = d[k + '1']; const b = d[k + '2']; return +((a > b ? '1st Half' : b > a ? '2nd Half' : 'Draw') === s); }, k + '1', k + '2') };
    }
    case 12: case 20: {
      const suf = mid === 12 ? '' : '1'; const A = 'A' + suf; const B = 'B' + suf;
      if (s === 'Home/Draw') return { persp: 'home', fn: sinNulos((d) => +(d[A] >= d[B]), A, B) };
      if (s === 'Draw/Away') return { persp: 'away', fn: sinNulos((d) => +(d[B] >= d[A]), A, B) };
      if (s === 'Home/Away') return { persp: 'both', fn: sinNulos((d) => +(d[A] !== d[B]), A, B) };
      return null;
    }
    case 21: case 22: case 63: {
      if (s !== 'Odd' && s !== 'Even') return null;
      const suf = { 21: '', 22: '1', 63: '2' }[mid];
      return { persp: 'both', fn: sinNulos((d) => +(((d['A' + suf] + d['B' + suf]) % 2 === 1) === (s === 'Odd')), 'A' + suf, 'B' + suf) };
    }
    case 23: case 60: {
      if (s !== 'Odd' && s !== 'Even') return null;
      const k = mid === 23 ? 'A' : 'B';
      return { persp: mid === 23 ? 'home' : 'away', fn: sinNulos((d) => +((d[k] % 2 === 1) === (s === 'Odd')), k) };
    }
    case 7: {
      const m = s.match(/^(Home|Draw|Away)\/(Home|Draw|Away)$/); if (!m) return null;
      return { persp: 'both', fn: sinNulos((d) => +(res3(d.A1, d.B1) === m[1] && res3(d.A, d.B) === m[2]), 'A1', 'B1') };
    }
    case 24: {
      const m = s.match(/^(Home|Draw|Away)\/(Yes|No)$/); if (!m) return null;
      return { persp: 'both', fn: (d) => +(res3(d.A, d.B) === m[1] && ((d.A > 0 && d.B > 0) === (m[2] === 'Yes'))) };
    }
    case 25: case 78: {
      const suf = mid === 25 ? '' : '1'; const A = 'A' + suf; const B = 'B' + suf;
      const m = s.match(/^(Home|Draw|Away)\/(Over|Under) (\d+(?:\.\d+)?)$/); if (!m) return null;
      const linea = num(m[3]);
      return { persp: 'both', fn: sinNulos((d) => { const t = d[A] + d[B]; return t === linea ? null : +(res3(d[A], d[B]) === m[1] && ((t > linea) === (m[2] === 'Over'))); }, A, B) };
    }
    case 49: {
      const m = s.match(/^([ou])\/(yes|no) (\d+(?:\.\d+)?)$/); if (!m) return null;
      const linea = num(m[3]);
      return { persp: 'both', fn: (d) => { const t = d.A + d.B; return t === linea ? null : +(((t > linea) === (m[1] === 'o')) && ((d.A > 0 && d.B > 0) === (m[2] === 'yes'))); } };
    }
    case 47: {
      const m = s.match(/^([12]) by (\d)(\+?)$/); if (!m) return null;
      const k = num(m[2]); const mas = !!m[3]; const casa = m[1] === '1';
      return { persp: 'both', fn: (d) => { const dif = casa ? d.A - d.B : d.B - d.A; return +(mas ? dif >= k : dif === k); } };
    }
    case 349:
      if (s === 'Under 2 goals') return { persp: 'both', fn: (d) => +(d.A + d.B < 2) };
      if (s === '2 or 3 goals') return { persp: 'both', fn: (d) => +(d.A + d.B >= 2 && d.A + d.B <= 3) };
      if (s === 'Over 3 goals') return { persp: 'both', fn: (d) => +(d.A + d.B > 3) };
      return null;
    case 32: case 39: {
      if (s !== 'Home' && s !== 'Away') return null;
      const k = s === 'Home' ? 'A' : 'B'; const o = s === 'Home' ? 'B' : 'A';
      return { persp: s === 'Home' ? 'home' : 'away', fn: sinNulos((d) => { const w1 = d[k + '1'] > d[o + '1']; const w2 = d[k + '2'] > d[o + '2']; return +(mid === 32 ? w1 && w2 : w1 || w2); }, 'A1', 'B1', 'A2', 'B2') };
    }
    case 48: {
      if (s !== 'Home' && s !== 'Away') return null;
      const k = s === 'Home' ? 'A' : 'B';
      return { persp: s === 'Home' ? 'home' : 'away', fn: sinNulos((d) => +(d[k + '1'] > 0 && d[k + '2'] > 0), k + '1', k + '2') };
    }
    case 14: case 15: {
      const campo = mid === 14 ? 'primero' : 'ultimo';
      const casos = { Home: ['home', 'A'], Away: ['away', 'B'], 'No goal': ['both', 'N'] };
      if (!casos[s]) return null;
      return { persp: casos[s][0], fn: (d) => (d[campo] === undefined ? undefined : +(d[campo] === casos[s][1])) };
    }
    case 59: {
      const y = yesNo(s); if (y === null) return null;
      return { persp: 'both', fn: (d) => (d.autogol === undefined ? undefined : +(d.autogol === y)) };
    }
    case 99: case 100: {
      if (s !== 'Home' && s !== 'Away') return null;
      const k = (s === 'Home' ? 'A' : 'B') + (mid === 99 ? 'pen' : 'fal');
      return { persp: s === 'Home' ? 'home' : 'away', fn: (d) => (d[k] === undefined ? undefined : +(d[k] > 0)) };
    }
    case 222: {
      if (s !== 'Home' && s !== 'Away') return null;
      const k = (s === 'Home' ? 'A' : 'B') + 'rem';
      return { persp: s === 'Home' ? 'home' : 'away', fn: (d) => (d[k] === undefined ? undefined : +(d[k] > 0)) };
    }
    case 250: {
      const casos = { Home: ['home', 'A'], Away: ['away', 'B'], Draw: ['both', 'N'] };
      if (!casos[s]) return null;
      return { persp: casos[s][0], fn: (d) => (d.primeraTarjeta === undefined ? undefined : +(d.primeraTarjeta === casos[s][1])) };
    }
    case 224: case 225: {
      const y = yesNo(s); if (y === null) return null;
      const f = mid === 224 ? (d) => d.fin === 'PEN' : (d) => d.fin === 'AET';
      return { persp: 'both', fn: (d) => +(f(d) === y) };
    }
    case 298: {
      const m = s.match(/^([12])\/(90 Mins|Extra Time|Penalties)$/); if (!m) return null;
      const fase = m[2] === '90 Mins' ? 'FT' : m[2] === 'Extra Time' ? 'AET' : 'PEN';
      const quien = m[1] === '1' ? 'A' : 'B';
      return { persp: 'both', fn: (d) => +(d.fin === fase && d.ganaFinal === quien) };
    }
    default: return null;
  }
}


// ───────────────────────────── avance en vivo ─────────────────────────────
const SIN_AVANCE = new Set([224, 225, 298]);
// Texto de lo que lleva el partido para una pick y si, tal como va, se cumpliría. Función pura: sirve en vivo y con el partido terminado.
export function avanceFutbol(rec, registro, local, visitante) {
  const mid = rec.mercado_id;
  if (SIN_AVANCE.has(mid)) return null;
  const orient = rec.orientacion ? { Home: rec.orientacion, Away: rec.orientacion } : {};
  const ps = parsearSeleccion(mid, rec.seleccion, orient);
  if (!ps) return null;
  const d = vista(registro, true, 'A');
  const r = ps.fn(d);
  const ok = r === undefined ? null : r === null ? null : r === 1;
  const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const par = (a, b) => `${a ?? 0}–${b ?? 0}`;
  const h1 = [6, 72, 13, 18, 19, 20, 22, 34, 78].includes(mid); const h2 = [3, 26, 35, 63].includes(mid);
  const suf = h1 ? '1' : h2 ? '2' : '';
  let real = null; let meta = null;
  const total = (k) => (d['A' + k] === null || d['A' + k] === undefined || d['B' + k] === null || d['B' + k] === undefined ? null : d['A' + k] + d['B' + k]);
  const linea = Number(String(rec.seleccion).match(/(\d+(?:\.\d+)?)$/)?.[1]);
  const conLinea = /^(Over|Under) /.test(String(rec.seleccion));
  if ([5, 50, 6, 72, 26].includes(mid)) { const t = total(suf); if (t !== null) { real = `Van ${pl(t, 'gol', 'goles')}`; meta = conLinea ? `Línea ${linea}` : null; } }
  else if ([16, 17].includes(mid)) { const n = mid === 16 ? d.A : d.B; real = `${mid === 16 ? local : visitante} lleva ${pl(n, 'gol', 'goles')}`; meta = conLinea ? `Línea ${linea}` : null; }
  else if ([45, 85, 295].includes(mid)) { const t = total('c'); if (t !== null) { real = `Van ${pl(t, 'córner', 'córners')}`; meta = conLinea ? `Línea ${linea}` : null; } }
  else if ([57, 58].includes(mid)) { const n = mid === 57 ? d.Ac : d.Bc; if (n !== null && n !== undefined) { real = `${mid === 57 ? local : visitante} lleva ${pl(n, 'córner', 'córners')}`; meta = `Línea ${linea}`; } }
  else if ([55, 56, 239].includes(mid)) { if (d.Ac !== null && d.Ac !== undefined) real = `Córners ${par(d.Ac, d.Bc)}`; }
  else if (mid === 80) { const t = total('t'); if (t !== null) { real = `Van ${pl(t, 'tarjeta', 'tarjetas')}`; meta = `Línea ${linea}`; } }
  else if ([82, 83].includes(mid)) { const n = mid === 82 ? d.At : d.Bt; if (n !== null && n !== undefined) { real = `${mid === 82 ? local : visitante} lleva ${pl(n, 'tarjeta', 'tarjetas')}`; meta = `Línea ${linea}`; } }
  else if ([79, 81].includes(mid)) { if (d.At !== null && d.At !== undefined) real = `Tarjetas ${par(d.At, d.Bt)}`; }
  else if (mid === 87) { const t = total('g'); if (t !== null) { real = `Van ${pl(t, 'tiro a puerta', 'tiros a puerta')}`; meta = `Línea ${linea}`; } }
  else if (mid === 211) { const t = total('s'); if (t !== null) { real = `Van ${pl(t, 'tiro', 'tiros')}`; meta = `Línea ${linea}`; } }
  else if (mid === 176) { if (d.Ag !== null && d.Ag !== undefined) real = `Tiros a puerta ${par(d.Ag, d.Bg)}`; }
  else if (mid === 340) { if (d.As !== null && d.As !== undefined) real = `Tiros ${par(d.As, d.Bs)}`; }
  else if ([164, 167, 168].includes(mid)) {
    const n = mid === 164 ? total('o') : mid === 167 ? d.Ao : d.Bo;
    if (n !== null && n !== undefined) { real = mid === 164 ? `Van ${pl(n, 'fuera de juego', 'fueras de juego')}` : `${mid === 167 ? local : visitante} lleva ${pl(n, 'fuera de juego', 'fueras de juego')}`; meta = `Línea ${linea}`; }
  } else if (mid === 99) { if (d.Apen !== undefined) real = `Penaltis marcados ${par(d.Apen, d.Bpen)}`; }
  else if (mid === 100) { if (d.Afal !== undefined) real = `Penaltis fallados ${par(d.Afal, d.Bfal)}`; }
  else if (mid === 59) { if (d.autogol !== undefined) real = d.autogol ? 'Hubo gol en propia puerta' : 'Sin goles en propia puerta'; }
  else if (mid === 250) { if (d.primeraTarjeta !== undefined) real = `Primera tarjeta: ${d.primeraTarjeta === 'A' ? local : d.primeraTarjeta === 'B' ? visitante : 'ninguna'}`; }
  else if (h1) real = `1ª parte ${par(d.A1, d.B1)}`;
  else if (h2) real = `2ª parte ${par(d.A2, d.B2)}`;
  else real = `Marcador ${par(d.A, d.B)}`;
  if (real === null) return null;
  // Barra de avance: "mas" (hay que llegar a un número), "menos" (no hay que pasarse) o "bin" (se cumple o no se cumple ahora mismo).
  let barra = { modo: 'bin', valor: null, objetivo: null };
  const ou = String(rec.seleccion).match(/^(Over|Under) (\d+(?:\.\d+)?)$/);
  const medidas = {
    5: total(''), 50: total(''), 6: total('1'), 72: total('1'), 26: total('2'), 16: d.A, 17: d.B, 45: total('c'), 57: d.Ac, 58: d.Bc, 80: total('t'),
    82: d.At, 83: d.Bt, 87: total('g'), 211: total('s'), 164: total('o'), 167: d.Ao, 168: d.Bo,
  };
  if (ou && mid !== 85 && medidas[mid] !== undefined && medidas[mid] !== null) {
    barra = { modo: ou[1] === 'Over' ? 'mas' : 'menos', valor: medidas[mid], objetivo: Math.floor(Number(ou[2])) + 1 };
  }
  return { real, meta, ok, ...barra };
}

// Cómo se mide la barra de debajo de un pick de equipo (app/pro/avance.js): { modo, valor, meta, tope }, o null si aún no se sabe nada. rec.linea: el hándicap ya desde el equipo.
const LADO_DE = (rec) => (/^Away\b/.test(rec.seleccion) ? ['B', 'A'] : ['A', 'B']);
const SUMAS = { 5: '', 50: '', 6: '1', 72: '1', 26: '2', 45: 'c', 80: 't', 87: 'g', 211: 's', 164: 'o' }; const DE_UNO = { 16: 'A', 17: 'B', 57: 'Ac', 58: 'Bc', 82: 'At', 83: 'Bt', 167: 'Ao', 168: 'Bo' };
const MARGENES = { 4: ['', 4], 19: ['1', 3], 56: ['c', 8], 81: ['t', 5], 1: ['', 4], 13: ['1', 3], 3: ['2', 3], 55: ['c', 8], 176: ['g', 8], 340: ['s', 15] };
export function barraFutbol(rec, registro) {
  const mid = rec.mercado_id; const d = vista(registro, true, 'A'); const [yo, el] = LADO_DE(rec); const suma = (k) => (nul(d[`A${k}`], d[`B${k}`]) ? null : d[`A${k}`] + d[`B${k}`]); const dif = (k) => (nul(d[yo + k], d[el + k]) ? null : d[yo + k] - d[el + k]);
  const cuantas = (meta, ...si) => ({ modo: 'mas', valor: si.some((x) => x === null) ? null : si.filter(Boolean).length, meta }); const marca = (k) => (d[k] == null ? null : d[k] > 0); const los2 = (k) => cuantas(2, marca(`A${k}`), marca(`B${k}`));
  const ou = String(rec.seleccion).match(/^(Over|Under) (\d+(?:\.\d+)?)$/); if (ou && (mid in SUMAS || mid in DE_UNO)) return { modo: ou[1] === 'Over' ? 'mas' : 'menos', valor: (mid in SUMAS ? suma(SUMAS[mid]) : d[DE_UNO[mid]]) ?? null, meta: Number(ou[2]) };
  if (mid in MARGENES && rec.seleccion !== 'Draw') { const [k, tope] = MARGENES[mid]; return { modo: 'margen', valor: dif(k), meta: rec.linea == null ? 0.5 : 0 - Number(rec.linea), tope }; }
  if (mid === 8 && rec.seleccion === 'Yes') return los2(''); if (mid === 34 && rec.seleccion === 'Yes') return los2('1'); if (mid === 35 && rec.seleccion === 'Yes') return los2('2');
  if (mid === 48) return cuantas(2, marca(`${yo}1`), marca(`${yo}2`)); if (mid === 32 || mid === 39) return cuantas(mid === 32 ? 2 : 1, ...['1', '2'].map((k) => { const x = dif(k); return x === null ? null : x > 0; }));
  if (mid === 24 && /\/Yes$/.test(rec.seleccion)) return cuantas(2, dif('') === null ? null : dif('') > 0, d.A > 0 && d.B > 0);
  const ps = parsearSeleccion(mid, rec.seleccion, rec.orientacion ? { Home: rec.orientacion, Away: rec.orientacion } : {}); const r = ps?.fn(d); return { modo: 'bin', valor: r == null ? null : r === 1 };
}

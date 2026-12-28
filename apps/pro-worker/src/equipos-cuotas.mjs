// Cuotas de los mercados de equipo y partido, de todas las casas. Solo se usan para enseñarlas: nunca entran en el cálculo. Lógica pura.
// Orden de las casas: la primera que tenga la línea. Las de API-Sports, por su id; DraftKings llega por ESPN.
export const CASAS = [{ fuente: 'bet365', id: 4 }, { fuente: 'draftkings' }, { fuente: 'williamhill', id: 26 }, { fuente: 'betvictor', id: 34 }, { fuente: 'marathonbet', id: 2 }, { fuente: '1xbet', id: 3 }, { fuente: 'pinnacle', id: 12 }];
export const CUOTA_MINIMA_EQUIPO = 1.1;

// Id de cada mercado en API-Sports.
const MERCADO = (mercado, ids, k = null) => Object.entries(ids).map(([ambito, id]) => [id, { mercado, ambito, k }]);
export const IDS_API = Object.fromEntries([ // baloncesto
  ...MERCADO('ganador', { FG: 2, H1: 18 }),
  ...MERCADO('handicap', { FG: 3, H1: 10, H2: 49, Q1: 17, Q2: 110, Q3: 111, Q4: 33 }),
  ...MERCADO('total_partido', { FG: 4, H1: 5, H2: 31, Q1: 16, Q2: 45, Q3: 46, Q4: 47 }),
  ...MERCADO('total_equipo', { FG: 28, H1: 20, H2: 50, Q1: 23, Q2: 52, Q3: 54, Q4: 56 }, 0),
  ...MERCADO('total_equipo', { FG: 29, H1: 21, H2: 51, Q1: 24, Q2: 53, Q3: 55, Q4: 57 }, 1),
]);
const IDS_AMERICANO = Object.fromEntries([
  ...MERCADO('ganador', { FG: 1, H1: 22, H2: 37 }), ...MERCADO('handicap', { FG: 2, H1: 11, H2: 36, Q1: 21, Q2: 45, Q3: 46, Q4: 32 }), ...MERCADO('total_partido', { FG: 3, H1: 4, H2: 30, Q1: 20, Q2: 33, Q3: 34, Q4: 35 }),
  ...MERCADO('total_equipo', { FG: 8, H1: 24, H2: 60, Q1: 26 }, 0), ...MERCADO('total_equipo', { FG: 9, H1: 25, H2: 61, Q1: 27 }, 1),
]);
// Hockey: del partido entero, solo los mercados que cuentan la prórroga, como las líneas.
const IDS_HOCKEY = Object.fromEntries([
  ...MERCADO('ganador', { FG: 2 }), ...MERCADO('handicap', { FG: 3, P1: 25, P2: 26, P3: 18 }), ...MERCADO('total_partido', { FG: 4, P1: 14, P2: 19, P3: 20 }),
  ...MERCADO('total_equipo', { FG: 54, P1: 29, P2: 30, P3: 31 }, 0), ...MERCADO('total_equipo', { FG: 55, P1: 32, P2: 33, P3: 34 }, 1),
]);
// Béisbol: el partido entero (con entradas extra) y las primeras 1, 3, 5 y 7 entradas.
const IDS_BEISBOL = Object.fromEntries([
  ...MERCADO('ganador', { FG: 1, E5: 4 }), ...MERCADO('handicap', { FG: 2, E1: 12, E3: 35, E5: 3, E7: 46 }), ...MERCADO('total_partido', { FG: 5, E1: 11, E3: 31, E5: 6, E7: 30 }), ...MERCADO('total_equipo', { FG: 7 }, 0), ...MERCADO('total_equipo', { FG: 8 }, 1),
]);
// Los demás deportes de API-Sports: el id de cada mercado y el de cada casa, en el mismo orden.
const casas = (ids) => ['bet365', 'williamhill', 'betvictor', 'marathonbet', '1xbet', 'pinnacle'].map((fuente, i) => ({ fuente, id: ids[i] }));
export const API_EQUIPOS = {
  nfl: { ids: IDS_AMERICANO, casas: casas([4, 3, 24, 5, 9, 7]) }, ncaaf: { ids: IDS_AMERICANO, casas: casas([4, 3, 24, 5, 9, 7]) }, nhl: { ids: IDS_HOCKEY, casas: casas([3, 22, 29, 20, 8, 7]) }, mlb: { ids: IDS_BEISBOL, casas: casas([2, 22, 30, 10, 1, 4]) },
};
// Mercados de DraftKings que dicen de qué equipo son (en los de total no viene cuál es más y cuál menos).
const PARTE_DK = { '1st Half': 'H1', '2nd Half': 'H2', '1st Quarter': 'Q1', '2nd Quarter': 'Q2', '3rd Quarter': 'Q3', '4th Quarter': 'Q4' };

const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const deMedio = (n) => Math.abs(n % 1) === 0.5; // solo líneas n,5: sin devolución

// El número de "Home X" y "Away X" no siempre es el hándicap propio de ese lado: en unos partidos es el contrario. Se deduce de la escalera: cuanto mayor es el
// hándicap propio, menor la cuota. 1: es el propio; -1: es el contrario; null: no se puede saber y no se usa.
export function orientacion(puntos) {
  if (puntos.length < 3) return null;
  const mx = media(puntos.map(([x]) => x)); const my = media(puntos.map(([, y]) => y)); let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of puntos) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  return Math.abs(r) < (puntos.length < 6 ? 0.95 : 0.5) ? null : r < 0 ? 1 : -1;
}

// valores: [{ v: 'Home -5.5', o: cuota }]; ganador: { home, away } con la cuota de ganar cada uno, si se sabe. Devuelve el hándicap del local en la línea principal, la que tiene las dos cuotas más
// iguales, o null si no la hay. El número no siempre es el del equipo que lo lleva (orientacion): el signo sale de quién es el favorito y, sin saberlo, de cómo cambia la cuota con el número.
export function handicapPrincipal(valores, ganador = null) {
  const pares = new Map();
  for (const { v, o } of valores) { const m = String(v).trim().match(/^(Home|Away) ([+-]?\d+(?:\.\d+)?)$/); const c = Number(o); if (!m || !(c > 1)) continue; const n = Number(m[2]); const p = pares.get(n) || pares.set(n, {}).get(n); p[m[1]] ??= c; }
  let mejor = null; for (const [n, p] of pares) if (p.Home && p.Away) { const d = Math.abs(Math.log(p.Home / p.Away)); if (!mejor || d < mejor.d) mejor = { n, d }; }
  if (!mejor || mejor.d > 0.35) return null; if (mejor.n === 0) return 0;
  if (ganador?.home > 1 && ganador.away > 1 && ganador.home !== ganador.away) return ganador.home < ganador.away ? -Math.abs(mejor.n) : Math.abs(mejor.n);
  const o = orientacion([...pares].filter(([, p]) => p.Home).map(([n, p]) => [n, Math.log(p.Home)])); return o ? o * mejor.n : null;
}

// filas de cuotas (odds.mjs) de una casa → [{ mercado, ambito, k, lado, linea, cuota, fila }]. Línea del hándicap: el del equipo k.
export function ofertasApi(filas, ids = IDS_API) {
  const r = []; const escaleras = new Map();
  for (const f of filas) {
    const cfg = ids[String(f.mercado).split(':')[0]]; const cuota = Number(f.cuota); if (!cfg || f.indice !== 0 || !(cuota > 1)) continue;
    const s = String(f.seleccion ?? '').trim(); const base = { mercado: cfg.mercado, ambito: cfg.ambito, cuota, fila: f };
    if (cfg.mercado === 'ganador') { if (s === 'Home' || s === 'Away') r.push({ ...base, k: s === 'Home' ? 0 : 1, lado: 'favorito', linea: null }); continue; }
    const m = s.match(cfg.mercado === 'handicap' ? /^(Home|Away) ([+-]?\d+(?:\.\d+)?)$/ : /^(Over|Under) (\d+(?:\.\d+)?)$/); if (!m) continue; const n = Number(m[2]);
    if (cfg.mercado === 'handicap') { const c = `${cfg.ambito}|${m[1]}`; (escaleras.get(c) || escaleras.set(c, []).get(c)).push([n, Math.log(cuota), base]); } else if (deMedio(n)) r.push({ ...base, k: cfg.k, lado: m[1].toLowerCase(), linea: n });
  }
  for (const [c, puntos] of escaleras) { const o = orientacion(puntos); if (o) for (const [n, , base] of puntos) if (deMedio(n)) r.push({ ...base, k: c.endsWith('Home') ? 0 : 1, lado: 'over', linea: o * n }); }
  return r;
}
export function ofertasDraftKings(filas, equipos) {
  return filas.flatMap((f) => {
    const m = String(f.mercado).match(/^(.+) (Moneyline|Spread)$/); const ambito = m && PARTE_DK[m[1]]; const k = equipos.indexOf(f.equipo_id); const cuota = Number(f.cuota); if (!ambito || k < 0 || f.indice !== 0 || !(cuota > 1)) return [];
    if (m[2] === 'Moneyline') return [{ mercado: 'ganador', ambito, k, lado: 'favorito', linea: null, cuota, fila: f }];
    return f.linea !== null && deMedio(Number(f.linea)) ? [{ mercado: 'handicap', ambito, k, lado: 'over', linea: Number(f.linea), cuota, fila: f }] : [];
  });
}

// Lo que da cada casa en un partido de fútbol americano, hockey o béisbol, tal como llega de API-Sports → [{ fuente, ofertas }] en orden. Si una casa da pocos hándicaps y no se sabe de quién es el signo, vale su línea principal, con el signo del favorito.
export function casasDe(deporte, bookmakers) {
  const { ids, casas: orden } = API_EQUIPOS[deporte]; const HCP = Object.keys(ids).find((id) => ids[id].mercado === 'handicap' && ids[id].ambito === 'FG'); const GANA = Object.keys(ids).find((id) => ids[id].mercado === 'ganador' && ids[id].ambito === 'FG');
  return orden.flatMap(({ fuente, id }) => {
    const bets = bookmakers.find((b) => b.id === id)?.bets; if (!bets) return []; const ofertas = ofertasApi(bets.flatMap((b) => (b.values || []).map((v) => ({ mercado: `${b.id}:${b.name}`, seleccion: v.value, cuota: v.odd, indice: 0 }))), ids);
    if (!ofertas.some((o) => o.mercado === 'handicap' && o.ambito === 'FG')) {
      const de = (n) => (bets.find((b) => b.id === Number(n))?.values ?? []).map((v) => ({ v: String(v.value), o: Number(v.odd) })); const gana = Object.fromEntries(de(GANA).map((x) => [x.v.toLowerCase(), x.o])); const h = gana.home && gana.away ? handicapPrincipal(de(HCP), gana) : null;
      if (h && deMedio(h)) for (const [k, lado] of [[0, 'Home'], [1, 'Away']]) { const x = de(HCP).filter((y) => y.v.startsWith(`${lado} `) && Math.abs(Number(y.v.split(' ')[1])) === Math.abs(h)); if (x.length === 1) ofertas.push({ mercado: 'handicap', ambito: 'FG', k, lado: 'over', linea: k ? -h : h, cuota: x[0].o, fila: {} }); }
    }
    return [{ fuente, ofertas: ofertas.map(({ fila, ...o }) => o) }];
  });
}

// Lo que da DraftKings en ESPN de un partido (ganador, hándicap y total) → las mismas ofertas. Fuera de `current`, ESPN cambia a los dos equipos de sitio.
const decimal = (a) => { const n = Number(a); return n > 0 ? 1 + n / 100 : n < 0 ? 1 - 100 / n : null; };
export function ofertasEquipoEspn(x) {
  const r = []; const poner = (o) => { const cuota = Math.round(o.cuota * 1000) / 1000; if (cuota > 1) r.push({ ambito: 'FG', ...o, cuota }); };
  for (const [k, e] of [[0, x.homeTeamOdds], [1, x.awayTeamOdds]]) { const c = e?.current; if (!c) continue; poner({ mercado: 'ganador', k, lado: 'favorito', linea: null, cuota: Number(c.moneyLine?.decimal) }); const linea = Number(c.pointSpread?.american); if (deMedio(linea)) poner({ mercado: 'handicap', k, lado: 'over', linea, cuota: Number(c.spread?.decimal) }); }
  if (deMedio(Number(x.overUnder))) for (const [lado, a] of [['over', x.overOdds], ['under', x.underOdds]]) poner({ mercado: 'total_partido', k: null, lado, linea: Number(x.overUnder), cuota: decimal(a) }); return r;
}

// La cuota de una línea fija (equipos-calculo.mjs) del equipo k (0 local, 1 visitante): la de la primera casa que da esa misma línea, pague lo que pague. casas: [{ fuente, ofertas }] en orden. null si no la tiene ninguna.
export function ofertaDe(casas, { mercado, ambito, lado, linea }, k) {
  const de = mercado === 'total_partido' ? null : k;
  for (const { fuente, ofertas } of casas) { const oferta = ofertas.find((o) => o.mercado === mercado && o.ambito === ambito && o.k === de && o.lado === lado && o.linea === linea); if (oferta) return { fuente, oferta }; }
  return null;
}

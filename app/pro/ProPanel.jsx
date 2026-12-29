'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MERCADOS as MERCADOS_FUT, ORDEN_MERCADOS, nombreMercadoFutbol, traducirSeleccion } from '../../apps/pro-worker/src/futbol-mercados.mjs';
import { DEPORTES_ESPN } from '../../apps/pro-worker/src/espn-deportes.mjs';
import { afinidad, textoRol } from '../../apps/pro-worker/src/roles-texto.mjs';
import { barraEncuentro, dibujarBarra } from './avance';
import { DEPORTES } from './deportes';
import { horaServidor, juntar, minutoSegundo, ponerHora } from './directo';
import { AMBITO_TXT, BALONCESTO, CASA, HANDICAP_FUT, MERCADOS, binarios, hora, lineaEncuentro, metaJugador, nombreMercado, normalizarPick, parteNba, porJugador, pct, pestanaDe, signo, textoLinea, textoMarcha, textoMarchaEquipo, textoMarchaFutbol, textoOU, textoRachas, tituloEnc, tituloEncuentro } from './textos';
import { titulos, texto } from './fonts';
import Encabezado from './Encabezado';
import Sumar from './Sumar';
import Ventanas, { Estrella } from './Ventanas';
import { usePro } from './contexto';
import './pro.css';

// Pestañas por partes de la NBA, y las mitades de NCAAB.
const PARTES_NBA = [['q1', '1º cuarto'], ['q2', '2º cuarto'], ['q3', '3º cuarto'], ['q4', '4º cuarto'], ['h1', '1ª mitad'], ['h2', '2ª mitad']];
const NOMBRE_PARTE = Object.fromEntries(PARTES_NBA);
const PARTES_HOCKEY = [['p1', '1º periodo'], ['p2', '2º periodo'], ['p3', '3º periodo']];
const PARTES_BEISBOL = [['e1', '1ª entrada'], ['e3', 'Primeras 3'], ['e5', 'Primeras 5'], ['e7', 'Primeras 7']];
const PARTES = { nba: PARTES_NBA, ncaab: PARTES_NBA.slice(-2), nfl: PARTES_NBA, ncaaf: PARTES_NBA, nhl: PARTES_HOCKEY, ncaah: PARTES_HOCKEY, mlb: PARTES_BEISBOL, ncaabe: PARTES_BEISBOL };
const FOTO = (id, deporte) => `https://a.espncdn.com/i/headshots/${{ ncaab: 'mens-college-basketball', ncaaf: 'college-football' }[deporte] ?? deporte}/players/full/${id}.png`;
// Periodos de cada deporte: cuántos tiene un partido normal y cómo se llama cada uno, también los añadidos.
const PERIODOS = {
  nba: { base: 4, nombre: (n) => (n <= 4 ? `C${n}` : `P${n - 4}`) }, ncaab: { base: 2, nombre: (n) => (n <= 2 ? `M${n}` : `P${n - 2}`) },
  nfl: { base: 4, nombre: (n) => (n <= 4 ? `C${n}` : `P${n - 4}`) }, ncaaf: { base: 4, nombre: (n) => (n <= 4 ? `C${n}` : `P${n - 4}`) },
  nhl: { base: 3, nombre: (n) => (n <= 3 ? `P${n}` : n === 4 ? 'PR' : 'PEN') }, ncaah: { base: 3, nombre: (n) => (n <= 3 ? `P${n}` : n === 4 ? 'PR' : 'PEN') }, mlb: { base: 9, nombre: (n) => `${n}` }, ncaabe: { base: 9, nombre: (n) => `${n}` },
};
const estadistica = (m, j) => {
  if (j.pts === null || j.pts === undefined) return null;
  const f = {
    pts: j.pts, reb: j.reb, ast: j.ast, tpm: j.tpm, pra: j.pts + j.reb + j.ast,
    pr: j.pts + j.reb, pa: j.pts + j.ast, ar: j.ast + j.reb, stl: j.stl, blk: j.blk, sb: j.stl + j.blk,
    ...Object.fromEntries(['pts', 'reb', 'ast'].flatMap((e) => { const c = [1, 2, 3, 4].map((n) => j[`q${n}_${e}`]); return [...c.map((v, i) => [`q${i + 1}${e}`, v]), [`h1${e}`, c[0] + c[1]], [`h2${e}`, c[2] + c[3]]]; })),
    dd: [j.pts, j.reb, j.ast, j.stl, j.blk].filter((x) => x >= 10).length,
    td: [j.pts, j.reb, j.ast, j.stl, j.blk].filter((x) => x >= 10).length,
  };
  return f[m];
};

const sumaDia = (fecha, d) => {
  const f = new Date(`${fecha}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + d);
  return f.toISOString().slice(0, 10);
};
const iniciales = (n) => n.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

function luminancia(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const colorEquipo = (c, alt) => (c && luminancia(c) > 0.07 ? c : alt && luminancia(alt) > 0.07 ? alt : '#2b4a8f');

function Foto({ id, nombre, chica, deporte = 'nba' }) {
  const [fallo, setFallo] = useState(false);
  if (fallo) return <span className={`pro-av ini${chica ? ' sm' : ''}`}>{iniciales(nombre)}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={`pro-av${chica ? ' sm' : ''}`} src={FOTO(id, deporte)} alt={nombre} loading="lazy" onError={() => setFallo(true)} />;
}

function Escudo({ logo, abr }) {
  const [fallo, setFallo] = useState(false);
  if (!logo || fallo) return <span className="ab">{abr}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo} alt={abr} onError={() => setFallo(true)} />;
}

function Resumen({ filas, nombre = (m) => MERCADOS[m] }) {
  const total = filas.find((f) => f.mercado === null);
  const tasa = (f) => (f.aciertos + f.fallos ? f.aciertos / (f.aciertos + f.fallos) : null);
  // De mayor a menor acierto; a igual acierto, el que más picks tiene. Los que aún no tienen ninguno resuelto, al final.
  const porMercado = filas.filter((f) => f.mercado !== null).sort((a, b) => (tasa(b) ?? -1) - (tasa(a) ?? -1) || (b.aciertos + b.fallos) - (a.aciertos + a.fallos));
  if (!total) return <div className="pro-vacio">Todavía no hay picks.</div>;
  const t = tasa(total);
  return (
    <div className="pro-res">
      <div className="pro-aro">
        <div className="pro-aro-c" style={{ '--p': t === null ? 0 : Math.round(t * 100) }}>
          <div>{t === null ? '—' : pct(t)}</div>
        </div>
        <p>
          <b>Acierto total</b><br />
          {total.aciertos} ✓ · {total.fallos} ✗<br />
          {total.anuladas} anuladas · {total.pendientes} pendientes
        </p>
      </div>
      <div className="pro-mercs">
        {porMercado.map((f) => {
          const r = tasa(f);
          return (
            <div className="pro-merc" key={f.mercado}>
              <small>{nombre(f.mercado)}</small>
              <div><strong>{r === null ? '—' : pct(r)}</strong><em>{f.aciertos}/{f.aciertos + f.fallos}</em></div>
              <div className="pro-barra"><i style={{ width: `${r === null ? 0 : r * 100}%` }} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Cuartos({ partido, cuartos, deporte }) {
  const de = (eq) => cuartos.filter((c) => c.partido_id === partido.id && c.equipo_id === eq);
  const v = de(partido.visitante_id);
  const l = de(partido.local_id);
  const { base, nombre } = PERIODOS[deporte];
  const n = Math.max(base, v.length, l.length);
  const cab = Array.from({ length: n }, (_, i) => nombre(i + 1));
  return (
    <div className="pro-cuartos" style={{ '--n': n }}>
      <span className="h" />{cab.map((c) => <span className="h" key={c}>{c}</span>)}<span className="h">TOT</span>
      <b>{partido.visitante_abr}</b>{cab.map((c, i) => <span key={c}>{v[i]?.puntos ?? '·'}</span>)}<span className="t">{partido.puntos_visitante ?? '·'}</span>
      <b>{partido.local_abr}</b>{cab.map((c, i) => <span key={c}>{l[i]?.puntos ?? '·'}</span>)}<span className="t">{partido.puntos_local ?? '·'}</span>
    </div>
  );
}

// Resultado de un pick terminado; mientras no lo está no se pone nada: el estado del partido ya sale en su tarjeta.
const Marca = ({ estado }) => (estado === 'activa' ? null : <span className={`pro-res-m ${estado}`}>{estado === 'acierto' ? '✓' : estado === 'fallo' ? '✗' : 'Anulada'}</span>);
const Flecha = () => <svg className="pro-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;

// La barra de debajo de cada pick (avance.js): lo que lleva en la etiqueta, la meta marcada a la derecha, y toda en verde cuando se cumple.
const empezado = (partido) => partido.estado === 'en_juego' || partido.estado === 'final';
const Barra = ({ ancho, texto, marca, clase }) => (
  <div className={`pro-bar ${clase}`} role="img" aria-label={`Lleva ${texto}${marca === null ? '' : ` de ${marca}`}`}>
    <i style={{ width: `${ancho}%` }} />{marca !== null && <em>{marca}</em>}<b style={{ left: `${ancho}%`, transform: `translate(-${ancho}%, -50%)` }}>{texto}</b>
  </div>
);

// Un pick o una U, entero en una sola línea: "102+ P. 87% H. 10.6 ✅24/29 1.10"; una línea, con sus rachas y, en pequeño debajo, su promedio: "25.5+ ✅12 ❌7 🛡️2/7 1.36". La cuota, solo si la hay; si no es de Bet365, con el nombre de la casa.
function Fila({ linea, marcha = null, ou = null, nombre = null, p, holgura = null, cumplidos = null, de, rachas = null, cuota = null, casa, barra = null, children }) {
  return (
    <><div className="pro-fila-p">
      <b className="l pro-num">{linea}{marcha && <>{marcha.distancia && <small className={marcha.sentido > 0 ? 'sube' : marcha.sentido < 0 ? 'baja' : ''}>{marcha.distancia}</small>}{ou && <small className="ou">{ou}</small>}<small className="camino">{marcha.camino}</small></>}</b>{nombre && <span className="n">{nombre}</span>}{p !== null && <span className="p">P. {pct(p)}</span>}
      {holgura !== null && <span className="h">H. {holgura.toFixed(1)}</span>}
      {cumplidos !== null && <span className="c">✅{cumplidos}/{de}</span>}
      {rachas && <span className="c">{rachas}</span>}
      {cuota !== null && <span className="q">{cuota.toFixed(2)}{casa && casa !== 'bet365' && <small>{CASA[casa]}</small>}</span>}
      <span className="pro-acc">{children}</span>
    </div>{barra && <Barra {...barra} />}</>
  );
}

// Lo que se ha cerrado a mano (jugadores y mercados). Todo empieza abierto.
function usePlegado() {
  const [cerrados, setCerrados] = useState(() => new Set());
  const alternar = (k) => setCerrados((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return { abierto: (k) => !cerrados.has(k), alternar };
}
// Un mercado con su título y todos sus picks debajo.
function Grupo({ titulo, nota, clave, plegado, children }) {
  const abierto = plegado.abierto(clave);
  return (
    <div className={`pro-grupo${abierto ? ' abierto' : ''}`}>
      <button type="button" className="pro-grupo-t" onClick={() => plegado.alternar(clave)} aria-expanded={abierto}><b>{titulo}</b>{nota && <span className="pro-u-real">{nota}</span>}<Flecha /></button>
      {abierto && children}
    </div>
  );
}
// Tarjeta de un jugador: "Ausar Thompson - Rebotes", "Ivan Toney - Gol". Se cierra entera para pasar al siguiente.
function TarjetaJugador({ foto, nombre, rol, nota, clave, plegado, children }) {
  const abierto = plegado.abierto(clave);
  return (
    <div className={`pro-pick${abierto ? ' abierto' : ''}`}>
      <button type="button" className="pro-jug" onClick={() => plegado.alternar(clave)} aria-expanded={abierto}>
        {foto}<div><strong>{nombre}{rol && <em> - {rol}</em>}</strong>{nota && <small>{nota}</small>}</div><Flecha />
      </button>
      {abierto && children}
    </div>
  );
}
// Debajo del nombre: "15 líneas - 24 minutos PP", los minutos que juega por partido. Donde no se publican los minutos, solo las líneas.
function lineasYMinutos(n, minutos) {
  const m = minutos == null ? null : Math.round(minutos);
  return [n > 0 && `${n} ${n === 1 ? 'línea' : 'líneas'}`, m !== null && `${m} ${m === 1 ? 'minuto' : 'minutos'} PP`].filter(Boolean).join(' - ') || null;
}
const prob = (r) => r.fija ? 1 : r.probabilidad ?? r.frecuencia ?? 0;
// Primero las estrellas, después los titulares habituales y luego los suplentes; en cada grupo, antes el que más rinde (roles.mjs).
const ordenJugadores = (a, b) => (a.nivel ?? 4) - (b.nivel ?? 4) || (b.peso ?? 0) - (a.peso ?? 0) || a.nombre.localeCompare(b.nombre, 'es');
// Mercados de un jugador en orden: primero el de su fuerte, después los que lo incluyen y luego los demás; dentro de cada parte, de lo que más cumple a lo que menos (las líneas fijas, en cuántos partidos de la temporada; lo demás, su probabilidad).
const rinde = (r) => (r.fija ? r.cumplidos / r.partidos_previos : prob(r));
const PUESTO = Object.fromEntries(Object.keys(MERCADOS).map((m, i) => [m, i]));
const ordenMercados = (deporte, rol, grupos) => grupos.sort((a, b) => afinidad(deporte, rol, a.mercado) - afinidad(deporte, rol, b.mercado) || b.prob - a.prob || (PUESTO[a.mercado] ?? 0) - (PUESTO[b.mercado] ?? 0) || String(a.mercado).localeCompare(String(b.mercado)));

// Robos, tapones y robos + tapones van juntos en el mismo apartado, cada uno con su nombre al lado de la línea.
const DEFENSA = { stl: 'Robos', blk: 'Tapones', sb: 'Robos + tapones' };
const apartado = (r) => (r.fija && DEFENSA[r.mercado] ? 'sb' : r.mercado);
const conNombre = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function Picks({ recs, partido, vacio, deporte = 'nba', menos = [] }) {
  const plegado = usePlegado();
  const BINARIOS = binarios(deporte);
  const jugadores = useMemo(() => {
    const m = new Map(); const de = (r) => m.get(r.jugador_id) || m.set(r.jugador_id, { id: r.jugador_id, nombre: r.jugador, rol: r.rol, posicion: r.posicion, nivel: r.nivel, peso: r.peso, minutos: r.minutos, lineas: [], u: new Map() }).get(r.jugador_id);
    for (const r of recs) de(r).lineas.push(r);
    if (BALONCESTO.has(deporte)) for (const u of menos) { const j = de(u); (j.u.get(u.mercado) || j.u.set(u.mercado, []).get(u.mercado)).push(u); }
    for (const j of m.values()) {
      j.grupos = ordenMercados(deporte, j.rol, [...new Set([...j.lineas.map(apartado), ...j.u.keys()])].map((mercado) => {
        const suyas = j.lineas.filter((r) => apartado(r) === mercado); const us = j.u.get(mercado);
        return { mercado, suyas, us, prob: Math.max(...(suyas.length ? suyas : us).map(rinde)) };
      }));
    }
    return [...m.values()].sort(ordenJugadores);
  }, [recs, menos, deporte]);
  if (!jugadores.length) return <div className="pro-vacio">{vacio}</div>;
  // Lo que lleva un jugador en un mercado; null si no se sabe (en fútbol americano, el pase más largo hasta que termina) y 0 si aún no ha hecho nada.
  const lleva = (r) => (DEPORTES_ESPN[deporte] ? (r.sin_dato ? null : r.real ?? 0) : (BINARIOS[r.mercado] ? null : r.valor_real) ?? estadistica(r.mercado, r) ?? 0);
  const barra = (r, d) => (empezado(partido) ? dibujarBarra(d, r.estado) : null);
  // Primero todos los overs y después todas las U, cada uno en su línea y de mayor a menor probabilidad.
  const filas = ({ mercado, suyas, us = [] }) => {
    const H = (x) => (BINARIOS[mercado] ? null : x); const orden = (l) => [...l].sort((a, b) => prob(b) - prob(a) || PUESTO[a.mercado] - PUESTO[b.mercado]);
    return [...orden(suyas).map((r) => (
      <Fila key={r.id} linea={BINARIOS[mercado] ? 'Sí' : textoLinea(r, deporte)} marcha={r.fija ? textoMarcha(r, deporte) : null} ou={textoOU(r)} nombre={r.fija ? DEFENSA[r.mercado] : null} p={r.fija ? null : prob(r)} holgura={r.esperado == null ? null : H(r.esperado - r.escalon + 0.5)} cumplidos={r.fija ? null : r.cumplidos} de={r.partidos_previos} rachas={r.fija ? textoRachas(r) : null} cuota={r.cuota} barra={barra(r, { modo: 'mas', valor: lleva(r), meta: BINARIOS[r.mercado] ?? metaJugador(r, deporte) })}>
        <Marca estado={r.estado} /><Sumar pick={normalizarPick(deporte, 'recomendaciones', r)} partido={partido} />
      </Fila>
    )), ...orden(us).map((u) => (
      <Fila key={`u${u.linea}`} linea={`U ${u.linea}`} p={u.probabilidad} holgura={u.esperado == null ? null : H(u.linea - u.esperado)} cumplidos={u.cumplidos ?? null} de={u.partidos_previos} barra={barra(u, { modo: 'menos', valor: u.real ?? 0, meta: Number(u.linea) })}><Marca estado={u.estado} /></Fila>
    ))];
  };
  // Lo que lleva o hizo en ese mercado, al lado del título.
  const nota = ({ mercado, suyas, us }) => {
    if (suyas.some((r) => r.fija && DEFENSA[r.mercado])) {
      const x = suyas[0]; if (partido.estado === 'programado' || x.stl == null) return null;
      return `${partido.estado === 'final' ? 'Hizo' : 'Lleva'} ${conNombre(x.stl, 'robo', 'robos')} y ${conNombre(x.blk, 'tapón', 'tapones')}`;
    }
    const r = suyas[0]; const real = !r ? us[0].real : DEPORTES_ESPN[deporte] ? r.real : BINARIOS[mercado] ? estadistica(mercado, r) : (r.valor_real ?? estadistica(mercado, r));
    if (real === null || real === undefined || partido.estado === 'programado') return null;
    return `${partido.estado === 'final' ? 'Hizo' : 'Lleva'} ${real}${BINARIOS[mercado] ? ` ${real === 1 ? 'categoría' : 'categorías'} con 10+` : ''}`;
  };
  const motivo = ({ suyas, us }) => (suyas.find((r) => r.motivo) ?? us?.find((u) => u.motivo))?.motivo;
  return (
    <div className="pro-picks">
      {jugadores.map((j) => (
        <TarjetaJugador key={j.id} clave={`j${j.id}`} plegado={plegado} foto={<Foto id={j.id} nombre={j.nombre} deporte={deporte} />} nombre={j.nombre} rol={textoRol(deporte, j.rol)}
          nota={lineasYMinutos(j.lineas.length, j.minutos)}>
          {j.grupos.map((g) => (
            <Grupo key={g.mercado} clave={`${j.id}:${g.mercado}`} plegado={plegado} titulo={nombreMercado(g.mercado, deporte)} nota={nota(g)}>
              {filas(g)}{motivo(g) && <p className="pro-motivo">{motivo(g)}</p>}
            </Grupo>
          ))}
        </TarjetaJugador>
      ))}
    </div>
  );
}

// Versión gratis: del resto de picks del partido solo se sabe su porcentaje.
function Cerrados({ lista }) {
  const { abrirPlanes } = usePro(); if (!lista.length) return null;
  return (
    <div className="pro-cerrados">
      {lista.map((b, i) => <button type="button" key={i} onClick={abrirPlanes} aria-label={`Pick de la versión completa${b.porcentaje == null ? '' : `, ${pct(b.porcentaje)}`}`}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>{b.porcentaje != null && <b>{pct(b.porcentaje)}</b>}<span>Ver</span></button>)}
    </div>
  );
}

// Puntos (o goles, o carreras) reales de un equipo en una parte: FG todo el partido con la prórroga; las demás, sin ella.
const PERIODOS_DE = { H1: [1, 2], H2: [3, 4], Q1: [1], Q2: [2], Q3: [3], Q4: [4], P1: [1], P2: [2], P3: [3], E1: [1], E3: [1, 2, 3], E5: [1, 2, 3, 4, 5], E7: [1, 2, 3, 4, 5, 6, 7] };
function puntosEnc(cuartos, partidoId, equipoId, ambito, mitades = false) {
  const filas = cuartos.filter((c) => c.partido_id === partidoId && c.equipo_id === equipoId); const suyos = mitades ? { H1: [1], H2: [2] }[ambito] : PERIODOS_DE[ambito];
  const cuentan = filas.filter((c) => !suyos || suyos.includes(c.periodo));
  return cuentan.length ? cuentan.reduce((s, c) => s + c.puntos, 0) : null;
}

// Picks de equipo y partido: una tarjeta por equipo, con sus mercados y los del partido, y otra de los dos equipos (solo en los picks anteriores a las líneas fijas, que son todas de un equipo). Cada mercado lleva su título y debajo sus líneas, una por fila.
const ORDEN_ENC = ['total_equipo', 'total_partido', 'ambos', 'handicap', 'ganador'];
function Encuentro({ recs, partido, cuartos, vacio, deporte, mitades = false }) {
  const plegado = usePlegado();
  if (!recs.length) return <div className="pro-vacio">{vacio}</div>;
  const fin = partido.estado === 'final'; const { ambito } = recs[0];
  const [pV, pL] = [partido.visitante_id, partido.local_id].map((id) => puntosEnc(cuartos, partido.id, id, ambito, mitades)); const hay = pV !== null && pL !== null;
  const de = (m, id) => recs.filter((r) => r.mercado === m && r.equipo_id === id).sort((a, b) => (a.lado === 'over' ? 0 : 1) - (b.lado === 'over' ? 0 : 1) || a.linea - b.linea);
  const filas = (m, lista, valor) => lista.map((r) => {
    const linea = Number(r.linea); const ok = valor === null ? null : m === 'ganador' ? valor > 0 : m === 'handicap' ? valor + linea > 0 : r.lado === 'over' ? valor > linea : valor < linea;
    const holgura = r.esperado == null ? null : m === 'handicap' ? r.esperado + linea : r.lado === 'over' ? r.esperado - linea : linea - r.esperado;
    return (
      <Fila key={r.id} linea={lineaEncuentro(r)} marcha={r.fija ? textoMarchaEquipo(r) : null} ou={textoOU(r)} p={r.fija ? null : r.probabilidad} holgura={holgura} cumplidos={r.fija ? null : r.cumplidos} de={r.partidos_previos} rachas={r.fija ? textoRachas(r) : null} cuota={r.cuota} casa={r.casa} barra={empezado(partido) ? dibujarBarra(barraEncuentro(r, valor, deporte), r.estado) : null}>
        {r.estado !== 'activa' ? <Marca estado={r.estado} /> : partido.estado === 'en_juego' && ok !== null && <span className="pro-res-m activa">{ok ? 'Va bien' : 'Va mal'}</span>}
        <Sumar pick={normalizarPick(deporte, 'encuentro', r)} partido={partido} />
      </Fila>
    );
  });
  const equipos = [[partido.visitante_id, partido.visitante_abr, partido.visitante, partido.visitante_logo, pV, pL], [partido.local_id, partido.local_abr, partido.local, partido.local_logo, pL, pV]].map(([id, abr, nombre, logo, own, otro]) => ({
    id, abr, nombre, logo, grupos: ORDEN_ENC.map((m) => ({ m, lista: [...de(m, id), ...(m === 'total_partido' ? de(m, null) : [])], valor: m === 'total_equipo' ? own : !hay ? null : m === 'total_partido' ? own + otro : m === 'ambos' ? Math.min(own, otro) : own - otro })).filter((g) => g.lista.length),
  })).filter((t) => t.grupos.length);
  const ambos = de('ambos', null); const minimo = hay ? Math.min(pV, pL) : null;
  return (
    <div className="pro-picks">
      {equipos.map((t) => (
        <div className="pro-pick" key={t.id}>
          <div className="pro-jug"><span className="pro-eq-m"><Escudo logo={t.logo} abr={t.abr} /></span><div><strong>{t.nombre}</strong></div></div>
          {t.grupos.map(({ m, lista, valor }) => (
            <Grupo key={m} clave={`${t.id}:${m}`} plegado={plegado} titulo={`${tituloEnc(m, deporte)}${AMBITO_TXT[ambito]}`} nota={valor === null ? null : m === 'handicap' || m === 'ganador' ? `Margen ${signo(valor)}` : m === 'ambos' ? `El que menos: ${valor}` : `${fin ? 'Hizo' : 'Lleva'} ${valor}`}>{filas(m, lista, valor)}</Grupo>
          ))}
        </div>
      ))}
      {ambos.length > 0 && <div className="pro-pick"><Grupo clave="ambos" plegado={plegado} titulo={`${tituloEnc('ambos', deporte)}${AMBITO_TXT[ambito]}`} nota={minimo === null ? null : `El que menos: ${minimo}`}>{filas('ambos', ambos, minimo)}</Grupo></div>}
    </div>
  );
}

function CajaEquipo({ nombre, logo, jugadores, deporte }) {
  if (!jugadores.length) return null;
  const espn = DEPORTES_ESPN[deporte];
  if (espn) {
    return (
      <div>
        <h4>{/* eslint-disable-next-line @next/next/no-img-element */}{logo && <img src={logo} alt="" />}{nombre}</h4>
        <div className="pro-fila e7 cab"><span /><span className="n">Jugador</span>{espn.columnas.map(([h]) => <span key={h}>{h}</span>)}</div>
        {jugadores.map((j) => (
          <div className="pro-fila e7" key={j.jugador_id}>
            <Foto id={j.jugador_id} nombre={j.jugador} chica deporte={deporte} />
            <span className="n">{j.jugador}{j.titular && <small>T</small>}</span>
            {j.columnas.map((v, i) => <span key={espn.columnas[i][0]}>{v ?? '·'}</span>)}
          </div>
        ))}
      </div>
    );
  }
  const maxPts = Math.max(...jugadores.map((j) => (j.jugo ? j.pts : 0)));
  return (
    <div>
      <h4>{/* eslint-disable-next-line @next/next/no-img-element */}{logo && <img src={logo} alt="" />}{nombre}</h4>
      <div className="pro-fila cab"><span /><span className="n">Jugador</span>{['MIN', 'PTS', 'REB', 'AST', 'ROB', 'TAP', '3PM'].map((h) => <span key={h}>{h}</span>)}</div>
      {jugadores.map((j) => (
        <div className={`pro-fila${j.jugo ? '' : ' no'}`} key={j.jugador_id}>
          <Foto id={j.jugador_id} nombre={j.jugador} chica deporte={deporte} />
          <span className="n">{j.jugador}{j.titular && <small>T</small>}</span>
          {j.jugo ? (
            <>
              <span>{j.minutos}</span>
              <span className={j.pts === maxPts && maxPts > 0 ? 'dest' : ''}>{j.pts}</span>
              <span>{j.reb}</span><span>{j.ast}</span><span>{j.stl}</span><span>{j.blk}</span><span>{j.tpm}</span>
            </>
          ) : <span className="x">No juega</span>}
        </div>
      ))}
    </div>
  );
}

// Pestañas de una tarjeta: al pulsar una (aunque sea la actual) o deslizar a los lados, la pestaña queda desde su primera opción.
// orden: pestañas visibles de izquierda a derecha, [vista, sub]. ir(vista, sub) cambia a una.
function usePestanas(orden, vista, sub, setVista, setSub) {
  const ref = useRef(null);
  const toque = useRef(null);
  const [cambio, setCambio] = useState(0);
  // Al cambiar de pestaña después de haber bajado, la nueva empieza por su principio.
  useLayoutEffect(() => {
    const t = cambio && ref.current?.closest('.pro-juego'); if (!t) return;
    const bajado = parseFloat(getComputedStyle(t).scrollMarginTop) - t.getBoundingClientRect().top; if (bajado > 0) window.scrollBy({ top: -bajado, behavior: 'instant' });
  }, [cambio]);
  const ir = (v, s) => { setVista(v); if (s) setSub(s); setCambio((n) => n + 1); };
  const onTouchStart = (e) => { toque.current = e.touches.length === 1 && !e.target.closest('.pro-tabs-mas') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; };
  const onTouchEnd = (e) => {
    const t = toque.current; toque.current = null;
    if (!t) return;
    const dx = e.changedTouches[0].clientX - t.x; const dy = e.changedTouches[0].clientY - t.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return; // desplazamiento vertical o toque
    const i = orden.findIndex(([v, s]) => v === vista && (!s || s === sub));
    const destino = orden[i + (dx < 0 ? 1 : -1)];
    if (i >= 0 && destino) ir(...destino);
  };
  return { ir, det: { ref, onTouchStart, onTouchEnd } };
}

// Un partido abierto se queda en pequeño (equipos, marcador y cómo va) y clavado arriba, con las pestañas clavadas debajo, hasta que se vuelve a tocar. Mientras, debajo solo está lo suyo: lo demás de la página no se muestra (pro.css).
// Lo que ocupan las pestañas, para dejarles su hueco.
const medirPestanas = (el) => {
  if (!el) return undefined;
  const raiz = el.closest('.pro'); const poner = () => raiz.style.setProperty('--alto-pest', `${el.offsetHeight}px`); poner();
  const ro = new ResizeObserver(poner); ro.observe(el); return () => ro.disconnect();
};
function TarjetaFija({ izq, der, centro, estado, vivo, alternar }) {
  const lado = (e) => <span className="pro-fija-eq"><Escudo logo={e.logo} abr={e.abr} /><b>{e.nombre}</b></span>;
  return (
    <div className="pro-fija">
      <button type="button" onClick={alternar} aria-expanded aria-label="Cerrar partido">{lado(izq)}<span className="pro-fija-c"><strong className="pro-num">{centro}</strong><small className={vivo ? 'vivo' : ''}>{estado}</small></span>{lado(der)}</button>
    </div>
  );
}
// Posición y balance de un equipo: "5-26 · 15º Este".
const Tabla = ({ t }) => (t ? <small className="pro-tabla">{t.balance}{t.puesto ? ` · ${t.puesto}º${t.grupo ? ` ${t.grupo}` : ''}` : ''}</small> : null);
// Hándicap principal de la casa, del lado del favorito: cuanto más grande, menos parejo se espera el partido.
function HandicapCasa({ p, local, visitante }) {
  if (p.handicap === null || p.handicap === undefined) return null;
  return <div className="pro-hcp">Hándicap <b>{p.handicap === 0 ? '0 · Parejo' : p.handicap < 0 ? `${local} ${p.handicap}` : `${visitante} ${-p.handicap}`}</b><span>{CASA[p.handicap_casa] ?? p.handicap_casa}</span></div>;
}

// Lo que se pide al abrir un partido (api/pro/menos) y con cada actualización: las U y, en NCAAB y fútbol, todos sus picks. null mientras llega; fallo si no ha podido.
const CON_DETALLE = new Set(['nba', 'ncaab', 'futbol']); const SIN_PICKS = { menos: [], recomendaciones: [], recomendacionesJugador: [], encuentro: [], bloqueados: [] };
function useDetalle(deporte, id, abierto, version) {
  const [detalle, setDetalle] = useState(null); const pide = useRef(null);
  // En directo cambia cada poco: si llega otro cambio con una petición en marcha, se pide otra vez al acabar en lugar de cortarla.
  useEffect(() => {
    if (!abierto || !CON_DETALLE.has(deporte)) return undefined;
    const corte = new AbortController(); let ocupado = false; let otra = false;
    pide.current = async () => {
      if (ocupado) { otra = true; return; } ocupado = true;
      do {
        otra = false;
        try { const r = await fetch(`/api/pro/menos?partido=${id}${deporte === 'nba' ? '' : `&deporte=${deporte}`}`, { cache: 'no-store', signal: corte.signal }); if (!r.ok) throw new Error(); const d = await r.json(); if (!corte.signal.aborted) setDetalle(d); }
        catch { if (!corte.signal.aborted) setDetalle((d) => d ?? { ...SIN_PICKS, fallo: true }); }
      } while (otra && !corte.signal.aborted);
      ocupado = false;
    };
    return () => { corte.abort(); pide.current = null; };
  }, [abierto, deporte, id]);
  useEffect(() => { pide.current?.(); }, [abierto, deporte, id, version]);
  return detalle;
}
// El reloj de un partido de fútbol, corriendo con segundos. Sin la hora de empezar a contar, el minuto que da la fuente.
function Reloj({ partido: p }) {
  const [ahora, setAhora] = useState(horaServidor);
  useEffect(() => { let t; const toca = () => { const h = horaServidor(); setAhora(h); t = setTimeout(toca, 1000 - ((h - new Date(p.reloj_cero).getTime()) % 1000 + 1000) % 1000 + 5); }; toca(); return () => clearTimeout(t); }, [p.reloj_cero]);
  return minutoSegundo(p.reloj_cero, ahora);
}

function Juego({ partido: p, datos, abierto, alternar }) {
  const [vista, setVista] = useState('picks');
  const [sub, setSub] = useState('jugadores');
  const conteo = datos.conteo?.find((c) => c.partido_id === p.id); // NCAAB: los picks de cada partido llegan al abrirlo
  const detalle = useDetalle(datos.deporte ?? 'nba', p.id, abierto, p.version ?? datos.generado);
  const de = datos.conteo ? detalle ?? SIN_PICKS : datos;
  const recs = de.recomendaciones.filter((r) => r.partido_id === p.id);
  const enc = (de.encuentro || []).filter((r) => r.partido_id === p.id);
  const cerrados = de.bloqueados.filter((b) => b.partido_id === p.id);
  const todas = [...recs, ...enc]; const cuantos = datos.conteo ? conteo?.picks ?? 0 : todas.length + cerrados.length;
  const [bien, mal] = datos.conteo ? [conteo?.aciertos ?? 0, conteo?.fallos ?? 0] : ['acierto', 'fallo'].map((x) => todas.filter((r) => r.estado === x).length);
  const caja = datos.jugadores.filter((j) => j.partido_id === p.id);
  const deporte = datos.deporte ?? 'nba';
  const mitades = deporte === 'ncaab'; const partes = PARTES[deporte] ?? [];
  const espn = DEPORTES_ESPN[deporte]; // los jugadores solo tienen líneas del partido entero; los equipos, también de cada parte
  const { base, nombre: nombrePeriodo } = PERIODOS[deporte];
  const nCuartos = new Set(datos.cuartos.filter((c) => c.partido_id === p.id).map((c) => c.periodo)).size;
  const vivo = p.estado === 'en_juego';
  const fin = p.estado === 'final';
  const gV = fin && p.puntos_visitante > p.puntos_local;
  const gL = fin && p.puntos_local > p.puntos_visitante;
  const estilo = { '--c1': colorEquipo(p.visitante_color, p.visitante_color_alt), '--c2': colorEquipo(p.local_color, p.local_color_alt) };
  const etiqueta = vivo ? (PARTES[deporte] === PARTES_BEISBOL ? `${p.periodo ?? 1}ª entrada` : `${p.periodo ? nombrePeriodo(p.periodo) : '·'} · ${p.reloj ?? ''}`) : fin ? (nCuartos > base ? (PARTES[deporte] === PARTES_BEISBOL ? `Final / ${nCuartos}` : 'Final / prórroga') : 'Final') : p.estado === 'aplazado' ? 'Aplazado' : `${hora(p.inicio)} · España`;
  const hayJ = !espn?.sinJugadores; const hayE = partes.length > 0; const conSubDe = (v) => hayE && hayJ && v !== 'caja' && (!espn || v === 'picks'); const conSub = conSubDe(vista);
  const enJugadores = conSub ? sub === 'jugadores' : !hayE;
  const aqui = ([v, s]) => v === vista && s === (enJugadores ? 'jugadores' : 'encuentro');
  const cerradosAqui = cerrados.filter((b) => aqui([b.vista, b.sub])); const abiertosAqui = recs.some((r) => aqui(pestanaDe(deporte, 'recomendaciones', r))) || enc.some((r) => aqui(pestanaDe(deporte, 'encuentro', r)));
  const { ir, det } = usePestanas([...['picks', ...partes.map(([v]) => v)].flatMap((v) => (conSubDe(v) ? [[v, 'jugadores'], [v, 'encuentro']] : [[v]])), ['caja']], vista, sub, setVista, setSub);
  const menos = detalle?.menos;
  const menosAqui = useMemo(() => (menos ?? []).filter((u) => parteNba(u.mercado) === vista), [menos, vista]);
  // Con muchas pestañas la fila se desliza: la elegida queda siempre a la vista.
  const refTabs = useRef(null);
  useLayoutEffect(() => { const c = refTabs.current; const t = c?.querySelector('.on'); if (t && c.scrollWidth > c.clientWidth) c.scrollTo({ left: t.offsetLeft - (c.clientWidth - t.offsetWidth) / 2, behavior: 'smooth' }); }, [vista, abierto]);
  return (
    <article id={`pro-juego-${p.id}`} className={`pro-juego${abierto ? ' abierto' : ''}`} style={estilo}>
      {abierto && <TarjetaFija izq={{ logo: p.visitante_logo, abr: p.visitante_abr, nombre: p.visitante_abr }} der={{ logo: p.local_logo, abr: p.local_abr, nombre: p.local_abr }}
        centro={p.estado === 'programado' || p.estado === 'aplazado' ? 'VS' : `${p.puntos_visitante ?? 0} – ${p.puntos_local ?? 0}`} estado={etiqueta} vivo={vivo} alternar={alternar} />}
      <div className="pro-cab">
        <span className={`pro-pill${vivo ? ' vivo' : fin ? ' fin' : ''}`}>{vivo ? 'En vivo' : etiqueta}</span>
        {vivo && <span className="pro-prog">{etiqueta}</span>}
        <Estrella deporte={deporte} partido={p} />
      </div>
      <button type="button" className="pro-marcador" onClick={alternar} aria-expanded={abierto}>
        <div className="pro-eq"><Escudo logo={p.visitante_logo} abr={p.visitante_abr} /><strong>{p.visitante_abr}</strong><small>{p.visitante}</small><Tabla t={p.visitante_tabla} /></div>
        <div className="pro-pts">
          {p.estado === 'programado' || p.estado === 'aplazado'
            ? <span className="pro-prog" style={{ fontSize: 40 }}>VS</span>
            : <><span className={fin && !gV ? 'perd' : ''}>{p.puntos_visitante ?? 0}</span><i>–</i><span className={fin && !gL ? 'perd' : ''}>{p.puntos_local ?? 0}</span></>}
        </div>
        <div className="pro-eq"><Escudo logo={p.local_logo} abr={p.local_abr} /><strong>{p.local_abr}</strong><small>{p.local}</small><Tabla t={p.local_tabla} /></div>
      </button>
      <HandicapCasa p={p} local={p.local_abr} visitante={p.visitante_abr} />
      {p.estado !== 'programado' && p.estado !== 'aplazado' && <Cuartos partido={p} cuartos={datos.cuartos} deporte={deporte} />}
      <button type="button" className="pro-pie" onClick={alternar} style={{ width: '100%' }}>
        <span>{cuantos === 0 ? 'Sin picks' : `${cuantos} ${cuantos === 1 ? 'pick' : 'picks'}`}{fin && cuantos > 0 ? ` · ${bien} ✓ · ${mal} ✗` : ''}</span>
        <span className="go">{abierto ? 'Cerrar' : 'Ver detalle'}
          <svg className="pro-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>
      {abierto && (
        <div className="pro-det" {...det}>
          <div className="pro-pest" ref={medirPestanas}>
          <div className={`pro-tabs${partes.length > 2 ? ' pro-tabs-mas' : ''}`} ref={refTabs}>
            <button type="button" className={`pro-tab${vista === 'picks' ? ' on' : ''}`} onClick={() => ir('picks')}>Total</button>
            {partes.map(([v, n]) => <button type="button" key={v} className={`pro-tab${vista === v ? ' on' : ''}`} onClick={() => ir(v)}>{n}</button>)}
            <button type="button" className={`pro-tab${vista === 'caja' ? ' on' : ''}`} onClick={() => ir('caja')}>Stats</button>
          </div>
          {conSub && (
            <div className="pro-tabs pro-subtabs">
              <button type="button" className={`pro-tab${sub === 'jugadores' ? ' on' : ''}`} onClick={() => ir(vista, 'jugadores')}>Jugadores</button>
              <button type="button" className={`pro-tab${sub === 'encuentro' ? ' on' : ''}`} onClick={() => ir(vista, 'encuentro')}>Encuentro</button>
            </div>
          )}
          </div>
          {vista === 'caja'
            ? (caja.length
              ? (
                <div className="pro-caja">
                  <CajaEquipo nombre={p.visitante} logo={p.visitante_logo} jugadores={caja.filter((j) => j.equipo_id === p.visitante_id)} deporte={deporte} />
                  <CajaEquipo nombre={p.local} logo={p.local_logo} jugadores={caja.filter((j) => j.equipo_id === p.local_id)} deporte={deporte} />
                </div>
              )
              : <div className="pro-vacio">Las estadísticas aparecen cuando empieza el partido.</div>)
            : datos.conteo && !detalle ? <div className="pro-esq" />
            : detalle?.fallo ? <div className="pro-vacio">No se han podido cargar los picks. Se vuelve a intentar solo.</div>
            : cerradosAqui.length && !abiertosAqui ? null
            : enJugadores
              ? (vista === 'picks'
                ? <Picks recs={recs.filter((r) => !BALONCESTO.has(deporte) || parteNba(r.mercado) === 'picks')} partido={p} vacio="Este partido no tiene picks de jugadores." deporte={deporte} menos={menosAqui} />
                : <Picks recs={recs.filter((r) => parteNba(r.mercado) === vista)} partido={p} vacio={`Este partido no tiene picks de jugadores en ${NOMBRE_PARTE[vista]}.`} deporte={deporte} menos={menosAqui} />)
              : <Encuentro recs={enc.filter((r) => r.ambito === (vista === 'picks' ? 'FG' : vista.toUpperCase()))} partido={p} cuartos={datos.cuartos} mitades={mitades} deporte={deporte}
                  vacio="Este partido no tiene picks del encuentro en esta pestaña." />}
          <Cerrados lista={cerradosAqui} />
        </div>
      )}
    </article>
  );
}

const ESTADO_FUT = { HT: 'Descanso', ET: 'Prórroga', BT: 'Descanso prórroga', P: 'Penaltis', INT: 'Interrumpido', SUSP: 'Suspendido', PST: 'Aplazado', CANC: 'Cancelado', ABD: 'Abandonado', AWD: 'Adjudicado', WO: 'Walkover' };
const GRUPO_FUT = { liga: 'Ligas', copa: 'Copas', club_int: 'Clubes internacionales', seleccion: 'Selecciones', femenino: 'Fútbol femenino', seleccion_f: 'Selecciones femeninas' };

function BarraFut({ etiqueta, a, b, pctje }) {
  if (a === null && b === null) return null;
  const x = a ?? 0; const y = b ?? 0; const t = x + y;
  return (
    <div className="pro-fut-b">
      <span>{pctje ? `${x}%` : x}</span><small>{etiqueta}</small><span>{pctje ? `${y}%` : y}</span>
      <div className="pro-fut-barra"><i style={{ width: `${t ? (x / t) * 100 : 50}%` }} /></div>
    </div>
  );
}

// Encuentro de fútbol, igual que en los demás deportes: una tarjeta por equipo con sus mercados y los del partido. En los picks anteriores a las líneas fijas, otra con lo que es de los dos (ambos marcan).
const DEL_LOCAL = new Set([16, 57, 82, 167]); const DEL_VISITANTE = new Set([17, 58, 83, 168]); const DE_LOS_DOS = new Set([8, 34, 35, 24, 49]);
const TITULO_FUT = { 14: 'Marca el primero', 15: 'Marca el último', 55: 'Más córners que el rival', 176: 'Más tiros a puerta que el rival', 340: 'Más tiros que el rival', 250: 'Recibe la primera tarjeta', 24: 'Gana y ambos marcan', 49: 'Más de 2.5 goles y ambos marcan', 16: 'Goles del equipo', 17: 'Goles del equipo', 57: 'Córners del equipo', 58: 'Córners del equipo', 82: 'Tarjetas del equipo', 83: 'Tarjetas del equipo', 167: 'Fueras de juego del equipo', 168: 'Fueras de juego del equipo',
  5: 'Goles del partido', 6: 'Goles del partido · 1ª parte', 26: 'Goles del partido · 2ª parte', 45: 'Córners del partido', 80: 'Tarjetas del partido', 87: 'Tiros a puerta del partido', 211: 'Tiros del partido', 164: 'Fueras de juego del partido' };
// De quién es un pick: 'local', 'visitante', 'dos' (los dos a la vez) o null (del partido, sale en las dos tarjetas). Las líneas fijas son siempre de un equipo.
const ladoFut = (r, partido) => (r.fija ? (r.equipo_id === partido.local_id ? 'local' : 'visitante') : DEL_LOCAL.has(r.mercado_id) ? 'local' : DEL_VISITANTE.has(r.mercado_id) ? 'visitante' : DE_LOS_DOS.has(r.mercado_id) ? 'dos' : /^Home\b/.test(r.seleccion) ? 'local' : /^Away\b/.test(r.seleccion) ? 'visitante' : null);
// "2+" ("1.5+" en las líneas fijas), "U 4.5", "+1.5", "Sí". Las líneas enteras se devuelven si salen justas: se dejan como las da la casa ("Más de 2").
function lineaFut(r, partido) {
  const ou = String(r.seleccion).match(/^(Over|Under) (\d+(?:\.\d+)?)$/); if (ou) return r.fija ? `${ou[2]}+` : ou[1] === 'Under' ? `U ${ou[2]}` : Number(ou[2]) % 1 === 0.5 ? `${Math.ceil(Number(ou[2]))}+` : `Más de ${ou[2]}`;
  if (HANDICAP_FUT.has(r.mercado_id)) return signo(r.linea ?? 0);
  return r.fija || ['Home', 'Away'].includes(r.seleccion) ? 'Sí' : traducirSeleccion(r.mercado_id, r.seleccion, partido.local, partido.visitante, r.linea);
}
// Lo que sobra entre lo que se espera y la línea.
function holguraFut(r) {
  if (r.esperado == null) return null; if (HANDICAP_FUT.has(r.mercado_id)) return r.esperado + r.linea;
  const [, lado, n] = String(r.seleccion).match(/^(Over|Under) (.+)$/) ?? []; return !lado ? null : lado === 'Over' ? r.esperado - n : n - r.esperado;
}
// Lo que lleva o hizo, al lado del título: "Hizo 3", "Margen +1"; donde no es un número, el marcador.
function notaFut(r, partido, lado) {
  const a = r.avance; if (!a || r.estado === 'anulada') return null;
  const m = String(a.real).match(/(\d+)–(\d+)$/); if (m && HANDICAP_FUT.has(r.mercado_id)) return `Margen ${signo((m[1] - m[2]) * (lado === 'local' ? 1 : -1))}`;
  return a.modo === 'mas' || a.modo === 'menos' ? `${partido.estado === 'final' ? 'Hizo' : 'Lleva'} ${a.valor}` : a.real;
}
const ComoVa = ({ r, partido }) => (r.estado !== 'activa' ? <Marca estado={r.estado} /> : partido.estado === 'en_juego' && typeof r.avance?.ok === 'boolean' && <span className="pro-res-m activa">{r.avance.ok ? 'Va bien' : 'Va mal'}</span>);

const ORDEN_FUT = [16, 17, 5, 50, 6, 72, 26, 4, 19]; const puestoFut = (id) => (ORDEN_FUT.includes(id) ? ORDEN_FUT.indexOf(id) : 100 + ORDEN_MERCADOS.indexOf(id));
function PicksFutbol({ recs, partido, ambito }) {
  const plegado = usePlegado();
  const lista = recs.filter((r) => r.ambito === ambito);
  if (!lista.length) return <div className="pro-vacio">Este partido no tiene picks{ambito === 'h1' ? ' de la 1ª parte' : ambito === 'h2' ? ' de la 2ª parte' : ''}.</div>;
  const under = (r) => (/^Under /.test(r.seleccion) ? 1 : 0);
  const grupos = (suyos, lado) => [...new Set(suyos.map((r) => r.mercado_id))].sort((a, b) => puestoFut(a) - puestoFut(b)).map((id) => {
    const filas = suyos.filter((r) => r.mercado_id === id).sort((a, b) => under(a) - under(b) || b.probabilidad - a.probabilidad);
    return (
      <Grupo key={id} clave={`${lado}:${id}`} plegado={plegado} titulo={TITULO_FUT[id] ?? MERCADOS_FUT[id]?.nombre ?? id} nota={notaFut(filas.find((r) => r.estado !== 'anulada') ?? filas[0], partido, lado)}>
        {filas.map((r) => (
          <Fila key={r.id} linea={lineaFut(r, partido)} marcha={r.fija ? textoMarchaFutbol(r) : null} p={r.fija ? null : r.probabilidad} holgura={holguraFut(r)} cumplidos={r.cumplidos_de ? r.cumplidos : null} de={r.cumplidos_de} rachas={r.fija ? textoRachas(r) : null} barra={empezado(partido) ? dibujarBarra(r.barra ?? { modo: 'bin', valor: null }, r.estado) : null}>
            <ComoVa r={r} partido={partido} /><Sumar pick={normalizarPick('futbol', 'recomendaciones', r, partido)} partido={partido} />
          </Fila>
        ))}
      </Grupo>
    );
  });
  const dos = lista.filter((r) => ladoFut(r, partido) === 'dos');
  return (
    <div className="pro-picks">
      {['local', 'visitante'].map((lado) => {
        const suyos = lista.filter((r) => [lado, null].includes(ladoFut(r, partido)));
        return suyos.length > 0 && (
          <div className="pro-pick" key={lado}>
            <div className="pro-jug"><span className="pro-eq-m"><Escudo logo={partido[`${lado}_logo`]} abr={partido[lado].slice(0, 3).toUpperCase()} /></span><div><strong>{partido[lado]}</strong></div></div>
            {grupos(suyos, lado)}
          </div>
        );
      })}
      {dos.length > 0 && <div className="pro-pick">{grupos(dos, 'dos')}</div>}
    </div>
  );
}

// Mercados de jugador con línea (tiros, entradas, faltas y paradas); los demás son de sí o no.
const CON_NUMERO = new Set([240, 241, 213, 266, 267]);
function PicksJugadoresFut({ recs, partido }) {
  const plegado = usePlegado();
  if (!recs.length) return <div className="pro-vacio">Este partido no tiene picks de jugadores.</div>;
  const por = new Map();
  for (const r of recs) (por.get(r.jugador_id) || por.set(r.jugador_id, []).get(r.jugador_id)).push(r);
  const jugadores = [...por.values()].sort(([a], [b]) => ordenJugadores({ ...a, nombre: a.jugador }, { ...b, nombre: b.jugador }));
  return (
    <div className="pro-picks">
      {jugadores.map((lista) => {
        const j = lista[0]; const grupos = ordenMercados('futbol', j.rol, [...new Set(lista.map((r) => r.mercado_id))].map((mercado) => { const suyas = lista.filter((r) => r.mercado_id === mercado).sort((a, b) => b.frecuencia - a.frecuencia); return { mercado, suyas, prob: rinde(suyas[0]) }; }));
        return (
          <TarjetaJugador key={j.jugador_id} clave={`j${j.jugador_id}`} plegado={plegado} nombre={j.jugador} rol={textoRol('futbol', j.rol)} nota={lineasYMinutos(lista.length, j.minutos)}
            // eslint-disable-next-line @next/next/no-img-element
            foto={<img className="pro-av" src={j.jugador_id > 1e9 ? `https://a.espncdn.com/i/headshots/soccer/players/full/${j.jugador_id - 1e9}.png` : `https://media.api-sports.io/football/players/${j.jugador_id}.png`} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />}>
            {grupos.map((g) => (
              <Grupo key={g.mercado} clave={`${j.jugador_id}:${g.mercado}`} plegado={plegado} titulo={nombreMercadoFutbol(g.mercado)} nota={notaFut(g.suyas[0], partido)}>
                {g.suyas.map((r) => (
                  <Fila key={r.id} linea={CON_NUMERO.has(r.mercado_id) ? `${r.linea}+` : 'Sí'} marcha={r.fija ? textoMarchaFutbol(r) : null} p={r.fija ? null : r.frecuencia} holgura={r.esperado == null ? null : r.esperado - r.linea + 0.5} cumplidos={r.fija ? null : r.cumplidos} de={r.partidos_previos} rachas={r.fija ? textoRachas(r) : null} barra={empezado(partido) ? dibujarBarra({ modo: 'mas', valor: r.avance?.valor ?? 0, meta: Number(r.linea) }, r.estado) : null}>
                    <ComoVa r={r} partido={partido} /><Sumar pick={normalizarPick('futbol', 'recomendacionesJugador', r)} partido={partido} />
                  </Fila>
                ))}
              </Grupo>
            ))}
          </TarjetaJugador>
        );
      })}
    </div>
  );
}

function JuegoFutbol({ partido: p, datos, abierto, alternar }) {
  const [vista, setVista] = useState('picks');
  const [sub, setSub] = useState('jugadores');
  const vivo = p.estado === 'en_juego';
  const fin = p.estado === 'final';
  const est = datos.estadisticas.filter((e) => e.partido_id === p.id);
  const eL = est.find((e) => e.equipo_id === p.local_id);
  const eV = est.find((e) => e.equipo_id === p.visitante_id);
  const jug = datos.jugadores.filter((j) => j.partido_id === p.id);
  const detalle = useDetalle('futbol', p.id, abierto, p.version ?? datos.generado); const de = detalle ?? SIN_PICKS; // los picks de cada partido llegan al abrirlo
  const recs = de.recomendaciones; const recsJ = de.recomendacionesJugador; const cerrados = de.bloqueados; const { picks: cuantos, aciertos: bien, fallos: mal } = datos.conteo.find((c) => c.partido_id === p.id) ?? { picks: 0, aciertos: 0, fallos: 0 };
  // Las sub-pestañas solo aparecen si hay picks de jugadores y de encuentro a la vez; si no, se muestra lo que haya sin separar.
  const hayJ = recsJ.length > 0 || cerrados.some((b) => b.sub === 'jugadores');
  const hayAmbas = hayJ && (recs.some((r) => r.ambito === 'total') || cerrados.some((b) => b.vista === 'picks' && b.sub === 'encuentro'));
  const subVisible = hayAmbas ? sub : hayJ ? 'jugadores' : 'encuentro';
  const aqui = ([v, s]) => v === vista && s === (vista === 'picks' ? subVisible : 'encuentro');
  const cerradosAqui = cerrados.filter((b) => aqui([b.vista, b.sub])); const abiertosAqui = recs.some((r) => aqui(pestanaDe('futbol', 'recomendaciones', r))) || recsJ.some((r) => aqui(pestanaDe('futbol', 'recomendacionesJugador', r)));
  const etiqueta = vivo ? (p.reloj_cero ? <Reloj partido={p} /> : ESTADO_FUT[p.estado_api] ?? `${p.minuto ?? ''}'`) : fin ? (p.estado_api === 'AET' ? 'Final / prórroga' : p.estado_api === 'PEN' ? 'Final / penaltis' : 'Final')
    : p.estado === 'aplazado' ? (ESTADO_FUT[p.estado_api] ?? 'Aplazado') : `${hora(p.inicio)} · España`;
  const sinMarcador = p.estado === 'programado' || p.estado === 'aplazado';
  const gL = fin && p.goles_local > p.goles_visitante; const gV = fin && p.goles_visitante > p.goles_local;
  const { ir, det } = usePestanas([...(hayAmbas ? [['picks', 'jugadores'], ['picks', 'encuentro']] : [['picks']]), ['h1'], ['h2'], ['caja']], vista, sub, setVista, setSub);
  return (
    <article id={`pro-juego-${p.id}`} className={`pro-juego${abierto ? ' abierto' : ''}`} style={{ '--c1': '#27324a', '--c2': '#27324a' }}>
      {abierto && <TarjetaFija izq={{ logo: p.local_logo, abr: p.local.slice(0, 3).toUpperCase(), nombre: p.local }} der={{ logo: p.visitante_logo, abr: p.visitante.slice(0, 3).toUpperCase(), nombre: p.visitante }}
        centro={sinMarcador ? 'VS' : `${p.goles_local ?? 0} – ${p.goles_visitante ?? 0}`} estado={etiqueta} vivo={vivo} alternar={alternar} />}
      <div className="pro-cab">
        <span className={`pro-pill${vivo ? ' vivo' : fin ? ' fin' : ''}`}>{vivo ? 'En vivo' : etiqueta}</span>
        <span className="pro-fut-ccomp">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.competicion_logo && <img src={p.competicion_logo} alt="" />}{p.competicion}
        </span>
        <Estrella deporte="futbol" partido={p} />
      </div>
      <button type="button" className="pro-marcador" onClick={alternar} aria-expanded={abierto}>
        <div className="pro-eq"><Escudo logo={p.local_logo} abr={p.local.slice(0, 3).toUpperCase()} /><strong>{p.local}</strong><Tabla t={p.local_tabla} /></div>
        <div className="pro-centro">
          {vivo && <span className="pro-prog pro-minuto">{etiqueta}</span>}
          <div className="pro-pts">
            {sinMarcador
              ? <span className="pro-prog" style={{ fontSize: 40 }}>VS</span>
              : <><span className={fin && !gL ? 'perd' : ''}>{p.goles_local ?? 0}</span><i>–</i><span className={fin && !gV ? 'perd' : ''}>{p.goles_visitante ?? 0}</span></>}
          </div>
        </div>
        <div className="pro-eq"><Escudo logo={p.visitante_logo} abr={p.visitante.slice(0, 3).toUpperCase()} /><strong>{p.visitante}</strong><Tabla t={p.visitante_tabla} /></div>
      </button>
      {!sinMarcador && p.ht_local !== null && (
        <div className="pro-fut-ht">Descanso {p.ht_local}–{p.ht_visitante}{p.pen_local !== null ? ` · Penaltis ${p.pen_local}–${p.pen_visitante}` : ''}</div>
      )}
      <button type="button" className="pro-pie" onClick={alternar} style={{ width: '100%' }}>
        <span>{cuantos === 0 ? 'Sin picks' : `${cuantos} ${cuantos === 1 ? 'pick' : 'picks'}`}{fin && cuantos > 0 ? ` · ${bien} ✓ · ${mal} ✗` : ''}</span>
        <span className="go">{abierto ? 'Cerrar' : 'Ver detalle'}
          <svg className="pro-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>
      {abierto && (
        <div className="pro-det" {...det}>
          <div className="pro-pest" ref={medirPestanas}>
          <div className="pro-tabs">
            <button type="button" className={`pro-tab${vista === 'picks' ? ' on' : ''}`} onClick={() => ir('picks')}>Total</button>
            <button type="button" className={`pro-tab${vista === 'h1' ? ' on' : ''}`} onClick={() => ir('h1')}>1ª parte</button>
            <button type="button" className={`pro-tab${vista === 'h2' ? ' on' : ''}`} onClick={() => ir('h2')}>2ª parte</button>
            <button type="button" className={`pro-tab${vista === 'caja' ? ' on' : ''}`} onClick={() => ir('caja')}>Stats</button>
          </div>
          {vista === 'picks' && hayAmbas && (
            <div className="pro-tabs pro-subtabs">
              <button type="button" className={`pro-tab${sub === 'jugadores' ? ' on' : ''}`} onClick={() => ir(vista, 'jugadores')}>Jugadores</button>
              <button type="button" className={`pro-tab${sub === 'encuentro' ? ' on' : ''}`} onClick={() => ir(vista, 'encuentro')}>Encuentro</button>
            </div>
          )}
          </div>
          {vista !== 'caja' && !detalle ? <div className="pro-esq" />
            : vista !== 'caja' && detalle.fallo ? <div className="pro-vacio">No se han podido cargar los picks. Se vuelve a intentar solo.</div>
            : cerradosAqui.length > 0 && !abiertosAqui ? null : vista === 'picks' && subVisible === 'jugadores'
            ? <PicksJugadoresFut recs={recsJ} partido={p} />
            : vista !== 'caja'
            ? <PicksFutbol recs={recs} partido={p} ambito={vista === 'picks' ? 'total' : vista} />
            : (eL || eV || jug.length)
              ? (
                <div>
                  {(eL || eV) && (
                    <div className="pro-fut-stats">
                      <div className="pro-fut-eq"><b>{p.local}</b><b>{p.visitante}</b></div>
                      <BarraFut etiqueta="Posesión" a={eL?.posesion ?? null} b={eV?.posesion ?? null} pctje />
                      <BarraFut etiqueta="Tiros" a={eL?.tiros ?? null} b={eV?.tiros ?? null} />
                      <BarraFut etiqueta="Tiros a puerta" a={eL?.tiros_puerta ?? null} b={eV?.tiros_puerta ?? null} />
                      <BarraFut etiqueta="Córners" a={eL?.corners ?? null} b={eV?.corners ?? null} />
                      <BarraFut etiqueta="Faltas" a={eL?.faltas ?? null} b={eV?.faltas ?? null} />
                      <BarraFut etiqueta="Amarillas" a={eL?.amarillas ?? null} b={eV?.amarillas ?? null} />
                      <BarraFut etiqueta="Rojas" a={eL?.rojas ?? null} b={eV?.rojas ?? null} />
                      <BarraFut etiqueta="Fueras de juego" a={eL?.fueras_juego ?? null} b={eV?.fueras_juego ?? null} />
                      <BarraFut etiqueta="Paradas" a={eL?.paradas ?? null} b={eV?.paradas ?? null} />
                    </div>
                  )}
                  {jug.length > 0 && (
                    <div className="pro-caja">
                      {[[p.local, p.local_id], [p.visitante, p.visitante_id]].map(([nombre, id]) => (
                        <div key={id}>
                          <h4>{nombre}</h4>
                          <div className="pro-fila f5 cab"><span /><span className="n">Jugador</span>{['MIN', 'G', 'A', 'TIR', 'PUE'].map((h) => <span key={h}>{h}</span>)}</div>
                          {jug.filter((j) => j.equipo_id === id).map((j) => (
                            <div className="pro-fila f5" key={j.jugador_id}>
                              <span className="pro-av ini sm">{iniciales(j.jugador)}</span>
                              <span className="n">{j.jugador}{j.titular && <small>T</small>}</span>
                              <span>{j.minutos}</span><span className={j.goles > 0 ? 'dest' : ''}>{j.goles ?? 0}</span><span>{j.asistencias ?? 0}</span><span>{j.tiros ?? 0}</span><span>{j.tiros_puerta ?? 0}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
              : <div className="pro-vacio">Las estadísticas aparecen cuando termina el partido.</div>}
          <Cerrados lista={cerradosAqui} />
        </div>
      )}
    </article>
  );
}

// Lista de tarjetas con una sola abierta a la vez y flechas laterales para pasar a la anterior o a la siguiente.
function ListaJuegos({ partidos, datos, Tarjeta, objetivo, onObjetivo }) {
  const [abierta, setAbierta] = useState(null);
  const mover = useRef(null); // tarjeta que debe quedar arriba al terminar el cambio
  const i = partidos.findIndex((p) => p.id === abierta);
  useLayoutEffect(() => {
    if (mover.current === null) return;
    document.getElementById(`pro-juego-${mover.current}`)?.scrollIntoView({ block: 'start' });
    mover.current = null;
  }, [abierta]);
  useEffect(() => {
    if (objetivo === null || !partidos.some((p) => p.id === objetivo)) return;
    if (abierta === objetivo) document.getElementById(`pro-juego-${objetivo}`)?.scrollIntoView({ block: 'start' }); else { mover.current = objetivo; setAbierta(objetivo); }
    onObjetivo();
  }, [objetivo, partidos, abierta, onObjetivo]);
  const alternar = (id) => {
    if (abierta === id) { mover.current = id; setAbierta(null); return; }
    mover.current = id; setAbierta(id); // siempre se abre desde arriba
  };
  // En la primera hacia arriba y en la última hacia abajo solo se colapsa la abierta.
  const ir = (d) => {
    const destino = partidos[i + d];
    mover.current = destino ? destino.id : abierta;
    setAbierta(destino ? destino.id : null);
  };
  return (
    <>
      <div className="pro-juegos">{partidos.map((p) => <Tarjeta key={p.id} partido={p} datos={datos} abierto={p.id === abierta} alternar={() => alternar(p.id)} />)}</div>
      {i >= 0 && (
        <div className="pro-flechas">
          <button type="button" onClick={() => ir(-1)} aria-label={i === 0 ? 'Cerrar partido' : 'Partido anterior'}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m6 15 6-6 6 6" /></svg>
          </button>
          <button type="button" onClick={() => ir(1)} aria-label={i === partidos.length - 1 ? 'Cerrar partido' : 'Partido siguiente'}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
      )}
    </>
  );
}

// Selección de ligas: base (todas o ninguna) más las que se han cambiado a mano. Así la elección sigue valiendo al cambiar de día.
const LIGAS_TODAS = { todas: true, cambios: new Set() };
const ligaElegida = (sel, id) => sel.todas !== sel.cambios.has(id);

function SelectorLigas({ partidos, seleccion, onCambio }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  const ligas = useMemo(() => {
    const m = new Map();
    for (const p of partidos) {
      const l = m.get(p.competicion_id) ?? { id: p.competicion_id, nombre: p.competicion, pais: p.pais, logo: p.competicion_logo, n: 0 };
      l.n++; m.set(p.competicion_id, l);
    }
    return [...m.values()];
  }, [partidos]);
  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e) => { if (!ref.current?.contains(e.target)) setAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('pointerdown', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);
  const elegidas = ligas.filter((l) => ligaElegida(seleccion, l.id)).length;
  const cambiar = (id) => {
    const cambios = new Set(seleccion.cambios);
    if (cambios.has(id)) cambios.delete(id); else cambios.add(id);
    onCambio({ ...seleccion, cambios });
  };
  return (
    <div className="pro-ligas" ref={ref}>
      <button type="button" className={`pro-ligas-b${abierto ? ' on' : ''}`} onClick={() => setAbierto((a) => !a)} aria-expanded={abierto} aria-haspopup="true">
        <span>Ligas</span>{elegidas < ligas.length && <b>{elegidas}</b>}
        <svg className="pro-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {abierto && (
        <div className="pro-ligas-p" role="group" aria-label="Ligas">
          <div className="pro-ligas-cab">
            <button type="button" className="pro-tab" onClick={() => onCambio(LIGAS_TODAS)}>Todos</button>
            <button type="button" className="pro-tab" onClick={() => onCambio({ todas: false, cambios: new Set() })}>Ninguno</button>
          </div>
          <div className="pro-ligas-l">
            {ligas.map((l) => {
              const on = ligaElegida(seleccion, l.id);
              return (
                <button type="button" key={l.id} className={`pro-liga${on ? ' on' : ''}`} onClick={() => cambiar(l.id)} role="checkbox" aria-checked={on}>
                  <i>{on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>}</i>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {l.logo ? <img src={l.logo} alt="" loading="lazy" /> : <span />}
                  <span className="n">{l.nombre}{l.pais && l.pais !== 'World' && <small>{l.pais}</small>}</span>
                  <em>{l.n}</em>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Todos, próximos o en vivo, en todos los deportes. Las ligas solo existen en fútbol.
function ListaPartidos({ datos, filtro, ligas, objetivo, onObjetivo }) {
  const futbol = datos.deporte === 'futbol';
  const partidos = useMemo(() => {
    const lista = datos.partidos.filter((p) => (!futbol || ligaElegida(ligas, p.competicion_id)) && (filtro === 'live' ? p.estado === 'en_juego' : filtro === 'prox' ? p.estado === 'programado' : true));
    return futbol ? lista.sort((x, y) => new Date(x.inicio) - new Date(y.inicio) || x.id - y.id) : lista;
  }, [datos.partidos, futbol, filtro, ligas]);
  if (!partidos.length) {
    const sinLigas = futbol && datos.partidos.length > 0 && !datos.partidos.some((p) => ligaElegida(ligas, p.competicion_id));
    return <div className="pro-vacio">{sinLigas ? 'No hay ligas seleccionadas.' : filtro === 'live' ? 'No hay partidos en vivo.' : filtro === 'prox' ? 'No hay próximos partidos este día.' : 'No hay partidos este día.'}</div>;
  }
  return <ListaJuegos partidos={partidos} datos={datos} Tarjeta={futbol ? JuegoFutbol : Juego} objetivo={objetivo} onObjetivo={onObjetivo} />;
}

// Los picks fallados, cada jugador (o equipo) una sola vez: en cada mercado, la línea y lo que hizo.
function NoCumplieron({ filas, deporte = 'nba', equipos = false }) {
  const BINARIOS = binarios(deporte);
  const grupos = porJugador(filas.map((f) => ({ ...f, quien: equipos ? f.equipo_abr ?? 'Partido' : f.jugador, mercado: equipos ? `${tituloEnc(f.mercado, deporte)}${AMBITO_TXT[f.ambito]}` : nombreMercado(f.mercado, deporte), estado: 'fallo',
    linea: equipos ? (f.mercado === 'ganador' ? 'Gana' : lineaEncuentro(f)) : BINARIOS[f.mercado] ? 'Sí' : textoLinea(f, deporte), real: !equipos && BINARIOS[f.mercado] ? 'No' : f.valor_real })), (f) => (equipos ? f.equipo_id ?? 0 : f.jugador_id));
  return (
    <section className="pro-sec">
      <h2 className="pro-h2">{equipos ? 'Picks que no cumplieron' : 'Jugadores que no cumplieron'}</h2>
      {!grupos.length ? <div className="pro-vacio">Todavía no hay picks fallados.</div> : (
        <ul className="pro-rj">
          {grupos.map((g) => (
            <li key={g.clave}>
              <div className="q">{!equipos && <Foto id={g.jugador_id} nombre={g.quien} deporte={deporte} chica />}<strong>{g.quien}</strong></div>
              {g.mercados.map((m) => <div className="m" key={m.mercado}><span>{m.mercado}</span><div>{m.picks.map((f) => <b key={f.id} className="fallo" title={`${f.visitante_abr} @ ${f.local_abr} · ${new Date(f.inicio).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', timeZone: 'America/New_York' })}`}>{f.linea} → {f.real}</b>)}</div></div>)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ProPanel() {
  const [fecha, setFecha] = useState(null);
  const [recibidos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  // El deporte va en la dirección (/futbol): al refrescar o volver atrás se queda en el mismo. La raíz es NBA.
  const slug = usePathname().split('/')[1];
  const deporte = DEPORTES.some((d) => d.id === slug) ? slug : 'nba';
  const enPantalla = useRef(deporte);
  useEffect(() => { enPantalla.current = deporte; }, [deporte]);
  const datos = recibidos && (recibidos.deporte ?? 'nba') === deporte ? recibidos : null;
  const [filtro, setFiltro] = useState('todos');
  const [ligas, setLigas] = useState(LIGAS_TODAS);
  // Enlaces a un partido (?fecha=…&partido=…) del buscador, los favoritos y los avisos: se abre su tarjeta y la dirección queda limpia.
  const [objetivo, setObjetivo] = useState(null);
  const limpiarObjetivo = useCallback(() => setObjetivo(null), []);
  const parametros = useSearchParams(); const router = useRouter();
  const abrirPartido = useCallback((id) => { setFiltro('todos'); setLigas(LIGAS_TODAS); setObjetivo(id); }, []);
  useEffect(() => {
    const f = parametros.get('fecha'); const p = Number(parametros.get('partido')); if (!f && !p) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(f ?? '')) setFecha(f);
    if (p) abrirPartido(p);
    router.replace(window.location.pathname, { scroll: false });
  }, [parametros, router, abrirPartido]);
  // Alturas de lo que queda fijo arriba: cada bloque se fija justo debajo del anterior.
  const raiz = useRef(null);
  const medir = useCallback((variable) => (el) => {
    if (!el) return undefined;
    const ro = new ResizeObserver(() => raiz.current?.style.setProperty(variable, `${Math.floor(el.getBoundingClientRect().height)}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const refTop = useMemo(() => medir('--alto-top'), [medir]);
  const refCab = useMemo(() => medir('--alto-cab'), [medir]);
  const actual = DEPORTES.find((d) => d.id === deporte);

  const conDatos = deporte === 'nba' || deporte === 'ncaab' || deporte === 'futbol' || !!DEPORTES_ESPN[deporte];
  const pedido = useRef(0); // solo vale la respuesta de la última petición
  const cambian = useRef(new Set()); const alDia = useRef(new Map()); // partidos que han cambiado y están por pedir, y cuándo se puso al día cada uno
  const cargar = useCallback(async () => {
    if (!conDatos) return;
    const mio = ++pedido.current; const sale = Date.now();
    try {
      const params = new URLSearchParams({ sinCuota: '1' });
      if (fecha) params.set('fecha', fecha);
      if (deporte !== 'nba') params.set('deporte', deporte);
      const r = await fetch(`/api/pro/datos?${params}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status === 401 ? 'Sesión no válida' : `Error ${r.status}`);
      const d = await r.json();
      if (mio !== pedido.current || (d.deporte ?? 'nba') !== enPantalla.current) return;
      ponerHora(d.generado); setDatos(d);
      setError(null);
      if (!fecha) setFecha(d.fecha);
      for (const [id, t] of alDia.current) if (t >= sale) cambian.current.add(id); // los que se pusieron al día mientras venía el día entero pueden haber llegado más viejos
      alDia.current.clear(); if (cambian.current.size) traer.current?.();
    } catch (e) { if (mio === pedido.current) setError(e.message); }
  }, [fecha, deporte, conDatos]);
  // En directo: solo los partidos que cambian. Los avisos que llegan con una petición en marcha van en la siguiente.
  const traer = useRef(null);
  useEffect(() => {
    let vale = true; let ocupado = false;
    traer.current = async () => {
      if (ocupado) return; ocupado = true;
      try {
        while (vale && cambian.current.size) {
          const ids = [...cambian.current].slice(0, 40); for (const id of ids) cambian.current.delete(id);
          const params = new URLSearchParams({ sinCuota: '1', partidos: ids.join(',') }); if (deporte !== 'nba') params.set('deporte', deporte);
          const r = await fetch(`/api/pro/datos?${params}`, { cache: 'no-store' }); if (r.status === 404) continue; if (!r.ok) throw new Error(`Error ${r.status}`); const nuevos = await r.json(); if (!vale) return;
          ponerHora(nuevos.generado); for (const p of nuevos.partidos) alDia.current.set(p.id, Date.now()); setDatos((d) => (d && (d.deporte ?? 'nba') === deporte ? juntar(d, nuevos) : d));
        }
      } catch { /* llega con la siguiente vuelta del día entero */ } finally { ocupado = false; }
    };
    return () => { vale = false; cambian.current.clear(); alDia.current.clear(); };
  }, [deporte]);

  const hayVivo = datos?.partidos.some((p) => p.estado === 'en_juego');
  // Un favorito que termina sale de la lista (el motor lo quita).
  const { favorito, cargarFavoritos } = usePro(); const favoritoAcabado = !!datos?.partidos.some((p) => p.estado === 'final' && favorito(deporte, p.id));
  useEffect(() => { if (favoritoAcabado) cargarFavoritos(); }, [favoritoAcabado, cargarFavoritos]);
  useEffect(() => { cargar(); }, [cargar]);
  // El servidor avisa de cada cambio (api/pro/directo). El día entero se carga cada minuto; si esa conexión no está abierta y hay partidos en juego, cada 10 segundos.
  const [conectado, setConectado] = useState(false); const enDia = useRef(new Set()); useEffect(() => { enDia.current = new Set(datos?.partidos.map((p) => p.id)); }, [datos]);
  useEffect(() => {
    if (!conDatos || typeof EventSource === 'undefined') return undefined;
    let es = null; let t = null; let vale = true; let cortado = false;
    const abrir = () => {
      es = new EventSource(`/api/pro/directo?deporte=${deporte}`); es.onopen = () => { setConectado(true); if (cortado) cargar(); cortado = false; };
      es.onerror = () => { setConectado(false); cortado = true; if (es.readyState === EventSource.CLOSED && vale) { clearTimeout(t); t = setTimeout(abrir, 15000); } };
      es.onmessage = ({ data }) => { if (data === 'todo') cargar(); else if (enDia.current.has(Number(data))) { cambian.current.add(Number(data)); traer.current?.(); } };
    };
    abrir(); return () => { vale = false; clearTimeout(t); es?.close(); setConectado(false); };
  }, [cargar, deporte, conDatos]);
  useEffect(() => {
    const t = setInterval(cargar, hayVivo && !conectado ? 10000 : 60000);
    return () => clearInterval(t);
  }, [cargar, hayVivo, conectado]);
  // Al volver a la pestaña o encender la pantalla, el día entero otra vez: mientras tanto el navegador puede haberlo parado todo.
  useEffect(() => { const vuelve = () => { if (document.visibilityState === 'visible') cargar(); }; document.addEventListener('visibilitychange', vuelve); return () => document.removeEventListener('visibilitychange', vuelve); }, [cargar]);

  const dias = fecha ? Array.from({ length: 9 }, (_, i) => sumaDia(fecha, i - 4)) : [];
  const etiquetaDia = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');

  return (
    <div className={`pro ${titulos.variable} ${texto.variable}`} ref={raiz}>
      <header className="pro-top" ref={refTop}>
        <div className="pro-top-in">
          <Encabezado />
          <nav className="pro-deportes" aria-label="Deporte">
            {DEPORTES.map((d) => (
              <button type="button" key={d.id} className={`pro-deporte${d.id === deporte ? ' on' : ''}`} onClick={() => { if (d.id !== deporte) { setError(null); window.history.pushState(null, '', `/${d.id}`); } }} title={d.nombre} aria-label={d.nombre} aria-pressed={d.id === deporte}>
                {d.logo
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={d.logo} alt={d.nombre} />
                  : <span>{d.nombre}</span>}
              </button>
            ))}
          </nav>
          <nav className="pro-dias" aria-label="Días">
            {dias.map((f) => (
              <button type="button" key={f} className={`pro-dia${f === fecha ? ' on' : ''}`} onClick={() => setFecha(f)}>
                <small>{etiquetaDia(f)}</small><span>{f.slice(8)}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="pro-wrap">
        {!conDatos && (
          <section className="pro-sec">
            <h2 className="pro-h2">Partidos</h2>
            <div className="pro-vacio">{actual.nombre} todavía no tiene datos.</div>
          </section>
        )}
        {conDatos && error && <p style={{ color: 'var(--mal)', marginTop: 16 }}>{error}</p>}
        {!conDatos ? null : !datos ? (
          <section className="pro-sec"><div className="pro-juegos"><div className="pro-esq" /><div className="pro-esq" /></div></section>
        ) : (
          <>
            <section className="pro-sec">
              <div className="pro-sec-cab" ref={refCab}>
                <h2 className="pro-h2">Partidos ({datos.partidos.length})</h2>
                {datos.deporte === 'futbol' && <SelectorLigas partidos={datos.partidos} seleccion={ligas} onCambio={setLigas} />}
                <div className="pro-filtros" role="group" aria-label="Filtrar partidos">
                  {[['todos', 'Todos'], ['prox', 'Prox'], ['live', 'Live']].map(([id, texto]) => (
                    <button type="button" key={id} className={`pro-tab${filtro === id ? ' on' : ''}`} onClick={() => setFiltro(id)} aria-pressed={filtro === id}>{texto}</button>
                  ))}
                </div>
              </div>
              <ListaPartidos datos={datos} filtro={filtro} ligas={ligas} objetivo={objetivo} onObjetivo={limpiarObjetivo} />
            </section>
            <section className="pro-sec">
              <h2 className="pro-h2">Rendimiento</h2>
              <Resumen filas={datos.resumen} nombre={datos.deporte === 'futbol' ? nombreMercadoFutbol : (m) => nombreMercado(m, datos.deporte)} />
            </section>
            {datos.resumenMenos?.length > 0 && (
              <section className="pro-sec">
                <h2 className="pro-h2">Rendimiento U</h2>
                <Resumen filas={datos.resumenMenos} nombre={(m) => nombreMercado(m, 'nba')} />
              </section>
            )}
            {datos.deporte === 'futbol' ? null : datos.deporte === 'ncaab' ? <><NoCumplieron filas={datos.noCumplieronJugadores} deporte="ncaab" /><NoCumplieron filas={datos.noCumplieron} deporte="ncaab" equipos /></> : <NoCumplieron filas={datos.noCumplieron} deporte={datos.deporte} />}
          </>
        )}
      </main>
      <footer className="pro-legal"><a href="/rendimiento">Rendimiento</a><a href="/terminos">Términos</a><a href="/privacidad">Privacidad</a><a href="/cookies">Cookies</a></footer>
      <Ventanas />
    </div>
  );
}

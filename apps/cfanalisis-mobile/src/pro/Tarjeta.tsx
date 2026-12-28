import { memo, useMemo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { ChevronDown, Lock } from 'lucide-react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/theme/tokens';
import { DEPORTES_ESPN } from '../shared/espn-deportes';
import { MERCADOS, MERCADOS_JUGADOR_TEXTO, ORDEN_MERCADOS, nombreMercadoFutbol, traducirSeleccion } from '../shared/futbol-mercados';
import { AMBITO_TXT, TITULO_ENC, binarios, nombreMercado, normalizarPick, pct, textoLinea, textoMarcha, textoMarchaFutbol, textoOU, textoRachas, tituloEncuentro } from '../shared/textos';
import { usePro, type Fila, type Partido, type Pick } from './contexto';
import { PERIODOS, avanceEncuentro, colorEquipo, estadistica, esEspn, etiquetaPartido, type Juego, type Vista } from './logica';
import { B, Barra, Chip, Escudo, Estrella, Foto, Marca, Pie, Sumar, T, Vacio, iniciales } from './ui';

function Fondo({ p, deporte }: { p: Partido; deporte: string }) {
  const futbol = deporte === 'futbol'; const a = futbol ? '#27324a' : colorEquipo(p.visitante_color, p.visitante_color_alt); const b = futbol ? '#27324a' : colorEquipo(p.local_color, p.local_color_alt);
  return <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none"><Defs><RadialGradient id={`a${p.id}`} cx="0%" cy="0%" rx="75%" ry="95%"><Stop offset="0" stopColor={a} stopOpacity={0.55} /><Stop offset="1" stopColor={a} stopOpacity={0} /></RadialGradient><RadialGradient id={`b${p.id}`} cx="100%" cy="0%" rx="75%" ry="95%"><Stop offset="0" stopColor={b} stopOpacity={0.55} /><Stop offset="1" stopColor={b} stopOpacity={0} /></RadialGradient></Defs><Rect width="100%" height="100%" fill={`url(#a${p.id})`} /><Rect width="100%" height="100%" fill={`url(#b${p.id})`} /></Svg>;
}
function Cuartos({ g, deporte }: { g: Juego; deporte: string }) {
  const { p } = g; const { base, nombre } = PERIODOS[deporte]; const v = g.cuartos.filter((c) => c.equipo_id === p.visitante_id); const l = g.cuartos.filter((c) => c.equipo_id === p.local_id); const n = Math.max(base, v.length, l.length); const cab = Array.from({ length: n }, (_, i) => nombre(i + 1));
  const Linea = ({ a, celdas, tot, cabeza }: { a: string; celdas: (string | number)[]; tot: string | number; cabeza?: boolean }) => <View style={{ flexDirection: 'row', alignItems: 'center' }}><T s={15} f="titulo" style={{ width: 46 }}>{a}</T>{celdas.map((x, i) => <T key={i} s={cabeza ? 10 : 12} c={cabeza ? colors.faint : colors.muted} style={e.celda}>{x}</T>)}<T s={cabeza ? 10 : 12} f="fuerte" c={cabeza ? colors.faint : colors.text} style={{ width: 38, textAlign: 'center' }}>{tot}</T></View>;
  return <View style={e.cuartos}><Linea a="" celdas={cab} tot="TOT" cabeza /><Linea a={p.visitante_abr} celdas={cab.map((_, i) => v[i]?.puntos ?? '·')} tot={p.puntos_visitante ?? '·'} /><Linea a={p.local_abr} celdas={cab.map((_, i) => l[i]?.puntos ?? '·')} tot={p.puntos_local ?? '·'} /></View>;
}

/** Cabecera de la tarjeta: marcador, periodos y cuántos picks tiene. En fútbol el local va a la izquierda; en los deportes de Estados Unidos, el visitante. */
export const Tarjeta = memo(function Tarjeta({ g, deporte, abierto, alternar }: { g: Juego; deporte: string; abierto: boolean; alternar: (id: number) => void }) {
  const { p } = g; const futbol = deporte === 'futbol'; const vivo = p.estado === 'en_juego'; const fin = p.estado === 'final'; const sinMarcador = p.estado === 'programado' || p.estado === 'aplazado'; const etiqueta = etiquetaPartido(deporte, g);
  const loc = { nombre: p.local, logo: p.local_logo, abr: futbol ? p.local.slice(0, 3).toUpperCase() : p.local_abr, n: futbol ? p.goles_local : p.puntos_local }; const vis = { nombre: p.visitante, logo: p.visitante_logo, abr: futbol ? p.visitante.slice(0, 3).toUpperCase() : p.visitante_abr, n: futbol ? p.goles_visitante : p.puntos_visitante };
  const [a, b] = futbol ? [loc, vis] : [vis, loc]; const propios = [...g.recs, ...g.enc, ...g.recsJ];
  const Equipo = ({ x }: { x: typeof a }) => <View style={e.equipo}><Escudo logo={x.logo} abr={x.abr} /><T s={futbol ? 19 : 22} f="titulo" numberOfLines={2} style={{ textAlign: 'center' }}>{futbol ? x.nombre : x.abr}</T>{!futbol && <T s={11} c={colors.muted} numberOfLines={1}>{x.nombre}</T>}</View>;
  return (
    <View style={[e.tarjeta, abierto && { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0 }]}>
      <Fondo p={p} deporte={deporte} />
      <View style={e.cab}>
        <View style={[e.pill, vivo && { backgroundColor: 'rgba(255,59,78,0.16)' }]}>{vivo && <View style={e.punto} />}<T s={11.5} f="semi" c={vivo ? '#ff8a96' : fin ? colors.text : colors.muted} style={{ textTransform: 'uppercase', letterSpacing: 0.8 }}>{vivo ? 'En vivo' : etiqueta}</T></View>
        {vivo && <T s={16} f="titulo" c={colors.accent}>{etiqueta}</T>}
        {futbol && <View style={e.comp}>{p.competicion_logo ? <Image source={{ uri: p.competicion_logo }} style={{ width: 16, height: 16 }} contentFit="contain" /> : null}<T s={11.5} c={colors.muted} numberOfLines={1} style={{ flexShrink: 1 }}>{p.competicion}</T></View>}
        <Estrella deporte={deporte} partido={p} />
      </View>
      <Pressable onPress={() => alternar(p.id)} accessibilityRole="button" accessibilityState={{ expanded: abierto }} accessibilityLabel={`${a.nombre} contra ${b.nombre}, ${etiqueta}`}>
        <View style={e.marcador}><Equipo x={a} />{sinMarcador ? <T s={40} f="titulo" c={colors.accent}>VS</T> : <View style={e.puntos}><T s={54} f="cifra" c={fin && (b.n ?? 0) > (a.n ?? 0) ? colors.faint : colors.text}>{a.n ?? 0}</T><T s={22} c={colors.faint}>–</T><T s={54} f="cifra" c={fin && (a.n ?? 0) > (b.n ?? 0) ? colors.faint : colors.text}>{b.n ?? 0}</T></View>}<Equipo x={b} /></View>
        {!sinMarcador && (futbol ? p.ht_local !== null && <T s={12} c={colors.muted} style={{ textAlign: 'center', paddingBottom: 6 }}>Descanso {p.ht_local}–{p.ht_visitante}{p.pen_local !== null ? ` · Penaltis ${p.pen_local}–${p.pen_visitante}` : ''}</T> : <Cuartos g={g} deporte={deporte} />)}
        <View style={e.abajo}><T c={colors.text} s={15}>{g.total ? `${g.total} ${g.total === 1 ? 'pick' : 'picks'}` : 'Sin picks'}{fin && propios.length ? ` · ${propios.filter((r) => r.estado === 'acierto').length} ✓ · ${propios.filter((r) => r.estado === 'fallo').length} ✗` : ''}</T><View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><T f="semi" s={15} c={colors.accent}>{abierto ? 'Cerrar' : 'Ver detalle'}</T><ChevronDown size={15} strokeWidth={3} color={colors.accent} style={abierto ? { transform: [{ rotate: '180deg' }] } : undefined} /></View></View>
      </Pressable>
    </View>
  );
});

function Linea({ r, titulo, sub, chips, pick, g, children }: { r: Fila; titulo: string; sub?: string; chips: ReactNode; pick: Pick; g: Juego; children?: ReactNode }) {
  return (
    <View style={e.linea}>
      <View style={e.lineaA}><View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 7 }}><T s={22} f="titulo">{titulo}</T>{sub ? <T s={11} f="media" c={colors.muted} style={{ textTransform: 'uppercase' }}>{sub}</T> : null}</View><Marca estado={r.estado} enJuego={g.p.estado === 'en_juego'} /><Sumar pick={pick} partido={g.p} /></View>
      <View style={e.chips}>{chips}<Chip cuota>Cuota <B c={colors.accent}>{Number(r.cuota).toFixed(2)}</B></Chip>{r.valor !== null && r.valor !== undefined && <Chip>Valor <B>{Number(r.valor).toFixed(3)}</B></Chip>}</View>
      {children}
    </View>
  );
}
const Cuenta = ({ r }: { r: Fila }) => <Chip><B>{r.cumplidos}/{r.partidos_previos}</B> · {pct(r.frecuencia)}</Chip>;
// El lado que se elige en la línea única de la casa: "O:6.5" o "U:10.5".
function OU({ r }: { r: Fila }) { const t = textoOU(r as any); return t && <Chip><B>{t}</B></Chip>; }
// Cómo va frente a su línea fija y de qué promedio viene.
function Marcha({ r, deporte }: { r: Fila; deporte: string }) { const m = textoMarcha(r as any, deporte); return m && <><Chip><B c={m.sentido > 0 ? colors.ok : m.sentido < 0 ? colors.error : colors.text}>{m.distancia}</B></Chip><OU r={r} /><Chip>{m.camino}</Chip></>; }
// Cómo va una línea fija de fútbol y sus rachas; en los demás picks, en cuántos partidos se cumple.
function ChipsFut({ r }: { r: Fila }) { if (!r.fija) return <Cuenta r={r} />; const m = textoMarchaFutbol(r as any); const t = textoRachas(r as any); return <>{m && <><Chip><B c={m.sentido > 0 ? colors.ok : m.sentido < 0 ? colors.error : colors.text}>{m.distancia}</B></Chip><Chip>{m.camino}</Chip></>}{t && <Chip>{t}</Chip>}</>; }
const Caja = ({ children }: { children: ReactNode }) => <View style={e.caja}>{children}</View>;
const agrupar = (l: Fila[], k: string) => { const m = new Map<any, Fila[]>(); for (const x of l) { const g = m.get(x[k]); if (g) g.push(x); else m.set(x[k], [x]); } return m; };

function PicksJugadores({ recs, g, deporte, vacio }: { recs: Fila[]; g: Juego; deporte: string; vacio: string }) {
  const por = useMemo(() => [...agrupar(recs, 'jugador_id').values()], [recs]); if (!por.length) return <Vacio>{vacio}</Vacio>;
  const bin = binarios(deporte) as Record<string, number>; const espn = (DEPORTES_ESPN as any)[deporte]; const verbo = g.p.estado === 'final' ? 'Hizo' : 'Lleva';
  return por.map((lineas) => (
    <Caja key={lineas[0].jugador_id}>
      <View style={e.jug}><Foto id={lineas[0].jugador_id} nombre={lineas[0].jugador} deporte={deporte} /><View style={{ flex: 1 }}><T s={15.5} f="fuerte">{lineas[0].jugador}</T><T s={11} c={colors.muted}>{lineas.length} {lineas.length === 1 ? 'línea' : 'líneas'}</T></View></View>
      {lineas.map((r) => {
        const meta = bin[r.mercado] ?? r.escalon; const real = espn ? r.real ?? null : bin[r.mercado] ? estadistica(r.mercado, r) : r.valor_real ?? estadistica(r.mercado, r);
        const clase = real === null ? '' : real >= meta ? 'ok' : '';
        return <Linea key={r.id} r={r} g={g} pick={normalizarPick(deporte, 'recomendaciones', r) as Pick} titulo={bin[r.mercado] ? (r.mercado === 'dd' ? 'DD' : 'TD') : textoLinea(r.mercado, r.escalon, deporte, r.fija)} sub={nombreMercado(r.mercado, deporte)} chips={r.fija ? <><Marcha r={r} deporte={deporte} />{textoRachas(r) && <Chip>{textoRachas(r)}</Chip>}</> : <Cuenta r={r} />}>
          {real !== null && r.estado !== 'anulada' && <><Barra ancho={meta ? (real / meta) * 100 : real ? 100 : 0} clase={clase} /><Pie a={bin[r.mercado] ? `${verbo} ${real} ${real === 1 ? 'categoría' : 'categorías'} con 10+` : `${verbo} ${real}`} b={bin[r.mercado] ? `Necesita ${meta}` : `Línea ${r.fija ? textoLinea(r.mercado, r.escalon, deporte, true).replace('+', '') : r.escalon}`} /></>}
        </Linea>;
      })}
    </Caja>
  ));
}

const ORDEN_ENC = ['ganador', 'total_equipo', 'total_partido', 'handicap'];
function Encuentro({ recs, g, deporte }: { recs: Fila[]; g: Juego; deporte: string }) {
  if (!recs.length) return <Vacio>Este partido no tiene picks del encuentro en esta pestaña.</Vacio>;
  return [...recs].sort((a, b) => ORDEN_ENC.indexOf(a.mercado) - ORDEN_ENC.indexOf(b.mercado)).map((r) => {
    const v = avanceEncuentro(r, g, deporte === 'ncaab');
    return <Caja key={r.id}><Linea r={r} g={g} pick={normalizarPick(deporte, 'encuentro', r) as Pick} titulo={tituloEncuentro(r)} sub={`${(TITULO_ENC as any)[r.mercado]}${(AMBITO_TXT as any)[r.ambito]}`} chips={<>{r.mercado === 'ganador' ? <Chip>Probabilidad de la casa <B>{pct(r.probabilidad)}</B></Chip> : <Cuenta r={r} />}<OU r={r} /></>}>{v && r.estado !== 'anulada' && <Pie a={v.real} b={`${v.meta}${g.p.estado === 'en_juego' ? (v.ok ? ' · va bien' : ' · va mal') : ''}`} />}</Linea></Caja>;
  });
}

// Barra de avance del fútbol: se llena hasta la meta y se pone verde cuando ya se cumple.
function AvanceFut({ r, enJuego }: { r: Fila; enJuego: boolean }) {
  const a = r.avance; if (!a || r.estado === 'anulada') return null; let ancho: number; let clase: '' | 'ok' | 'mal' = '';
  if (a.modo === 'bin') { if (a.ok === null) return <Pie a={a.real} />; ancho = a.ok ? 100 : 0; clase = a.ok ? 'ok' : ''; } else { ancho = (a.valor / a.objetivo) * 100; clase = a.valor >= a.objetivo ? (a.modo === 'mas' ? 'ok' : 'mal') : ''; }
  if (r.estado === 'acierto') { ancho = 100; clase = 'ok'; } else if (r.estado === 'fallo' && a.modo !== 'mas') { ancho = 100; clase = 'mal'; }
  return <><Barra ancho={ancho} clase={clase} /><Pie a={a.real} b={enJuego && a.ok !== null ? `${a.meta ? `${a.meta} · ` : ''}${a.ok ? 'va bien' : 'va mal'}` : a.meta ?? ''} /></>;
}
function PicksFutbol({ recs, g, ambito }: { recs: Fila[]; g: Juego; ambito: string }) {
  const lista = recs.filter((r) => r.ambito === ambito); if (!lista.length) return <Vacio>{`Este partido no tiene picks${ambito === 'h1' ? ' de la 1ª parte' : ambito === 'h2' ? ' de la 2ª parte' : ''}.`}</Vacio>;
  return [...agrupar(lista, 'mercado_id')].sort(([a], [b]) => ORDEN_MERCADOS.indexOf(a) - ORDEN_MERCADOS.indexOf(b)).map(([id, l]) => (
    <Caja key={id}><T s={12} f="semi" c={colors.muted} style={{ textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>{(MERCADOS as any)[id]?.nombre ?? id}</T>
      {[...l].sort((a, b) => b.probabilidad - a.probabilidad).map((r) => <Linea key={r.id} r={r} g={g} pick={normalizarPick('futbol', 'recomendaciones', r, g.p as any) as Pick} titulo={traducirSeleccion(id, r.seleccion, g.p.local, g.p.visitante, r.linea)} chips={<>{r.tipo === 'casa' || r.tipo === 'temporada' ? null : r.tipo === 'modelo' ? <Chip>Probabilidad <B>{pct(r.probabilidad)}</B></Chip> : <Cuenta r={r} />}<OU r={r} /></>}><AvanceFut r={r} enJuego={g.p.estado === 'en_juego'} /></Linea>)}
    </Caja>
  ));
}
function PicksJugadoresFut({ g }: { g: Juego }) {
  const mejor = (l: Fila[]) => Math.max(...l.map((r) => r.frecuencia)); const por = [...agrupar(g.recsJ, 'jugador_id').values()].sort((a, b) => mejor(b) - mejor(a)); if (!por.length) return <Vacio>Este partido no tiene picks de jugadores.</Vacio>;
  return por.map((l) => (
    <Caja key={l[0].jugador_id}>
      <View style={e.jug}><Foto id={l[0].jugador_id} nombre={l[0].jugador} deporte="futbol" /><View style={{ flex: 1 }}><T s={15.5} f="fuerte">{l[0].jugador}</T><T s={11} c={colors.muted}>{l[0].equipo_id === g.p.local_id ? g.p.local : g.p.visitante}</T></View></View>
      {[...l].sort((a, b) => b.cuota - a.cuota).map((r) => <Linea key={r.id} r={r} g={g} pick={normalizarPick('futbol', 'recomendacionesJugador', r) as Pick} titulo={(MERCADOS_JUGADOR_TEXTO as any)[r.mercado_id]?.(r.linea) ?? nombreMercadoFutbol(r.mercado_id)} sub={nombreMercadoFutbol(r.mercado_id)} chips={<ChipsFut r={r} />}><AvanceFut r={r} enJuego={g.p.estado === 'en_juego'} /></Linea>)}
    </Caja>
  ));
}

// Tabla de jugadores de un equipo.
function Tabla({ nombre, logo, columnas, filas, deporte }: { nombre: string; logo?: string | null; columnas: string[]; filas: { id: number; jugador: string; titular?: boolean; celdas: (string | number)[] | null; destacada?: number }[]; deporte: string }) {
  if (!filas.length) return null; const ancho = columnas.length > 6 ? 27 : 31;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>{logo ? <Image source={{ uri: logo }} style={{ width: 26, height: 26 }} contentFit="contain" /> : null}<T s={20} f="titulo" style={{ textTransform: 'uppercase' }}>{nombre}</T></View>
      <View style={[e.fila, { borderTopWidth: 0 }]}><View style={{ width: 32 }} /><T s={10} c={colors.faint} style={{ flex: 1 }}>Jugador</T>{columnas.map((c, i) => <T key={i} s={9.5} c={colors.faint} style={{ width: ancho, textAlign: 'right' }}>{c}</T>)}</View>
      {filas.map((j) => <View key={j.id} style={[e.fila, !j.celdas && { opacity: 0.45 }]}>{deporte === 'futbol' ? <View style={e.ini}><T s={12} f="titulo" c={colors.muted}>{iniciales(j.jugador)}</T></View> : <Foto id={j.id} nombre={j.jugador} deporte={deporte} chica />}<T s={12} numberOfLines={1} style={{ flex: 1 }}>{j.jugador}{j.titular ? <T s={9} f="fuerte" c={colors.accent}> T</T> : null}</T>{j.celdas ? j.celdas.map((x, i) => <T key={i} s={11.5} f={j.destacada === i ? 'fuerte' : 'normal'} c={j.destacada === i ? colors.accent : colors.textSecondary} style={{ width: ancho, textAlign: 'right' }}>{x}</T>) : <T s={11} c={colors.muted}>No juega</T>}</View>)}
    </View>
  );
}
function StatsEquipos({ g }: { g: Juego }) {
  const l = g.estadisticas.find((x) => x.equipo_id === g.p.local_id); const v = g.estadisticas.find((x) => x.equipo_id === g.p.visitante_id); if (!l && !v) return null;
  return <Caja><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}><T s={17} f="titulo" style={{ flex: 1 }}>{g.p.local}</T><T s={17} f="titulo" style={{ flex: 1, textAlign: 'right' }}>{g.p.visitante}</T></View>
    {[['posesion', 'Posesión'], ['tiros', 'Tiros'], ['tiros_puerta', 'Tiros a puerta'], ['corners', 'Córners'], ['faltas', 'Faltas'], ['amarillas', 'Amarillas'], ['rojas', 'Rojas'], ['fueras_juego', 'Fueras de juego'], ['paradas', 'Paradas']].map(([k, nombre]) => { const a = l?.[k] ?? null; const b = v?.[k] ?? null; if (a === null && b === null) return null; const x = Number(a ?? 0); const y = Number(b ?? 0); const s = k === 'posesion' ? '%' : ''; return <View key={k} style={{ marginTop: 10 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T s={13} f="fuerte">{x}{s}</T><T s={11.5} c={colors.muted}>{nombre}</T><T s={13} f="fuerte">{y}{s}</T></View><Barra ancho={x + y ? (x / (x + y)) * 100 : 50} /></View>; })}</Caja>;
}
function Stats({ g, deporte }: { g: Juego; deporte: string }) {
  const futbol = deporte === 'futbol'; const { p } = g; if (!g.jugadores.length && !g.estadisticas.length) return <Vacio>{futbol ? 'Las estadísticas aparecen cuando termina el partido.' : 'Las estadísticas aparecen cuando empieza el partido.'}</Vacio>;
  const espn = (DEPORTES_ESPN as any)[deporte]; const columnas: string[] = futbol ? ['MIN', 'G', 'A', 'TIR', 'PUE'] : espn ? espn.columnas.map(([h]: [string]) => h) : ['MIN', 'PTS', 'REB', 'AST', 'ROB', 'TAP', '3PM'];
  const equipo = (id: number) => { const l = g.jugadores.filter((j) => j.equipo_id === id); const max = Math.max(0, ...l.map((j) => (j.jugo ? j.pts : 0))); return l.map((j) => ({ id: j.jugador_id, jugador: j.jugador, titular: j.titular, destacada: futbol ? (j.goles > 0 ? 1 : undefined) : !espn && max > 0 && j.pts === max ? 1 : undefined, celdas: futbol ? [j.minutos ?? 0, j.goles ?? 0, j.asistencias ?? 0, j.tiros ?? 0, j.tiros_puerta ?? 0] : espn ? j.columnas.map((x: any) => x ?? '·') : j.jugo ? [j.minutos, j.pts, j.reb, j.ast, j.stl, j.blk, j.tpm] : null })); };
  const loc = <Tabla key="l" nombre={p.local} logo={p.local_logo} columnas={columnas} filas={equipo(p.local_id)} deporte={deporte} />; const vis = <Tabla key="v" nombre={p.visitante} logo={p.visitante_logo} columnas={columnas} filas={equipo(p.visitante_id)} deporte={deporte} />;
  return <>{futbol && <StatsEquipos g={g} />}{futbol ? [loc, vis] : [vis, loc]}</>;
}

// Versión gratis: del resto de picks del partido solo se sabe su porcentaje.
function Cerrados({ lista }: { lista: Fila[] }) {
  const { abrirPlanes } = usePro(); if (!lista.length) return null;
  return <View style={e.cerrados}>{lista.map((b, i) => <Pressable key={i} onPress={abrirPlanes} style={e.cerrado} accessibilityRole="button" accessibilityLabel={`Pick de la versión completa${b.porcentaje == null ? '' : `, ${pct(b.porcentaje)}`}`}><Lock size={14} color={colors.muted} /><T s={19} f="titulo" style={{ flex: 1 }}>{b.porcentaje == null ? '' : pct(b.porcentaje)}</T><T s={12} f="semi" c={colors.accent}>Ver</T></Pressable>)}</View>;
}

/** Contenido de la pestaña elegida de un partido abierto. */
export function Detalle({ g, deporte, vista, actual, cerrados, abiertos }: { g: Juego; deporte: string; vista: Vista['vista']; actual: string; cerrados: Fila[]; abiertos: boolean }) {
  const primero = (m: string) => deporte === 'nba' && m.startsWith('q1');
  const contenido = vista === 'caja' ? <Stats g={g} deporte={deporte} /> : cerrados.length && !abiertos ? null
    : deporte === 'futbol' ? (actual === 'jugadores' ? <PicksJugadoresFut g={g} /> : <PicksFutbol recs={g.recs} g={g} ambito={vista === 'picks' ? 'total' : vista} />)
    : actual === 'jugadores' ? <PicksJugadores recs={g.recs.filter((r) => primero(r.mercado) === (vista === 'q1'))} g={g} deporte={deporte} vacio={vista === 'q1' ? 'Este partido no tiene picks de jugadores del 1º cuarto.' : 'Este partido no tiene picks de jugadores.'} />
    : <Encuentro recs={g.enc.filter((r) => r.ambito === (vista === 'picks' ? 'FG' : vista === 'q1' ? 'Q1' : 'H1'))} g={g} deporte={deporte} />;
  return <View style={e.detalle}>{contenido}<Cerrados lista={cerrados} /></View>;
}
export { esEspn };

const e = StyleSheet.create({
  tarjeta: { overflow: 'hidden', borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  cab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 4, paddingHorizontal: 10, borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.08)' },
  punto: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.live },
  comp: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  marcador: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 10 },
  equipo: { flex: 1, alignItems: 'center', gap: 4 },
  puntos: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  cuartos: { marginHorizontal: 18, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border, gap: 2 },
  celda: { flex: 1, textAlign: 'center' },
  abajo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 },
  detalle: { gap: 10, padding: 14, paddingTop: 10, backgroundColor: '#090d16', borderWidth: 1, borderTopWidth: 0, borderColor: colors.border, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  caja: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  jug: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  linea: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingVertical: 9 },
  lineaA: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  ini: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#1d2740', alignItems: 'center', justifyContent: 'center' },
  cerrados: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cerrado: { flexGrow: 1, flexBasis: '46%', flexDirection: 'row', alignItems: 'center', gap: 8, padding: 11, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.surface },
});

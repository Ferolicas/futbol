import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Check, ChevronDown } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { colors } from '@/theme/tokens';
import { nombreMercadoFutbol } from '../shared/futbol-mercados';
import { AMBITO_TXT, TITULO_ENC, binarios, lineaEncuentro, nombreMercado, pct, porJugador, textoLinea } from '../shared/textos';
import { type Fila, type Partido } from './contexto';
import { Barra, Foto, Hoja, Pestana, T, Titulo, Vacio } from './ui';

/** Ligas elegidas: todas o ninguna, más las que se han cambiado a mano. Así la elección sigue valiendo al cambiar de día. */
export interface Ligas { todas: boolean; cambios: Set<number> }
export const LIGAS_TODAS: Ligas = { todas: true, cambios: new Set() };
export const ligaElegida = (s: Ligas, id: number) => s.todas !== s.cambios.has(id);
export function SelectorLigas({ partidos, ligas, onCambio }: { partidos: Partido[]; ligas: Ligas; onCambio: (l: Ligas) => void }) {
  const [abierto, setAbierto] = useState(false);
  const lista = useMemo(() => { const m = new Map<number, { id: number; nombre: string; pais?: string; logo?: string; n: number }>(); for (const p of partidos) { const l = m.get(p.competicion_id) ?? { id: p.competicion_id, nombre: p.competicion, pais: p.pais, logo: p.competicion_logo, n: 0 }; l.n++; m.set(p.competicion_id, l); } return [...m.values()]; }, [partidos]);
  const elegidas = lista.filter((l) => ligaElegida(ligas, l.id)).length;
  return (
    <>
      <Pressable onPress={() => setAbierto(true)} style={e.ligas} accessibilityRole="button"><T s={16} f="titulo">Ligas</T>{elegidas < lista.length && <T s={13} f="fuerte" c={colors.accent}>{elegidas}</T>}<ChevronDown size={14} strokeWidth={3} color={colors.text} /></Pressable>
      {abierto && (
        <Hoja nombre="Ligas" onCerrar={() => setAbierto(false)} llena fija>
          <View style={{ flexDirection: 'row', gap: 8 }}><Pestana texto="Todos" on={elegidas === lista.length} onPress={() => onCambio(LIGAS_TODAS)} /><Pestana texto="Ninguno" on={elegidas === 0} onPress={() => onCambio({ todas: false, cambios: new Set() })} /></View>
          <FlatList data={lista} extraData={ligas} keyExtractor={(l) => `${l.id}`} renderItem={({ item: l }) => {
            const on = ligaElegida(ligas, l.id); const cambiar = () => { const c = new Set(ligas.cambios); if (c.has(l.id)) c.delete(l.id); else c.add(l.id); onCambio({ ...ligas, cambios: c }); };
            return <Pressable onPress={cambiar} style={e.liga} accessibilityRole="checkbox" accessibilityState={{ checked: on }}><View style={[e.caja, on && { backgroundColor: colors.accent, borderColor: colors.accent }]}>{on && <Check size={13} strokeWidth={4} color="#111" />}</View>{l.logo ? <Image source={{ uri: l.logo }} style={{ width: 24, height: 24 }} contentFit="contain" /> : <View style={{ width: 24 }} />}<View style={{ flex: 1 }}><T f="semi">{l.nombre}</T>{l.pais && l.pais !== 'World' ? <T s={11} c={colors.muted}>{l.pais}</T> : null}</View><T c={colors.muted}>{l.n}</T></Pressable>;
          }} />
        </Hoja>
      )}
    </>
  );
}

/** Rendimiento del deporte: acierto total y por mercado. */
export function Resumen({ filas, deporte }: { filas: Fila[]; deporte: string }) {
  const total = filas.find((f) => f.mercado === null); const tasa = (f: Fila) => (f.aciertos + f.fallos ? f.aciertos / (f.aciertos + f.fallos) : null); if (!total) return <Vacio>Todavía no hay picks.</Vacio>;
  const t = tasa(total); const L = 2 * Math.PI * 48; const por = filas.filter((f) => f.mercado !== null).sort((a, b) => b.aciertos + b.fallos - a.aciertos - a.fallos);
  return (
    <View style={{ gap: 10 }}>
      <View style={e.aro}>
        <View style={{ width: 108, height: 108, alignItems: 'center', justifyContent: 'center' }}><Svg width={108} height={108} style={StyleSheet.absoluteFill}><Circle cx={54} cy={54} r={48} stroke="rgba(255,255,255,0.08)" strokeWidth={12} fill="none" /><Circle cx={54} cy={54} r={48} stroke={colors.ok} strokeWidth={12} fill="none" strokeDasharray={`${L * (t ?? 0)} ${L}`} transform="rotate(-90 54 54)" /></Svg><T s={30} f="cifra">{t === null ? '—' : pct(t)}</T></View>
        <View style={{ flex: 1, gap: 3 }}><T f="fuerte">Acierto total</T><T s={12.5} c={colors.muted}>{total.aciertos} ✓ · {total.fallos} ✗</T><T s={12.5} c={colors.muted}>{total.anuladas} anuladas · {total.pendientes} pendientes</T></View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {por.map((f) => { const r = tasa(f); return <View key={String(f.mercado)} style={e.merc}><T s={11} c={colors.muted} numberOfLines={2} style={{ textTransform: 'uppercase', minHeight: 28 }}>{deporte === 'futbol' ? nombreMercadoFutbol(f.mercado) : nombreMercado(f.mercado, deporte)}</T><View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}><T s={25} f="titulo">{r === null ? '—' : pct(r)}</T><T s={11} c={colors.faint}>{f.aciertos}/{f.aciertos + f.fallos}</T></View><Barra ancho={(r ?? 0) * 100} clase="ok" /></View>; })}
      </View>
    </View>
  );
}

/** Picks que fallaron, cada jugador (o equipo) una sola vez: en cada mercado, la línea y lo que hizo. */
export function NoCumplieron({ filas, deporte, encuentro }: { filas: Fila[]; deporte: string; encuentro?: boolean }) {
  const bin = binarios(deporte) as Record<string, number>;
  const grupos = porJugador(filas.map((f) => ({ ...f, quien: encuentro ? f.equipo_abr ?? 'Partido' : f.jugador, mercado: encuentro ? `${(TITULO_ENC as any)[f.mercado]}${(AMBITO_TXT as any)[f.ambito]}` : nombreMercado(f.mercado, deporte), estado: 'fallo',
    linea: encuentro ? (f.mercado === 'ganador' ? 'Gana' : lineaEncuentro(f)) : bin[f.mercado] ? 'Sí' : textoLinea(f.mercado, f.escalon, deporte, f.fija), real: !encuentro && bin[f.mercado] ? 'No' : f.valor_real })), (f: Fila) => (encuentro ? f.equipo_id ?? 0 : f.jugador_id)) as { clave: number; jugador_id: number; quien: string; mercados: { mercado: string; picks: Fila[] }[] }[];
  return (
    <View style={{ gap: 12 }}>
      <Titulo>{encuentro ? 'Picks que no cumplieron' : 'Jugadores que no cumplieron'}</Titulo>
      {!grupos.length ? <Vacio>Todavía no hay picks fallados.</Vacio> : grupos.map((g) => (
        <View key={g.clave} style={e.nc}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{!encuentro && <Foto id={g.jugador_id} nombre={g.quien} deporte={deporte} />}<T f="fuerte">{g.quien}</T></View>
          {g.mercados.map((m) => <View key={m.mercado} style={{ gap: 5 }}><T s={12} c={colors.muted}>{m.mercado}</T><View style={e.chips}>{m.picks.map((f) => <View key={f.id} style={e.chip}><T s={13} c={colors.error}>{f.linea} → {f.real}</T></View>)}</View></View>)}
        </View>
      ))}
    </View>
  );
}

const e = StyleSheet.create({
  ligas: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 99, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceRaised },
  liga: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  caja: { width: 22, height: 22, borderRadius: 7, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  aro: { flexDirection: 'row', alignItems: 'center', gap: 18, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  merc: { flexGrow: 1, flexBasis: '30%', maxWidth: '50%', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 3, paddingHorizontal: 9, borderRadius: 8, backgroundColor: 'rgba(255,77,94,.14)' },
  nc: { gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});

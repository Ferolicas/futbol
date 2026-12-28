import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { api } from '@/lib/api';
import { API_URL } from '@/lib/config';
import { LIGAS_TODAS, NoCumplieron, Resumen, SelectorLigas, ligaElegida, type Ligas } from '@/pro/Bloques';
import Encabezado from '@/pro/Encabezado';
import { Detalle, Tarjeta, esEspn } from '@/pro/Tarjeta';
import Ventanas, { cuotaTotal, nombreDeporte, useChat } from '@/pro/Ventanas';
import { usePro, type Datos } from '@/pro/contexto';
import { pestanas, porPartido, type Juego, type Vista } from '@/pro/logica';
import { Pestana, T, Titulo, Vacio } from '@/pro/ui';
import { colors } from '@/theme/tokens';

type Item = { k: 'cab' | 'resumen' | 'nc' | 'pie' } | { k: 'vacio'; texto: string } | { k: 'juego' | 'tabs' | 'det'; g: Juego };
const INICIAL: Vista = { vista: 'picks', sub: 'jugadores' }; const FILTROS = [['todos', 'Todos'], ['prox', 'Prox'], ['live', 'Live']] as const;

export default function Inicio() {
  const m = useSafeAreaInsets(); const router = useRouter(); const chat = useChat(); const { destino, irA, seleccion, abrir, ventana } = usePro();
  const [deporte, setDeporte] = useState('nba'); const [fecha, setFecha] = useState<string | null>(null); const [recibidos, setRecibidos] = useState<Datos | null>(null); const [error, setError] = useState(''); const [tirando, setTirando] = useState(false);
  const [filtro, setFiltro] = useState<string>('todos'); const [ligas, setLigas] = useState<Ligas>(LIGAS_TODAS); const [abierta, setAbierta] = useState<number | null>(null); const [vistas, setVistas] = useState<Record<number, Vista>>({});
  const lista = useRef<FlashListRef<Item>>(null); const mover = useRef<{ id: number; a: 'juego' | 'tabs' } | null>(null); const [movida, setMovida] = useState(0); const pedido = useRef(0);
  const conDatos = ['nba', 'ncaab', 'futbol'].includes(deporte) || esEspn(deporte); const datos = recibidos && recibidos.deporte === deporte && (!fecha || recibidos.fecha === fecha) ? recibidos : null;

  const cargar = useCallback(async () => {
    if (!conDatos) return; const mio = ++pedido.current;
    try { const d = await api.get<Datos>(`/api/pro/datos?deporte=${deporte}${fecha ? `&fecha=${fecha}` : ''}`); if (mio !== pedido.current) return; setRecibidos({ ...d, deporte: d.deporte ?? 'nba' }); setError(''); if (!fecha) setFecha(d.fecha); } catch (x: any) { if (mio === pedido.current) setError(x.message); }
  }, [conDatos, deporte, fecha]);
  const hayVivo = !!datos?.partidos.some((p) => p.estado === 'en_juego');
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { const t = setInterval(() => { if (AppState.currentState === 'active') cargar(); }, hayVivo ? 15000 : 60000); const s = AppState.addEventListener('change', (x) => { if (x === 'active') cargar(); }); return () => { clearInterval(t); s.remove(); }; }, [cargar, hayVivo]);

  const juegos = useMemo(() => (datos ? porPartido(datos) : []), [datos]);
  const visibles = useMemo(() => {
    const futbol = deporte === 'futbol'; const l = juegos.filter(({ p }) => (!futbol || ligaElegida(ligas, p.competicion_id)) && (filtro === 'live' ? p.estado === 'en_juego' : filtro === 'prox' ? p.estado === 'programado' : true));
    return futbol ? l.sort((a, b) => new Date(a.p.inicio).getTime() - new Date(b.p.inicio).getTime() || a.p.id - b.p.id) : l;
  }, [juegos, deporte, filtro, ligas]);
  const items = useMemo<Item[]>(() => {
    if (!datos) return []; const l: Item[] = [{ k: 'cab' }];
    if (!visibles.length) l.push({ k: 'vacio', texto: datos.partidos.length && !datos.partidos.some((p) => deporte !== 'futbol' || ligaElegida(ligas, p.competicion_id)) ? 'No hay ligas seleccionadas.' : filtro === 'live' ? 'No hay partidos en vivo.' : filtro === 'prox' ? 'No hay próximos partidos este día.' : 'No hay partidos este día.' });
    for (const g of visibles) { l.push({ k: 'juego', g }); if (g.p.id === abierta) l.push({ k: 'tabs', g }, { k: 'det', g }); }
    l.push({ k: 'resumen' }); if (deporte !== 'futbol') l.push({ k: 'nc' }); l.push({ k: 'pie' }); return l;
  }, [datos, visibles, abierta, deporte, filtro, ligas]);
  const fijos = useMemo(() => items.flatMap((x, i) => (x.k === 'cab' || x.k === 'tabs' ? [i] : [])), [items]);

  // Lleva arriba la tarjeta o sus pestañas cuando cambia la abierta o la pestaña.
  useEffect(() => {
    const d = mover.current; if (!d) return undefined; const i = items.findIndex((x) => x.k === d.a && x.g.p.id === d.id); if (i < 0) return undefined; mover.current = null;
    const t = setTimeout(() => { lista.current?.scrollToIndex({ index: i, animated: false, viewPosition: 0, viewOffset: d.a === 'juego' ? -58 : 0 }); }, 60); return () => clearTimeout(t);
  }, [items, movida]);
  const mostrar = useCallback((id: number, a: 'juego' | 'tabs' = 'juego') => { mover.current = { id, a }; setMovida((n) => n + 1); }, []);
  const abiertaRef = useRef(abierta); abiertaRef.current = abierta;
  const alternar = useCallback((id: number) => { if (abiertaRef.current === id) setAbierta(null); else setAbierta(id); mostrar(id); }, [mostrar]);
  const cambiar = (id: number, v: Vista) => { setVistas((s) => ({ ...s, [id]: v })); mostrar(id, 'tabs'); };
  const abrirPartido = useCallback((id: number) => { setFiltro('todos'); setLigas(LIGAS_TODAS); setAbierta(id); mostrar(id); }, [mostrar]);
  const elegirDeporte = (d: string) => { if (d === deporte) return; setError(''); setAbierta(null); setDeporte(d); };
  // Del buscador o los favoritos se va al deporte, el día y la tarjeta del partido.
  useEffect(() => { if (!destino) return; setDeporte(destino.deporte); if (destino.fecha) setFecha(destino.fecha); abrirPartido(destino.id); irA(null); }, [destino, irA, abrirPartido]);
  const i = visibles.findIndex((g) => g.p.id === abierta);
  const paso = (d: number) => { const g = visibles[i + d]; const id = g ? g.p.id : abierta!; setAbierta(g ? id : null); mostrar(id); };

  const pintar = ({ item }: { item: Item }) => {
    if (!datos) return null;
    switch (item.k) {
      case 'cab': return <View style={e.cab}><Titulo>Partidos</Titulo><View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>{deporte === 'futbol' && <SelectorLigas partidos={datos.partidos} ligas={ligas} onCambio={setLigas} />}{FILTROS.map(([id, texto]) => <Pestana key={id} ancha={false} chica texto={texto} on={filtro === id} onPress={() => setFiltro(id)} />)}</View></View>;
      case 'vacio': return <View style={e.lado}><Vacio>{item.texto}</Vacio></View>;
      case 'juego': return <View style={[e.lado, { paddingTop: 14 }]}><Tarjeta g={item.g} deporte={deporte} abierto={item.g.p.id === abierta} alternar={alternar} /></View>;
      case 'tabs': {
        const id = item.g.p.id; const v = vistas[id] ?? INICIAL; const x = pestanas(deporte, item.g, v);
        return <View style={e.lado}><View style={e.tabs}><View style={{ flexDirection: 'row' }}>{x.tabs.map(([k, texto]) => <Pestana key={k} texto={texto} on={v.vista === k} onPress={() => cambiar(id, { ...v, vista: k })} />)}</View>{x.conSub && <View style={{ flexDirection: 'row' }}><Pestana chica texto="Jugadores" on={x.actual === 'jugadores'} onPress={() => cambiar(id, { ...v, sub: 'jugadores' })} /><Pestana chica texto="Encuentro" on={x.actual === 'encuentro'} onPress={() => cambiar(id, { ...v, sub: 'encuentro' })} /></View>}</View></View>;
      }
      case 'det': {
        const id = item.g.p.id; const v = vistas[id] ?? INICIAL; const x = pestanas(deporte, item.g, v);
        const gesto = Gesture.Pan().runOnJS(true).activeOffsetX([-28, 28]).failOffsetY([-14, 14]).onEnd((ev) => { if (Math.abs(ev.translationX) < 50) return; const d = x.orden[x.indice + (ev.translationX < 0 ? 1 : -1)]; if (x.indice >= 0 && d) cambiar(id, d); });
        return <GestureDetector gesture={gesto}><View style={e.lado}><Detalle g={item.g} deporte={deporte} vista={v.vista} actual={x.actual} cerrados={x.cerrados} abiertos={x.abiertos} /></View></GestureDetector>;
      }
      case 'resumen': return <View style={e.sec}><Titulo>Rendimiento</Titulo><Resumen filas={datos.resumen} deporte={deporte} /></View>;
      case 'nc': return <View style={[e.sec, { gap: 26 }]}><NoCumplieron filas={(deporte === 'ncaab' ? datos.noCumplieronJugadores : datos.noCumplieron) ?? []} deporte={deporte} />{deporte === 'ncaab' && <NoCumplieron filas={datos.noCumplieron ?? []} deporte={deporte} encuentro />}</View>;
      default: return <View style={e.pie}><Pressable hitSlop={10} onPress={() => Linking.openURL(`${API_URL}/rendimiento`).catch(() => {})}><T s={12} c={colors.muted}>Rendimiento</T></Pressable><Pressable hitSlop={10} onPress={() => router.push('/legal')}><T s={12} c={colors.muted}>Privacidad y legal</T></Pressable></View>;
    }
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: m.top }}>
      <Encabezado deporte={deporte} fecha={fecha} sinLeer={chat.sinLeer} onDeporte={elegirDeporte} onFecha={(f) => { setAbierta(null); setFecha(f); }} onInicio={() => lista.current?.scrollToOffset({ offset: 0, animated: true })} />
      {error ? <T c={colors.error} style={{ padding: 12, textAlign: 'center' }} accessibilityRole="alert">{error}</T> : null}
      {!conDatos ? <View style={e.sec}><Titulo>Partidos</Titulo><Vacio>{`${nombreDeporte(deporte)} todavía no tiene datos.`}</Vacio></View> : !datos ? (error ? null : <ActivityIndicator color={colors.accent} style={{ marginTop: 60 }} />) : (
        <FlashList ref={lista} data={items} renderItem={pintar} extraData={[vistas, abierta, ligas, filtro, datos]} keyExtractor={(x) => ('g' in x ? `${x.k}:${x.g.p.id}` : x.k)} getItemType={(x) => x.k} stickyHeaderIndices={fijos} maintainVisibleContentPosition={{ disabled: true }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: m.bottom + 90 }}
          refreshControl={<RefreshControl refreshing={tirando} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.surface} onRefresh={async () => { setTirando(true); await cargar(); setTirando(false); }} />} />
      )}
      {i >= 0 && <View style={[e.flechas, { top: '50%' }]}><Pressable style={e.flecha} onPress={() => paso(-1)} accessibilityRole="button" accessibilityLabel={i === 0 ? 'Cerrar partido' : 'Partido anterior'}><ChevronUp size={20} strokeWidth={3} color={colors.accent} /></Pressable><Pressable style={e.flecha} onPress={() => paso(1)} accessibilityRole="button" accessibilityLabel={i === visibles.length - 1 ? 'Cerrar partido' : 'Partido siguiente'}><ChevronDown size={20} strokeWidth={3} color={colors.accent} /></Pressable></View>}
      {seleccion.length > 0 && !ventana && <Pressable onPress={() => abrir({ tipo: 'mias' })} style={[e.flota, { bottom: m.bottom + 16 }]} accessibilityRole="button"><T f="fuerte" c="#111">Combinada · {seleccion.length}</T><T s={21} f="titulo" c="#111">{cuotaTotal(seleccion).toFixed(2)}</T></Pressable>}
      <Ventanas chat={chat} />
    </View>
  );
}

const e = StyleSheet.create({
  sec: { paddingHorizontal: 16, paddingTop: 22, gap: 12 },
  lado: { paddingHorizontal: 16 },
  cab: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, backgroundColor: colors.bg },
  tabs: { backgroundColor: '#0b101b', borderWidth: 1, borderTopWidth: 1, borderBottomWidth: 0, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  pie: { flexDirection: 'row', justifyContent: 'center', gap: 22, paddingVertical: 34 },
  flechas: { position: 'absolute', right: 8, gap: 8 },
  flecha: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(16,23,37,0.94)', borderWidth: 1, borderColor: colors.borderStrong },
  flota: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 99, backgroundColor: colors.accent, elevation: 8 },
});

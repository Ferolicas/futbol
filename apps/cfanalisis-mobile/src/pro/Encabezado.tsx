import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { ChevronDown, Search, Sparkles, Star } from 'lucide-react-native';
import { useAuth } from '@/lib/auth-context';
import { colors } from '@/theme/tokens';
import { DEPORTES } from '../shared/deportes';
import { usePro } from './contexto';
import { sumaDia } from './logica';
import { T } from './ui';

const LOGO = require('../../assets/logo-animated.webp');
const diaSemana = (f: string) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');

/** Parte fija de arriba: cuenta, logo, favoritos y búsqueda; deportes; días. */
export default function Encabezado({ deporte, fecha, sinLeer, onDeporte, onFecha, onInicio }: { deporte: string; fecha: string | null; sinLeer: number; onDeporte: (d: string) => void; onFecha: (f: string) => void; onInicio: () => void }) {
  const { user } = useAuth(); const { gratis, abrir, abrirPlanes } = usePro(); const dias = useRef<ScrollView>(null); const nombre = (user?.name || user?.email || 'U').trim();
  useEffect(() => { dias.current?.scrollTo({ x: 4 * 70 - 140, animated: false }); }, [fecha]);
  return (
    <View style={e.top}>
      <View style={e.enc}>
        <Pressable onPress={() => abrir({ tipo: 'menu' })} style={e.cuenta} accessibilityRole="button" accessibilityLabel={`Cuenta de ${nombre}`}><View style={e.avatar}><T f="fuerte" s={15} c="#111">{nombre[0].toUpperCase()}</T>{sinLeer > 0 && <View style={e.globo}><T s={10} f="fuerte">{sinLeer > 9 ? '9+' : sinLeer}</T></View>}</View><ChevronDown size={14} color={colors.muted} /></Pressable>
        <Pressable onPress={onInicio} style={{ flex: 1, alignItems: 'center' }} accessibilityRole="button" accessibilityLabel="Inicio"><Image source={LOGO} style={{ width: 112, height: 36 }} contentFit="contain" /></Pressable>
        {gratis && <Pressable onPress={abrirPlanes} style={[e.ico, { backgroundColor: colors.accent }]} accessibilityRole="button" accessibilityLabel="Versión completa"><Sparkles size={18} color="#111" /></Pressable>}
        <Pressable onPress={() => abrir({ tipo: 'mias' })} style={e.ico} accessibilityRole="button" accessibilityLabel="Favoritos y combinadas"><Star size={19} color={colors.text} /></Pressable>
        <Pressable onPress={() => abrir({ tipo: 'buscar' })} style={e.ico} accessibilityRole="button" accessibilityLabel="Buscar"><Search size={19} color={colors.text} /></Pressable>
      </View>
      <View style={e.deportes}>{DEPORTES.map((d: any) => <Pressable key={d.id} onPress={() => onDeporte(d.id)} style={[e.deporte, d.id === deporte && { opacity: 1, borderColor: colors.text }]} accessibilityRole="button" accessibilityLabel={d.nombre} accessibilityState={{ selected: d.id === deporte }}>{d.logo ? <Image source={{ uri: d.logo }} style={{ width: 28, height: 28 }} contentFit="contain" /> : <T s={10} f="fuerte">{d.nombre}</T>}</Pressable>)}</View>
      <ScrollView ref={dias} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }} style={{ marginHorizontal: -16, minHeight: 52 }} onLayout={() => dias.current?.scrollTo({ x: 140, animated: false })}>
        {fecha && Array.from({ length: 9 }, (_, i) => sumaDia(fecha, i - 4)).map((f) => { const on = f === fecha; return <Pressable key={f} onPress={() => onFecha(f)} style={[e.dia, on && { backgroundColor: colors.accent, borderColor: colors.accent }]} accessibilityRole="button" accessibilityState={{ selected: on }}><T s={10} c={on ? '#3d2e00' : colors.muted} style={{ textTransform: 'uppercase', letterSpacing: 1.2 }}>{diaSemana(f)}</T><T s={21} f="titulo" c={on ? '#111' : colors.text} style={{ lineHeight: 24 }}>{f.slice(8)}</T></Pressable>; })}
      </ScrollView>
    </View>
  );
}

const e = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: '#080b14' },
  enc: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cuenta: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 4, paddingRight: 10, borderRadius: 99, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  globo: { position: 'absolute', top: -5, right: -6, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: colors.live, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  ico: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  deportes: { flexDirection: 'row', gap: 4 },
  deporte: { flex: 1, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', opacity: 0.6 },
  dia: { width: 64, alignItems: 'center', paddingVertical: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});

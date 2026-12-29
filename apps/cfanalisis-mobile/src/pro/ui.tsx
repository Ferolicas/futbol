import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Plus, Star, X } from 'lucide-react-native';
import { colors, fonts } from '@/theme/tokens';
import { usePro, type Partido, type Pick } from './contexto';

const FUENTE = { normal: fonts.sans, media: fonts.sansMedium, semi: fonts.sansSemibold, fuerte: fonts.sansBold, titulo: fonts.titulo, cifra: fonts.monoBold } as const;
/** Texto de PRO: tamaño, color y tipo de letra en las propiedades. */
export function T({ s = 14, c = colors.text, f = 'normal', style, ...r }: TextProps & { s?: number; c?: string; f?: keyof typeof FUENTE }) {
  return <Text {...r} style={[{ fontSize: s, color: c, fontFamily: FUENTE[f] }, style]} />;
}
export const Vacio = ({ children }: { children: ReactNode }) => <View style={e.vacio}><T c={colors.muted} style={{ textAlign: 'center' }}>{children}</T></View>;
export const Titulo = ({ children, extra }: { children: ReactNode; extra?: ReactNode }) => <View style={e.titulo}><View style={e.raya} /><T s={25} f="titulo" style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>{children}</T>{extra}</View>;
export function Pestana({ texto, on, onPress, chica, ancha = true }: { texto: string; on?: boolean; onPress: () => void; chica?: boolean; ancha?: boolean }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }} style={[e.tab, ancha && { flex: 1, paddingHorizontal: 4 }, chica && { paddingVertical: 5 }, chica && !ancha && { paddingHorizontal: 10 }, on && e.tabOn]}><T s={chica ? 15 : 17} f="titulo" c={on ? '#0a0e16' : colors.text} numberOfLines={1}>{texto}</T></Pressable>;
}
export function Boton({ texto, onPress, sec, disabled, icono }: { texto: string; onPress: () => void; sec?: boolean; disabled?: boolean; icono?: ReactNode }) {
  return <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [e.boton, sec && e.botonSec, (pressed || disabled) && { opacity: 0.6 }]}>{icono}<T f="fuerte" c={sec ? colors.text : '#111'}>{texto}</T></Pressable>;
}
export const Chip = ({ children, cuota }: { children: ReactNode; cuota?: boolean }) => <View style={[e.chip, cuota && { backgroundColor: colors.accentSoft }]}><T s={11} c={cuota ? colors.accent : colors.muted}>{children}</T></View>;
export const B = ({ children, c = colors.text }: { children: ReactNode; c?: string }) => <T s={11} f="fuerte" c={c}>{children}</T>;
export function Marca({ estado, enJuego }: { estado: string; enJuego?: boolean }) {
  const [texto, color, fondo] = estado === 'acierto' ? ['✓', colors.ok, colors.okSoft] : estado === 'fallo' ? ['✗', colors.error, colors.errorSoft] : estado === 'anulada' ? ['Anulada', colors.muted, 'rgba(255,255,255,0.1)'] : [enJuego ? 'En juego' : 'Pendiente', colors.faint, 'rgba(255,255,255,0.06)'];
  return <View style={[e.marca, { backgroundColor: fondo }]}><T s={texto.length > 1 ? 11 : 15} f="fuerte" c={color}>{texto}</T></View>;
}
export function Barra({ ancho, clase }: { ancho: number; clase?: '' | 'ok' | 'mal' }) {
  return <View style={e.barra}><View style={{ width: `${Math.max(0, Math.min(100, ancho))}%`, height: '100%', borderRadius: 6, backgroundColor: clase === 'ok' ? colors.ok : clase === 'mal' ? colors.error : colors.accent }} /></View>;
}
export const Pie = ({ a, b }: { a: string; b?: string }) => <View style={e.pie}><T s={10.5} c={colors.muted}>{a}</T><T s={10.5} c={colors.muted}>{b ?? ''}</T></View>;

export const iniciales = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
const LIGA_FOTO: Record<string, string> = { ncaab: 'mens-college-basketball', ncaaf: 'college-football' };
export function Foto({ id, nombre, deporte, chica }: { id: number; nombre: string; deporte: string; chica?: boolean }) {
  const [fallo, setFallo] = useState<number | null>(null); const l = chica ? 32 : 50; const forma = { width: l, height: l, borderRadius: l / 2 };
  if (fallo === id) return <View style={[e.foto, forma]}><T s={chica ? 12 : 18} f="titulo" c={colors.muted}>{iniciales(nombre)}</T></View>;
  const uri = deporte === 'futbol' ? `https://media.api-sports.io/football/players/${id}.png` : `https://a.espncdn.com/i/headshots/${LIGA_FOTO[deporte] ?? deporte}/players/full/${id}.png`;
  return <Image source={{ uri }} style={[e.foto, forma]} contentFit="cover" contentPosition="top" onError={() => setFallo(id)} accessibilityLabel={nombre} recyclingKey={uri} />;
}
export function Escudo({ logo, abr, l = 72 }: { logo?: string | null; abr: string; l?: number }) {
  const [fallo, setFallo] = useState<string | null>(null);
  if (!logo || fallo === logo) return <View style={{ width: l, height: l, borderRadius: l / 2, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}><T s={l / 3} f="titulo">{abr}</T></View>;
  return <Image source={{ uri: logo }} style={{ width: l, height: l }} contentFit="contain" onError={() => setFallo(logo)} recyclingKey={logo} />;
}

/** Añade el pick a la combinada. Solo antes de empezar el partido. */
export function Sumar({ pick, partido }: { pick: Pick; partido?: Partido }) {
  const { alternar, elegido } = usePro(); if (pick.estado !== 'activa' || partido?.estado !== 'programado') return null;
  const on = elegido(pick.clave);
  return <Pressable onPress={() => alternar(pick, partido)} hitSlop={6} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${on ? 'Quitar de' : 'Añadir a'} la combinada: ${pick.titulo}`} style={[e.sumar, on && { backgroundColor: colors.accent }]}>{on ? <Check size={16} strokeWidth={3.5} color="#111" /> : <Plus size={16} strokeWidth={3} color={colors.accent} />}</Pressable>;
}
export function Estrella({ deporte, partido }: { deporte: string; partido: Partido }) {
  const { favorito, abrir } = usePro(); const on = partido.estado !== 'final' && !!favorito(deporte, partido.id);
  return <Pressable onPress={() => abrir({ tipo: 'favorito', deporte, partido })} hitSlop={10} accessibilityRole="button" accessibilityLabel={on ? 'Editar avisos del favorito' : 'Añadir a favoritos'}><Star size={20} color={on ? colors.accent : colors.muted} fill={on ? colors.accent : 'none'} /></Pressable>;
}

/** Ventana desde abajo, con cabecera y cierre. */
export function Hoja({ nombre, onCerrar, children, llena, fija, contenido }: { nombre: string; onCerrar: () => void; children: ReactNode; llena?: boolean; fija?: boolean; contenido?: StyleProp<ViewStyle> }) {
  const m = useSafeAreaInsets();
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onCerrar} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(3,5,10,0.72)' }]} onPress={onCerrar} accessibilityLabel="Cerrar" />
        <View style={[e.hoja, { paddingBottom: Math.max(m.bottom, 14), marginTop: m.top + 24 }, llena && { flex: 1 }]} accessibilityViewIsModal>
          <View style={e.hojaCab}><T s={24} f="titulo" style={{ textTransform: 'uppercase' }}>{nombre}</T><Pressable onPress={onCerrar} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cerrar" style={e.cerrar}><X size={20} color={colors.text} /></Pressable></View>
          {fija ? children : <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[{ gap: 12, paddingBottom: 6 }, contenido]}>{children}</ScrollView>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const e = StyleSheet.create({
  vacio: { padding: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, borderRadius: 14 },
  titulo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  raya: { width: 5, height: 22, borderRadius: 3, backgroundColor: colors.accent },
  tab: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 99, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.text },
  boton: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 14, backgroundColor: colors.accent, paddingHorizontal: 16 },
  botonSec: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  chip: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.07)' },
  marca: { minWidth: 34, height: 28, paddingHorizontal: 9, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  barra: { height: 6, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 9 },
  pie: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 4 },
  foto: { backgroundColor: '#1d2740', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  sumar: { width: 34, height: 30, borderRadius: 9, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  hoja: { backgroundColor: '#0b1019', borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingTop: 14, gap: 12, flexShrink: 1 },
  hojaCab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cerrar: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
});

import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, ChevronRight, FileText, KeyRound, LogOut, MessageCircle, Search, Send, Trash2, TrendingUp, X } from 'lucide-react-native';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/access-context';
import { useAuth } from '@/lib/auth-context';
import { API_URL } from '@/lib/config';
import { openPasswordModal } from '@/lib/password-modal-store';
import { colors, fonts } from '@/theme/tokens';
import { AVISOS } from '../shared/avisos-opciones';
import { DEPORTES } from '../shared/deportes';
import { hora, pct } from '../shared/textos';
import { usePro, type Partido, type Seleccion } from './contexto';
import { Boton, Hoja, Pestana, T, Vacio } from './ui';

export const nombreDeporte = (id: string) => DEPORTES.find((d: any) => d.id === id)?.nombre ?? id;
const cuando = (iso: string) => `${new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' })} · ${hora(iso)}`;
const ErrorTexto = ({ children }: { children: string }) => (children ? <T c={colors.error} accessibilityRole="alert">{children}</T> : null);

const PLANES = [['semanal', 'Semanal'], ['mensual', 'Mensual'], ['trimestral', 'Trimestral'], ['semestral', 'Semestral'], ['anual', 'Anual']];
export function Planes() {
  const router = useRouter(); const { plansOpen, closePlans } = useAccess(); const [precios, setPrecios] = useState<any>(null);
  useEffect(() => {
    if (!plansOpen) return undefined; let vivo = true;
    (async () => { try { const g = await api.get('/api/detect-country'); const d = await api.get(`/api/currency?country=${encodeURIComponent(g.countryCode || 'US')}`); if (vivo) setPrecios(d.plans); } catch { /* el precio se ve al elegir el plan */ } })();
    return () => { vivo = false; };
  }, [plansOpen]);
  if (!plansOpen) return null;
  return (
    <Hoja nombre="Versión completa" onCerrar={closePlans}>
      <T c={colors.muted} style={{ lineHeight: 21 }}>Todos los picks de todos los deportes y todas las líneas para tus combinadas.</T>
      {PLANES.map(([id, nombre]) => {
        const p = precios?.[id]; let importe = 'Ver precio';
        if (p) { const moneda = p.fixedCurrency ? p.nativeCurrency : p.currency || 'USD'; const n = p.fixedCurrency ? p.nativeAmount : p.local ?? p.nativeAmount ?? p.usd; try { importe = new Intl.NumberFormat('es', { style: 'currency', currency: moneda }).format(n); } catch { importe = `${n} ${moneda}`; } }
        return <Pressable key={id} style={e.fila} accessibilityRole="button" onPress={() => { closePlans(); router.push({ pathname: '/plans', params: { checkout: id } }); }}><T f="fuerte" s={15}>{nombre}</T><T s={20} f="titulo" c={colors.accent}>{importe}</T></Pressable>;
      })}
      <Boton texto="Continuar gratis" sec onPress={closePlans} />
      <T s={12} c={colors.muted} style={{ textAlign: 'center' }}>Gratis: un pick por partido y los resultados de todos al terminar.</T>
    </Hoja>
  );
}

function VentanaFavorito({ deporte, partido }: { deporte: string; partido: Partido }) {
  const { cerrar, favorito, cargarFavoritos } = usePro(); const actual = favorito(deporte, partido.id); const opciones: any[] = (AVISOS as any)[deporte] ?? [];
  const [elegidos, setElegidos] = useState<string[]>(() => actual?.avisos ?? []); const [ocupado, setOcupado] = useState(false); const [error, setError] = useState('');
  const enviar = async (borrar?: boolean) => {
    setOcupado(true); setError('');
    try { const b = { deporte, partido_id: partido.id }; if (borrar) await api.delete('/api/pro/favoritos', b); else await api.post('/api/pro/favoritos', { ...b, avisos: elegidos }); await cargarFavoritos(); cerrar(); } catch (x: any) { setError(x.message); setOcupado(false); }
  };
  return (
    <Hoja nombre="Partido favorito" onCerrar={cerrar}>
      <T f="fuerte" s={15}>{partido.local} vs {partido.visitante}</T><T c={colors.muted}>Elige los avisos que quieres recibir.</T>
      <View style={{ flexDirection: 'row', gap: 8 }}><Pestana texto="Todos" onPress={() => setElegidos(opciones.map((o) => o.clave))} /><Pestana texto="Ninguno" onPress={() => setElegidos([])} /></View>
      {opciones.map((o) => { const on = elegidos.includes(o.clave); return <Pressable key={o.clave} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => setElegidos((s) => (on ? s.filter((x) => x !== o.clave) : [...s, o.clave]))} style={[e.fila, on && { borderColor: colors.accent }]}><T f="semi">{o.icono}  {o.nombre}</T><View style={[e.caja, on && { backgroundColor: colors.accent, borderColor: colors.accent }]}>{on && <Check size={13} strokeWidth={4} color="#111" />}</View></Pressable>; })}
      <ErrorTexto>{error}</ErrorTexto>
      <Boton texto={ocupado ? 'Guardando…' : actual ? 'Guardar cambios' : 'Guardar favorito'} disabled={ocupado} onPress={() => enviar()} />
      {actual && <Boton texto="Quitar favorito" sec disabled={ocupado} icono={<Trash2 size={15} color={colors.text} />} onPress={() => enviar(true)} />}
    </Hoja>
  );
}

function Selecciones({ lista, onQuitar }: { lista: Seleccion[]; onQuitar?: (s: Seleccion) => void }) {
  return <View style={{ gap: 8 }}>{lista.map((s) => (
    <View key={s.clave} style={e.fila}>
      <View style={{ flex: 1, gap: 2 }}><T s={11} c={colors.muted}>{nombreDeporte(s.deporte)} · {s.partido}</T><T f="fuerte">{s.jugador ? `${s.jugador} · ` : ''}{s.titulo}</T><T s={11} c={colors.muted}>{[s.titulo.includes(s.mercado) ? null : s.mercado, s.porcentaje == null ? null : pct(s.porcentaje)].filter(Boolean).join(' · ')}</T></View>
      <T s={21} f="titulo" c={colors.accent}>{Number(s.cuota).toFixed(2)}</T>
      {onQuitar && <Pressable onPress={() => onQuitar(s)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Quitar ${s.titulo}`}><X size={18} color={colors.muted} /></Pressable>}
    </View>
  ))}</View>;
}
export const cuotaTotal = (l: { cuota: number }[]) => l.reduce((a, s) => a * Number(s.cuota), 1);
const cuantas = (n: number) => `${n} ${n === 1 ? 'selección' : 'selecciones'}`;

function Mias() {
  const { cerrar, favoritos, cargarFavoritos, seleccion, setSeleccion, irA } = usePro();
  const [guardadas, setGuardadas] = useState<any[] | null>(null); const [abierta, setAbierta] = useState<string | null>(null); const [ocupado, setOcupado] = useState(false); const [error, setError] = useState('');
  const cargar = useCallback(async () => { try { setGuardadas((await api.get('/api/pro/combinadas')).combinadas); } catch { setGuardadas([]); setError('No se pudieron cargar tus combinadas.'); } }, []);
  useEffect(() => { cargar(); cargarFavoritos(); }, [cargar, cargarFavoritos]);
  const pedir = async (f: () => Promise<any>) => { setOcupado(true); setError(''); try { await f(); await cargar(); return true; } catch (x: any) { setError(x.message); return false; } finally { setOcupado(false); } };
  const Sub = ({ children }: { children: string }) => <T s={19} f="titulo" style={{ textTransform: 'uppercase', marginTop: 6 }}>{children}</T>;
  return (
    <Hoja nombre="Favoritos y combinadas" onCerrar={cerrar}>
      <Sub>Tu combinada</Sub>
      {!seleccion.length ? <Vacio>Toca el + de un pick para añadirlo.</Vacio> : <>
        <Selecciones lista={seleccion} onQuitar={(s) => setSeleccion((l) => l.filter((x) => x.clave !== s.clave))} />
        <View style={e.entre}><T c={colors.muted}>{cuantas(seleccion.length)}</T><T c={colors.muted}>Cuota total  <T s={22} f="titulo" c={colors.accent}>{cuotaTotal(seleccion).toFixed(2)}</T></T></View>
        <Boton texto={ocupado ? 'Guardando…' : 'Guardar combinada'} disabled={ocupado} onPress={async () => { if (await pedir(() => api.post('/api/pro/combinadas', { selecciones: seleccion }))) setSeleccion([]); }} />
        <Boton texto="Vaciar" sec onPress={() => setSeleccion([])} />
      </>}
      <ErrorTexto>{error}</ErrorTexto>
      <Sub>Combinadas guardadas</Sub>
      {!guardadas ? <T c={colors.muted}>Cargando…</T> : !guardadas.length ? <Vacio>Todavía no has guardado ninguna.</Vacio> : guardadas.map((c) => (
        <View key={c.id} style={{ gap: 8 }}>
          <View style={e.fila}>
            <Pressable style={{ flex: 1 }} onPress={() => setAbierta(abierta === c.id ? null : c.id)} accessibilityRole="button" accessibilityState={{ expanded: abierta === c.id }}><T f="fuerte">{c.nombre}</T><T s={11} c={colors.muted}>{cuantas(c.selecciones.length)}</T></Pressable>
            <T s={21} f="titulo" c={colors.accent}>{Number(c.cuota).toFixed(2)}</T>
            <Pressable disabled={ocupado} hitSlop={10} onPress={() => pedir(() => api.delete('/api/pro/combinadas', { id: c.id }))} accessibilityRole="button" accessibilityLabel={`Borrar ${c.nombre}`}><Trash2 size={17} color={colors.muted} /></Pressable>
          </View>
          {abierta === c.id && <Selecciones lista={c.selecciones} />}
        </View>
      ))}
      <Sub>Partidos favoritos</Sub>
      {!favoritos.length ? <Vacio>Toca la estrella de un partido para guardarlo.</Vacio> : favoritos.map((f) => (
        <Pressable key={`${f.deporte}:${f.partido_id}`} style={e.fila} accessibilityRole="button" onPress={() => { cerrar(); irA({ deporte: f.deporte, fecha: f.partido.fecha, id: f.partido.id }); }}>
          <View style={{ flex: 1, gap: 2 }}><T s={11} c={colors.muted}>{nombreDeporte(f.deporte)} · {cuando(f.partido.inicio)}</T><T f="fuerte">{f.partido.local} vs {f.partido.visitante}</T><T s={11} c={colors.muted}>{f.avisos.length ? `${f.avisos.length} ${f.avisos.length === 1 ? 'aviso' : 'avisos'}` : 'Sin avisos'}</T></View>
          {f.partido.estado !== 'programado' && f.partido.puntos_local !== null && <T s={21} f="titulo">{f.partido.puntos_local}–{f.partido.puntos_visitante}</T>}
        </Pressable>
      ))}
    </Hoja>
  );
}

const ESTADO: Record<string, string> = { en_juego: 'En vivo', final: 'Final', aplazado: 'Aplazado' };
function Buscador() {
  const { cerrar, irA } = usePro(); const [q, setQ] = useState(''); const [deportes, setDeportes] = useState<string[]>([]); const [r, setR] = useState<any[] | null>(null); const [error, setError] = useState('');
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); setError(''); return undefined; } let vivo = true;
    const t = setTimeout(async () => { try { const d = await api.get(`/api/pro/buscar?q=${encodeURIComponent(q.trim())}${deportes.length ? `&deportes=${deportes.join(',')}` : ''}`); if (vivo) { setR(d.partidos); setError(''); } } catch (x: any) { if (vivo) { setR([]); setError(x.message); } } }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, deportes]);
  return (
    <Hoja nombre="Buscar" onCerrar={cerrar} llena fija>
      <View style={e.campo}><Search size={19} color={colors.muted} /><TextInput autoFocus value={q} onChangeText={setQ} maxLength={80} placeholder="Equipo, liga o partido" placeholderTextColor={colors.faint} style={e.texto} returnKeyType="search" autoCorrect={false} accessibilityLabel="Equipo, liga o partido" /></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}><Pestana ancha={false} chica texto="Todos" on={!deportes.length} onPress={() => setDeportes([])} />{DEPORTES.map((d: any) => { const on = deportes.includes(d.id); return <Pestana ancha={false} chica key={d.id} texto={d.nombre} on={on} onPress={() => setDeportes((s) => (on ? s.filter((x) => x !== d.id) : [...s, d.id]))} />; })}</View>
      <ErrorTexto>{error}</ErrorTexto>
      <FlatList data={r ?? []} keyExtractor={(p) => `${p.deporte}:${p.id}`} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }} ListEmptyComponent={r && !error ? <Vacio>Sin coincidencias.</Vacio> : null} renderItem={({ item: p }) => (
        <Pressable style={e.fila} accessibilityRole="button" onPress={() => { cerrar(); irA({ deporte: p.deporte, fecha: p.fecha, id: p.id }); }}>
          <View style={{ flex: 1, gap: 2 }}><T s={11} c={colors.muted}>{nombreDeporte(p.deporte)}{p.competicion ? ` · ${p.competicion}` : ''}</T><T f="fuerte">{p.local} vs {p.visitante}</T><T s={11} c={colors.muted}>{new Date(p.inicio).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' })} · {ESTADO[p.estado] ?? `${hora(p.inicio)} · España`}</T></View>
          {['en_juego', 'final'].includes(p.estado) && p.puntos_local !== null && <T s={21} f="titulo">{p.puntos_local}–{p.puntos_visitante}</T>}
        </Pressable>
      )} />
    </Hoja>
  );
}

interface Mensaje { id: string; message: string; sender: string; read?: boolean; created_at: string }
/** Mensajes del chat de soporte; cuenta los que el agente ha enviado y no se han leído. */
export function useChat() {
  const { user } = useAuth(); const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const cargar = useCallback(async (leidos?: boolean) => {
    try {
      const d = await api.get<{ messages?: Mensaje[] }>('/api/chat'); if (!Array.isArray(d.messages)) return; const nuevos = leidos ? d.messages.filter((m) => m.sender === 'agent' && !m.read).map((m) => m.id).slice(0, 100) : [];
      if (nuevos.length) await api.patch('/api/chat', { messageIds: nuevos }); setMensajes(d.messages.map((m) => (nuevos.includes(m.id) ? { ...m, read: true } : m)));
    } catch { /* se reintenta solo */ }
  }, []);
  useEffect(() => { setMensajes([]); if (!user) return undefined; cargar(); const t = setInterval(() => cargar(), 60000); return () => clearInterval(t); }, [user?.id, cargar]); // eslint-disable-line react-hooks/exhaustive-deps
  return { mensajes, cargar, sinLeer: mensajes.filter((m) => m.sender === 'agent' && !m.read).length };
}

function Chat({ mensajes, cargar }: { mensajes: Mensaje[]; cargar: (leidos?: boolean) => Promise<void> }) {
  const { cerrar } = usePro(); const [vista, setVista] = useState<'chat' | 'liga'>('chat'); const [texto, setTexto] = useState(''); const [ocupado, setOcupado] = useState(false); const [aviso, setAviso] = useState<{ ok?: boolean; texto: string } | null>(null); const lista = useRef<FlatList>(null);
  useEffect(() => { cargar(true); const t = setInterval(() => cargar(true), 5000); return () => clearInterval(t); }, [cargar]);
  const enviar = async () => {
    const message = texto.trim(); if (!message || ocupado) return; setOcupado(true); setAviso(null);
    try { const d = await api.post(vista === 'chat' ? '/api/chat' : '/api/tickets', { message }); setTexto(''); if (vista === 'chat') await cargar(true); else setAviso({ ok: true, texto: `Solicitud recibida: ${d.ticketId}. La revisaremos en un plazo máximo de 12 horas.` }); } catch (x: any) { setAviso({ texto: x.message }); } finally { setOcupado(false); }
  };
  return (
    <Hoja nombre="Soporte" onCerrar={cerrar} llena fija>
      <View style={{ flexDirection: 'row', gap: 6 }}><Pestana texto="Hablar con un agente" on={vista === 'chat'} onPress={() => { setVista('chat'); setAviso(null); }} /><Pestana texto="No aparece tu liga" on={vista === 'liga'} onPress={() => { setVista('liga'); setAviso(null); }} /></View>
      {vista === 'chat' ? <FlatList ref={lista} style={{ flex: 1 }} data={mensajes} keyExtractor={(m) => m.id} contentContainerStyle={{ gap: 8, paddingVertical: 6 }} onContentSizeChange={() => lista.current?.scrollToEnd({ animated: false })} ListEmptyComponent={<Vacio>Escribe tu mensaje y te responderemos lo antes posible.</Vacio>} renderItem={({ item: m }) => <View style={[e.msg, m.sender === 'agent' ? { alignSelf: 'flex-start', backgroundColor: colors.surfaceRaised } : { alignSelf: 'flex-end', backgroundColor: colors.accent }]}><T c={m.sender === 'agent' ? colors.text : '#111'}>{m.message}</T><T s={10} c={m.sender === 'agent' ? colors.muted : '#3d2e00'}>{hora(m.created_at)}</T></View>} />
        : <View style={{ flex: 1 }}><T c={colors.muted} style={{ lineHeight: 21 }}>Indica el país, la competición y cualquier detalle que nos ayude a identificarla.</T></View>}
      {aviso && <T c={aviso.ok ? colors.ok : colors.error}>{aviso.texto}</T>}
      <View style={e.campo}><TextInput value={texto} onChangeText={setTexto} maxLength={500} placeholder={vista === 'chat' ? 'Escribe un mensaje…' : 'Ej.: Suecia — Allsvenskan'} placeholderTextColor={colors.faint} style={e.texto} onSubmitEditing={enviar} returnKeyType="send" accessibilityLabel="Mensaje" /><Pressable onPress={enviar} disabled={ocupado || !texto.trim()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Enviar" style={{ opacity: ocupado || !texto.trim() ? 0.4 : 1 }}><Send size={19} color={colors.accent} /></Pressable></View>
    </Hoja>
  );
}

function Menu({ sinLeer }: { sinLeer: number }) {
  const router = useRouter(); const { user, signOut } = useAuth(); const { cerrar, abrir } = usePro(); const [saliendo, setSaliendo] = useState(false);
  const opciones: [any, string, () => void, string?][] = [
    [MessageCircle, 'Chat', () => abrir({ tipo: 'chat' }), sinLeer ? `${sinLeer} sin leer` : ''], [TrendingUp, 'Rendimiento', () => { cerrar(); Linking.openURL(`${API_URL}/rendimiento`).catch(() => {}); }],
    [KeyRound, 'Cambiar contraseña', () => { cerrar(); setTimeout(openPasswordModal, 350); }], [FileText, 'Privacidad y legal', () => { cerrar(); router.push('/legal'); }],
    [LogOut, saliendo ? 'Cerrando sesión…' : 'Cerrar sesión', async () => { setSaliendo(true); await signOut(); }],
  ];
  return <Hoja nombre={user?.name || 'Tu cuenta'} onCerrar={cerrar}><T c={colors.muted}>{user?.email}</T>{opciones.map(([Icono, texto, f, extra]) => <Pressable key={texto} style={e.fila} accessibilityRole="button" disabled={saliendo} onPress={f}><Icono size={18} color={colors.accent} /><T f="semi" style={{ flex: 1 }}>{texto}</T>{extra ? <T s={12} c={colors.accent}>{extra}</T> : <ChevronRight size={16} color={colors.faint} />}</Pressable>)}</Hoja>;
}

export default function Ventanas({ chat }: { chat: ReturnType<typeof useChat> }) {
  const { ventana: pedida } = usePro(); const [ventana, setVentana] = useState(pedida);
  // Al pasar de una ventana a otra se espera a que la primera termine de cerrarse: iOS no presenta dos a la vez.
  useEffect(() => {
    if (!pedida || !ventana || pedida.tipo === ventana.tipo) { setVentana(pedida); return undefined; }
    setVentana(null); const t = setTimeout(() => setVentana(pedida), 400); return () => clearTimeout(t);
  }, [pedida]); // eslint-disable-line react-hooks/exhaustive-deps
  return <><Planes />{ventana?.tipo === 'favorito' ? <VentanaFavorito deporte={ventana.deporte} partido={ventana.partido} /> : ventana?.tipo === 'mias' ? <Mias /> : ventana?.tipo === 'buscar' ? <Buscador /> : ventana?.tipo === 'chat' ? <Chat mensajes={chat.mensajes} cargar={chat.cargar} /> : ventana?.tipo === 'menu' ? <Menu sinLeer={chat.sinLeer} /> : null}</>;
}

const e = StyleSheet.create({
  fila: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 13, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  entre: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  caja: { width: 22, height: 22, borderRadius: 7, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  campo: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  texto: { flex: 1, color: colors.text, fontFamily: fonts.sans, fontSize: 16, paddingVertical: 12 },
  msg: { maxWidth: '82%', padding: 11, borderRadius: 14, gap: 3 },
});

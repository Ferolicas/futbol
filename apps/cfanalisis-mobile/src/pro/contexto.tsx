import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/access-context';
import { useAuth } from '@/lib/auth-context';

// Las filas llegan tal como las da /api/pro/datos: cada deporte trae sus propios campos.
export type Fila = Record<string, any>;
export type Partido = Fila & { id: number; local: string; visitante: string; inicio: string; estado: string };
export interface Datos { deporte: string; fecha: string; acceso?: string; partidos: Partido[]; recomendaciones: Fila[]; recomendacionesJugador?: Fila[]; encuentro?: Fila[]; jugadores: Fila[]; cuartos?: Fila[]; estadisticas?: Fila[]; resumen: Fila[]; noCumplieron?: Fila[]; noCumplieronJugadores?: Fila[]; bloqueados: Fila[] }
export interface Pick { clave: string; deporte: string; partido_id: number; jugador_id?: number | null; jugador?: string | null; titulo: string; mercado: string; porcentaje: number | null; cuenta?: { cumplidos: number; de: number } | null; cuota: number; valor?: number | null; estado: string }
export interface Seleccion { clave: string; deporte: string; partido_id: number; partido: string; inicio: string; jugador: string | null; titulo: string; mercado: string; porcentaje: number | null; cuota: number }
export interface Favorito { deporte: string; partido_id: number; avisos: string[]; partido: Partido & { fecha: string } }
export type Ventana = { tipo: 'favorito'; deporte: string; partido: Partido } | { tipo: 'mias' | 'buscar' | 'chat' | 'menu' };
export interface Destino { deporte: string; fecha: string; id: number }

interface Pro {
  gratis: boolean; favoritos: Favorito[]; cargarFavoritos: () => Promise<void>; favorito: (deporte: string, id: number) => Favorito | null;
  seleccion: Seleccion[]; setSeleccion: (f: Seleccion[] | ((s: Seleccion[]) => Seleccion[])) => void; alternar: (pick: Pick, partido: Partido) => void; elegido: (clave: string) => boolean;
  ventana: Ventana | null; abrir: (v: Ventana) => void; cerrar: () => void; abrirPlanes: () => void;
  destino: Destino | null; irA: (d: Destino | null) => void;
}
const Contexto = createContext<Pro | null>(null);
export const usePro = () => { const v = useContext(Contexto); if (!v) throw new Error('usePro fuera de ProveedorPro'); return v; };

/** Estado común: favoritos, combinada en curso, ventana abierta y partido al que ir. */
export function ProveedorPro({ children }: { children: ReactNode }) {
  const { user } = useAuth(); const { isFree, openPlans } = useAccess();
  const [favoritos, setFavoritos] = useState<Favorito[]>([]); const [seleccion, setSeleccion] = useState<Seleccion[]>([]); const [ventana, setVentana] = useState<Ventana | null>(null); const [destino, setDestino] = useState<Destino | null>(null);
  const cargarFavoritos = useCallback(async () => {
    if (!user) { setFavoritos([]); return; }
    try { setFavoritos((await api.get<{ favoritos: Favorito[] }>('/api/pro/favoritos')).favoritos); } catch { /* se reintenta al volver a abrir */ }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSeleccion([]); setVentana(null); cargarFavoritos(); }, [cargarFavoritos]);

  // Un pick por partido: sin cuota conjunta de la casa no se pueden multiplicar dos del mismo partido. Elegir otro lo sustituye.
  const alternar = useCallback((pick: Pick, partido: Partido) => setSeleccion((s) => {
    if (s.some((x) => x.clave === pick.clave)) return s.filter((x) => x.clave !== pick.clave);
    return [...s.filter((x) => !(x.deporte === pick.deporte && x.partido_id === pick.partido_id) && new Date(x.inicio) > new Date()),
      { clave: pick.clave, deporte: pick.deporte, partido_id: pick.partido_id, partido: `${partido.local} vs ${partido.visitante}`, inicio: partido.inicio, jugador: pick.jugador ?? null, titulo: pick.titulo, mercado: pick.mercado, porcentaje: pick.porcentaje, cuota: pick.cuota }];
  }), []);
  const cerrar = useCallback(() => setVentana(null), []);
  const valor = useMemo<Pro>(() => {
    const por = new Map(favoritos.map((f) => [`${f.deporte}:${f.partido_id}`, f])); const elegidos = new Set(seleccion.map((s) => s.clave));
    return { gratis: isFree, favoritos, cargarFavoritos, favorito: (d, id) => por.get(`${d}:${id}`) ?? null, seleccion, setSeleccion, alternar, elegido: (c) => elegidos.has(c), ventana, abrir: setVentana, cerrar, abrirPlanes: openPlans, destino, irA: setDestino };
  }, [isFree, openPlans, favoritos, cargarFavoritos, seleccion, alternar, ventana, cerrar, destino]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const Contexto = createContext(null);
export const usePro = () => useContext(Contexto);
const GUARDADA = 'pro-combinada';

// Estado común de PRO: favoritos, combinada en curso y qué ventana está abierta.
export function ProveedorPro({ usuario, gratis, children }) {
  const [favoritos, setFavoritos] = useState([]);
  const [seleccion, setSeleccion] = useState([]);
  const [ventana, setVentana] = useState(null); // { tipo: 'planes' | 'favorito' | 'mias', ... }
  const cargada = useRef(false);

  const cargarFavoritos = useCallback(async () => {
    if (!usuario) return;
    try { const r = await fetch('/api/pro/favoritos', { cache: 'no-store' }); if (r.ok) setFavoritos((await r.json()).favoritos); } catch { /* se reintenta al volver a abrir */ }
  }, [usuario]);
  useEffect(() => { cargarFavoritos(); }, [cargarFavoritos]);

  // La combinada en curso se conserva al recargar; los partidos ya empezados salen solos.
  useEffect(() => {
    try { const s = JSON.parse(sessionStorage.getItem(GUARDADA) || '[]'); if (Array.isArray(s)) setSeleccion(s.filter((x) => new Date(x.inicio) > new Date())); } catch { /* sin combinada guardada */ }
    cargada.current = true;
  }, []);
  useEffect(() => { if (cargada.current) try { sessionStorage.setItem(GUARDADA, JSON.stringify(seleccion)); } catch { /* navegador sin almacenamiento */ } }, [seleccion]);

  const cerrar = useCallback(() => setVentana(null), []);
  const pedirEntrar = useCallback(() => { window.location.assign(`/sign-in?redirect_url=${encodeURIComponent(window.location.pathname + window.location.search)}`); }, []);

  // Un pick por partido: sin cuota conjunta de la casa no se pueden multiplicar dos del mismo partido. Elegir otro lo sustituye.
  const alternar = useCallback((pick, partido) => {
    if (!usuario) { pedirEntrar(); return; }
    setSeleccion((s) => {
      if (s.some((x) => x.clave === pick.clave)) return s.filter((x) => x.clave !== pick.clave);
      const nuevo = { clave: pick.clave, deporte: pick.deporte, partido_id: pick.partido_id, partido: `${partido.local} vs ${partido.visitante}`, inicio: partido.inicio, jugador: pick.jugador ?? null, titulo: pick.titulo, mercado: pick.mercado, porcentaje: pick.porcentaje, cuota: pick.cuota };
      return [...s.filter((x) => !(x.deporte === pick.deporte && x.partido_id === pick.partido_id)), nuevo];
    });
  }, [usuario, pedirEntrar]);

  const valor = useMemo(() => {
    const porClave = new Map(favoritos.map((f) => [`${f.deporte}:${f.partido_id}`, f])); const elegidos = new Set(seleccion.map((s) => s.clave));
    return {
      usuario, gratis, favoritos, cargarFavoritos, ventana, cerrar, seleccion, setSeleccion, alternar,
      favorito: (deporte, id) => porClave.get(`${deporte}:${id}`) ?? null, elegido: (clave) => elegidos.has(clave),
      abrirPlanes: () => setVentana({ tipo: 'planes' }), abrirMias: () => (usuario ? setVentana({ tipo: 'mias' }) : pedirEntrar()),
      abrirFavorito: (deporte, partido) => (usuario ? setVentana({ tipo: 'favorito', deporte, partido }) : pedirEntrar()),
    };
  }, [usuario, gratis, favoritos, cargarFavoritos, ventana, cerrar, seleccion, alternar, pedirEntrar]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

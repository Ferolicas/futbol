'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Star, Trash2, X } from 'lucide-react';
import { AVISOS } from '../../apps/pro-worker/src/avisos-opciones.mjs';
import Capa from './Capa';
import { usePro } from './contexto';
import { DEPORTES } from './deportes';
import { activarAvisos } from './push';
import { hora, pct } from './textos';

const nombreDeporte = (id) => DEPORTES.find((d) => d.id === id)?.nombre ?? id;
const cuando = (iso) => `${new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' })} · ${hora(iso)}`;
export const enlacePartido = (deporte, p) => `/${deporte}?fecha=${p.fecha}&partido=${p.id}`;

const PLANES = [['semanal', 'Semanal'], ['mensual', 'Mensual'], ['trimestral', 'Trimestral'], ['semestral', 'Semestral'], ['anual', 'Anual']];
function Planes() {
  const { cerrar, usuario } = usePro(); const [precios, setPrecios] = useState(null); const [intento, setIntento] = useState('');
  useEffect(() => {
    let vivo = true; setIntento(crypto.randomUUID());
    fetch('/api/detect-country').then((r) => r.json()).then((d) => fetch(`/api/currency?country=${encodeURIComponent(d.countryCode || 'US')}`)).then((r) => r.json()).then((d) => { if (vivo) setPrecios(d.plans); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  return (
    <Capa nombre="Versión completa" onCerrar={cerrar}>
      <p className="pro-v-txt">Todos los picks de todos los deportes y todas las líneas para tus combinadas.</p>
      <div className="pro-planes">
        {PLANES.map(([id, nombre]) => {
          const p = precios?.[id];
          const importe = p ? new Intl.NumberFormat('es', { style: 'currency', currency: p.fixedCurrency ? p.nativeCurrency : p.currency || 'USD' }).format(p.fixedCurrency ? p.nativeAmount : p.local ?? p.nativeAmount ?? p.usd) : 'Ver precio';
          return <Link key={id} href={usuario ? `/planes?checkout=${id}&intent=${encodeURIComponent(intento)}` : `/sign-up?plan=${id}&intent=${encodeURIComponent(intento)}`}><strong>{nombre}</strong><span>{importe}</span></Link>;
        })}
      </div>
      <button type="button" className="pro-b sec" onClick={cerrar}>Continuar gratis</button>
      <small className="pro-v-nota">Gratis: un pick por partido y los resultados de todos al terminar.</small>
    </Capa>
  );
}

function Favorito({ deporte, partido }) {
  const { cerrar, favorito, cargarFavoritos } = usePro(); const actual = favorito(deporte, partido.id);
  const [elegidos, setElegidos] = useState(() => actual?.avisos ?? []); const [ocupado, setOcupado] = useState(false); const [error, setError] = useState('');
  const opciones = AVISOS[deporte] ?? [];
  const enviar = async (method, avisos) => {
    setOcupado(true); setError('');
    try {
      if (method === 'POST' && avisos.length) { const r = await activarAvisos(); if (!r.ok) { setError(r.error); setOcupado(false); return; } }
      const r = await fetch('/api/pro/favoritos', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deporte, partido_id: partido.id, ...(avisos ? { avisos } : {}) }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar.');
      await cargarFavoritos(); cerrar();
    } catch (e) { setError(e.message); setOcupado(false); }
  };
  const alternar = (c) => setElegidos((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  return (
    <Capa nombre="Partido favorito" onCerrar={cerrar}>
      <p className="pro-v-txt"><b>{partido.local} vs {partido.visitante}</b><br />Elige los avisos que quieres recibir.</p>
      <div className="pro-v-fila"><button type="button" className="pro-tab" onClick={() => setElegidos(opciones.map((o) => o.clave))}>Todos</button><button type="button" className="pro-tab" onClick={() => setElegidos([])}>Ninguno</button></div>
      <div className="pro-avisos">
        {opciones.map((o) => { const on = elegidos.includes(o.clave); return <button type="button" key={o.clave} className={on ? 'on' : ''} aria-pressed={on} onClick={() => alternar(o.clave)}><span aria-hidden="true">{o.icono}</span>{o.nombre}<i>{on && <Check size={13} strokeWidth={4} />}</i></button>; })}
      </div>
      {error && <p className="pro-v-error" role="alert">{error}</p>}
      <button type="button" className="pro-b" disabled={ocupado} onClick={() => enviar('POST', elegidos)}>{ocupado ? 'Guardando…' : actual ? 'Guardar cambios' : 'Guardar favorito'}</button>
      {actual && <button type="button" className="pro-b sec" disabled={ocupado} onClick={() => enviar('DELETE')}><Trash2 size={15} /> Quitar favorito</button>}
    </Capa>
  );
}

function Selecciones({ lista, onQuitar }) {
  return (
    <ul className="pro-sel">
      {lista.map((s) => (
        <li key={s.clave}>
          <div><small>{nombreDeporte(s.deporte)} · {s.partido}</small><strong>{s.jugador ? `${s.jugador} · ` : ''}{s.titulo}</strong>{s.porcentaje != null && <small>{s.titulo.includes(s.mercado) ? '' : `${s.mercado} · `}{pct(s.porcentaje)}</small>}</div>
          <b className="pro-num">{Number(s.cuota).toFixed(2)}</b>
          {onQuitar && <button type="button" onClick={() => onQuitar(s)} aria-label={`Quitar ${s.titulo}`}><X size={16} /></button>}
        </li>
      ))}
    </ul>
  );
}
const cuotaTotal = (l) => l.reduce((a, s) => a * Number(s.cuota), 1);

function Mias() {
  const { cerrar, favoritos, cargarFavoritos, seleccion, setSeleccion } = usePro();
  const [guardadas, setGuardadas] = useState(null); const [abierta, setAbierta] = useState(null); const [ocupado, setOcupado] = useState(false); const [error, setError] = useState('');
  const cargar = useCallback(async () => { try { const r = await fetch('/api/pro/combinadas', { cache: 'no-store' }); if (!r.ok) throw new Error(); setGuardadas((await r.json()).combinadas); } catch { setGuardadas([]); setError('No se pudieron cargar tus combinadas.'); } }, []);
  useEffect(() => { cargar(); cargarFavoritos(); }, [cargar, cargarFavoritos]);
  const pedir = async (method, body) => {
    setOcupado(true); setError('');
    try { const r = await fetch('/api/pro/combinadas', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo guardar.'); await cargar(); return true; } catch (e) { setError(e.message); return false; } finally { setOcupado(false); }
  };
  return (
    <Capa nombre="Favoritos y combinadas" onCerrar={cerrar} clase="ancha">
      <h3>Tu combinada</h3>
      {!seleccion.length ? <div className="pro-vacio">Toca el + de un pick para añadirlo.</div> : (
        <>
          <Selecciones lista={seleccion} onQuitar={(s) => setSeleccion((l) => l.filter((x) => x.clave !== s.clave))} />
          <div className="pro-total"><span>{seleccion.length} {seleccion.length === 1 ? 'selección' : 'selecciones'}</span><span>Cuota total <b className="pro-num">{cuotaTotal(seleccion).toFixed(2)}</b></span></div>
          <div className="pro-v-fila">
            <button type="button" className="pro-b" disabled={ocupado} onClick={async () => { if (await pedir('POST', { selecciones: seleccion })) setSeleccion([]); }}>{ocupado ? 'Guardando…' : 'Guardar combinada'}</button>
            <button type="button" className="pro-b sec" onClick={() => setSeleccion([])}>Vaciar</button>
          </div>
        </>
      )}
      {error && <p className="pro-v-error" role="alert">{error}</p>}
      <h3>Combinadas guardadas</h3>
      {!guardadas ? <div className="pro-esq" style={{ height: 52 }} /> : !guardadas.length ? <div className="pro-vacio">Todavía no has guardado ninguna.</div> : guardadas.map((c) => (
        <div className="pro-guardada" key={c.id}>
          <div className="pro-guardada-cab">
            <button type="button" onClick={() => setAbierta(abierta === c.id ? null : c.id)} aria-expanded={abierta === c.id}><strong>{c.nombre}</strong><small>{c.selecciones.length} {c.selecciones.length === 1 ? 'selección' : 'selecciones'}</small></button>
            <b className="pro-num">{c.cuota.toFixed(2)}</b>
            <button type="button" disabled={ocupado} onClick={() => pedir('DELETE', { id: c.id })} aria-label={`Borrar ${c.nombre}`}><Trash2 size={16} /></button>
          </div>
          {abierta === c.id && <Selecciones lista={c.selecciones} />}
        </div>
      ))}
      <h3>Partidos favoritos</h3>
      {!favoritos.length ? <div className="pro-vacio">Toca la estrella de un partido para guardarlo.</div> : (
        <ul className="pro-sel">
          {favoritos.map((f) => (
            <li key={`${f.deporte}:${f.partido_id}`}>
              <Link href={enlacePartido(f.deporte, f.partido)} onClick={cerrar}><small>{nombreDeporte(f.deporte)} · {cuando(f.partido.inicio)}</small><strong>{f.partido.local} vs {f.partido.visitante}</strong><small>{f.avisos.length ? `${f.avisos.length} ${f.avisos.length === 1 ? 'aviso' : 'avisos'}` : 'Sin avisos'}</small></Link>
              {f.partido.estado !== 'programado' && f.partido.puntos_local !== null && <b className="pro-num">{f.partido.puntos_local}–{f.partido.puntos_visitante}</b>}
            </li>
          ))}
        </ul>
      )}
    </Capa>
  );
}

// Versión gratis: cuenta la visita y, cada tres, enseña los planes (igual para todos los dispositivos del usuario).
function Visita() {
  const { usuario, gratis, abrirPlanes } = usePro(); const abrir = useRef(abrirPlanes); abrir.current = abrirPlanes;
  useEffect(() => {
    if (!usuario || !gratis) return undefined;
    const t = window.setTimeout(async () => {
      const k = `pro-visita:${usuario.id}`; let v; try { v = JSON.parse(sessionStorage.getItem(k)); } catch { /* sin visita */ }
      if (v && Date.now() - v.hora < 30 * 60000) return;
      try {
        const r = await fetch('/api/free/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitId: crypto.randomUUID() }) }); if (!r.ok) return;
        const d = await r.json(); sessionStorage.setItem(k, JSON.stringify({ hora: Date.now() }));
        if (d.paid) window.location.reload(); else if (d.showPlans) abrir.current();
      } catch { /* el acceso no depende de este aviso */ }
    }, 2500);
    return () => clearTimeout(t);
  }, [usuario, gratis]);
  return null;
}

export default function Ventanas() {
  const { ventana, seleccion, abrirMias } = usePro();
  return (
    <>
      <Visita />
      {ventana?.tipo === 'planes' && <Planes />}
      {ventana?.tipo === 'favorito' && <Favorito deporte={ventana.deporte} partido={ventana.partido} />}
      {ventana?.tipo === 'mias' && <Mias />}
      {!ventana && seleccion.length > 0 && <button type="button" className="pro-flota" onClick={abrirMias}><span>Combinada · {seleccion.length}</span><b className="pro-num">{cuotaTotal(seleccion).toFixed(2)}</b></button>}
    </>
  );
}

export function Estrella({ deporte, partido }) {
  const { favorito, abrirFavorito } = usePro(); const on = partido.estado !== 'final' && !!favorito(deporte, partido.id);
  return <button type="button" className={`pro-estrella${on ? ' on' : ''}`} onClick={() => abrirFavorito(deporte, partido)} aria-label={on ? 'Editar avisos del favorito' : 'Añadir a favoritos'}><Star size={19} fill={on ? 'currentColor' : 'none'} /></button>;
}

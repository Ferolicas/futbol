'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, KeyRound, LogOut, MessageCircle, Search, Send, Sparkles, Star } from 'lucide-react';
import BrandLogoMedia from '../../components/BrandLogoMedia';
import { ANDROID_APK_URL } from '../../lib/app-download';
import { INPUT_LIMITS } from '../../lib/input-limits';
import Capa from './Capa';
import { enlacePartido } from './Ventanas';
import { usePro } from './contexto';
import { DEPORTES } from './deportes';
import { hora } from './textos';

const ESTADO = { en_juego: 'En vivo', final: 'Final', aplazado: 'Aplazado' };

function Buscador({ cerrar }) {
  const router = useRouter();
  const [q, setQ] = useState(''); const [deportes, setDeportes] = useState([]); const [r, setR] = useState(null); const [error, setError] = useState('');
  const campo = useRef(null);
  useEffect(() => { const t = setTimeout(() => campo.current?.focus(), 60); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); setError(''); return undefined; }
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const p = new URLSearchParams({ q: q.trim() }); if (deportes.length) p.set('deportes', deportes.join(','));
        const x = await fetch(`/api/pro/buscar?${p}`, { signal: c.signal }); const d = await x.json().catch(() => ({})); if (!x.ok) throw new Error(d.error || 'No se pudo buscar.');
        setR(d.partidos); setError('');
      } catch (e) { if (e.name !== 'AbortError') { setR([]); setError(e.message); } }
    }, 220);
    return () => { clearTimeout(t); c.abort(); };
  }, [q, deportes]);
  const ir = (p) => { cerrar(); router.push(enlacePartido(p.deporte, p)); };
  return (
    <Capa nombre="Buscar" onCerrar={cerrar} clase="ancha alta">
      <form className="pro-busca" onSubmit={(e) => { e.preventDefault(); if (r?.[0]) ir(r[0]); }}>
        <Search size={19} aria-hidden="true" />
        <input ref={campo} type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={INPUT_LIMITS.search} placeholder="Equipo, liga o partido" aria-label="Equipo, liga o partido" autoComplete="off" enterKeyHint="search" />
      </form>
      <div className="pro-v-fila pro-busca-dep">
        <button type="button" className={`pro-tab${deportes.length ? '' : ' on'}`} onClick={() => setDeportes([])}>Todos</button>
        {DEPORTES.map((d) => { const on = deportes.includes(d.id); return <button type="button" key={d.id} className={`pro-tab${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setDeportes((s) => (on ? s.filter((x) => x !== d.id) : [...s, d.id]))}>{d.nombre}</button>; })}
      </div>
      {error ? <p className="pro-v-error" role="alert">{error}</p> : r && !r.length ? <div className="pro-vacio">Sin coincidencias.</div> : r && (
        <ul className="pro-sel">
          {r.map((p) => (
            <li key={`${p.deporte}:${p.id}`}>
              <button type="button" className="pro-sel-b" onClick={() => ir(p)}>
                <small>{DEPORTES.find((d) => d.id === p.deporte)?.nombre}{p.competicion ? ` · ${p.competicion}` : ''}</small><strong>{p.local} vs {p.visitante}</strong>
                <small>{new Date(p.inicio).toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Europe/Madrid' })} · {ESTADO[p.estado] ?? `${hora(p.inicio)} · España`}</small>
              </button>
              {['en_juego', 'final'].includes(p.estado) && p.puntos_local !== null && <b className="pro-num">{p.puntos_local}–{p.puntos_visitante}</b>}
            </li>
          ))}
        </ul>
      )}
    </Capa>
  );
}

function Chat({ cerrar, mensajes, cargar }) {
  const [vista, setVista] = useState('chat'); const [texto, setTexto] = useState(''); const [ocupado, setOcupado] = useState(false); const [aviso, setAviso] = useState(null);
  const fin = useRef(null);
  useEffect(() => { fin.current?.scrollIntoView({ block: 'end' }); }, [mensajes, vista]);
  useEffect(() => { cargar(true); const t = setInterval(() => cargar(true), 5000); return () => clearInterval(t); }, [cargar]);
  const enviar = async (e) => {
    e.preventDefault(); const message = texto.trim(); if (!message || ocupado) return; setOcupado(true); setAviso(null);
    try {
      const r = await fetch(vista === 'chat' ? '/api/chat' : '/api/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }) }); const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo enviar.');
      setTexto(''); if (vista === 'chat') await cargar(true); else setAviso({ ok: true, texto: `Solicitud recibida: ${d.ticketId}. La revisaremos en un plazo máximo de 12 horas.` });
    } catch (x) { setAviso({ texto: x.message }); } finally { setOcupado(false); }
  };
  return (
    <Capa nombre="Soporte" onCerrar={cerrar} clase="ancha chat">
      <div className="pro-v-fila"><button type="button" className={`pro-tab${vista === 'chat' ? ' on' : ''}`} onClick={() => { setVista('chat'); setAviso(null); }}>Hablar con un agente</button><button type="button" className={`pro-tab${vista === 'liga' ? ' on' : ''}`} onClick={() => { setVista('liga'); setAviso(null); }}>No aparece tu liga</button></div>
      {vista === 'chat'
        ? <div className="pro-msgs" aria-live="polite">{!mensajes.length && <div className="pro-vacio">Escribe tu mensaje y te responderemos lo antes posible.</div>}{mensajes.map((m) => <div key={m.id} className={`pro-msg ${m.sender}`}>{m.message}<small>{hora(m.created_at)}</small></div>)}<div ref={fin} /></div>
        : <p className="pro-v-txt">Indica el país, la competición y cualquier detalle que nos ayude a identificarla.</p>}
      {aviso && <p className={aviso.ok ? 'pro-v-ok' : 'pro-v-error'} role="status">{aviso.texto}</p>}
      <form className="pro-escribe" onSubmit={enviar}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={INPUT_LIMITS.message} placeholder={vista === 'chat' ? 'Escribe un mensaje…' : 'Ej.: Suecia — Allsvenskan'} aria-label="Mensaje" />
        <button type="submit" disabled={ocupado || !texto.trim()} aria-label="Enviar"><Send size={18} /></button>
      </form>
    </Capa>
  );
}

function Contrasena({ cerrar }) {
  const [estado, setEstado] = useState(null);
  const enviar = async () => {
    setEstado({ ocupado: true });
    try { const r = await fetch('/api/auth/change-password', { method: 'POST' }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'No se pudo enviar el enlace.'); setEstado({ ok: true }); } catch (e) { setEstado({ error: e.message }); }
  };
  return (
    <Capa nombre="Cambiar contraseña" onCerrar={cerrar}>
      <p className="pro-v-txt">Enviaremos un enlace de un solo uso a tu correo. Allí podrás escribir tu nueva contraseña.</p>
      {estado?.error && <p className="pro-v-error" role="alert">{estado.error}</p>}
      {estado?.ok ? <p className="pro-v-ok" role="status">Enlace enviado a tu correo.</p> : <button type="button" className="pro-b" disabled={estado?.ocupado} onClick={enviar}>{estado?.ocupado ? 'Enviando…' : 'Enviar enlace'}</button>}
    </Capa>
  );
}

function Cuenta() {
  const { usuario } = usePro(); const caja = useRef(null);
  const [menu, setMenu] = useState(false); const [abierta, setAbierta] = useState(null); const [mensajes, setMensajes] = useState([]); const [saliendo, setSaliendo] = useState(false);
  const cargar = useCallback(async (leidos) => {
    try {
      const r = await fetch('/api/chat', { cache: 'no-store' }); const d = await r.json(); if (!Array.isArray(d.messages)) return;
      setMensajes(d.messages);
      const nuevos = leidos ? d.messages.filter((m) => m.sender === 'agent' && !m.read).map((m) => m.id).slice(0, 100) : [];
      if (nuevos.length) { await fetch('/api/chat', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageIds: nuevos }) }); setMensajes((l) => l.map((m) => (nuevos.includes(m.id) ? { ...m, read: true } : m))); }
    } catch { /* se reintenta solo */ }
  }, []);
  useEffect(() => { cargar(); const t = setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 60000); return () => clearInterval(t); }, [cargar]);
  useEffect(() => {
    if (!menu) return undefined;
    const fuera = (e) => { if (!caja.current?.contains(e.target)) setMenu(false); }; const tecla = (e) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', fuera); document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla); };
  }, [menu]);
  const sinLeer = mensajes.filter((m) => m.sender === 'agent' && !m.read).length; const nombre = (usuario.nombre || usuario.email || 'Usuario').trim().split(/[\s@]+/)[0];
  const abrir = (v) => { setMenu(false); setAbierta(v); };
  const salir = async () => { setSaliendo(true); await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {}); window.location.assign('/'); };
  return (
    <div className="pro-cuenta" ref={caja}>
      <button type="button" className="pro-cuenta-b" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" aria-label={`Cuenta de ${nombre}`}>
        <span className="pro-avatar">{nombre[0].toUpperCase()}{sinLeer > 0 && <i>{sinLeer > 9 ? '9+' : sinLeer}</i>}</span><span className="pro-cuenta-n">{nombre}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
      {menu && (
        <div className="pro-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => abrir('chat')}><MessageCircle size={17} />Chat{sinLeer > 0 && <em>{sinLeer} sin leer</em>}</button>
          <a role="menuitem" href={ANDROID_APK_URL} download rel="noopener" onClick={() => setMenu(false)}><Download size={17} />Instalar app<em>Android</em></a>
          <button type="button" role="menuitem" onClick={() => abrir('clave')}><KeyRound size={17} />Cambiar contraseña</button>
          <button type="button" role="menuitem" disabled={saliendo} onClick={salir}><LogOut size={17} />{saliendo ? 'Cerrando sesión…' : 'Cerrar sesión'}</button>
        </div>
      )}
      {abierta === 'chat' && <Chat cerrar={() => setAbierta(null)} mensajes={mensajes} cargar={cargar} />}
      {abierta === 'clave' && <Contrasena cerrar={() => setAbierta(null)} />}
    </div>
  );
}

export default function Encabezado() {
  const { usuario, gratis, abrirPlanes, abrirMias } = usePro(); const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const tecla = (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setBuscando((b) => !b); } };
    document.addEventListener('keydown', tecla); return () => document.removeEventListener('keydown', tecla);
  }, []);
  const cerrarBusca = useCallback(() => setBuscando(false), []);
  return (
    <div className="pro-enc">
      {usuario ? <Cuenta /> : <Link href="/sign-in" className="pro-entrar">Entrar</Link>}
      <Link href="/" className="pro-logo" aria-label="Inicio"><BrandLogoMedia deferred /></Link>
      <div className="pro-enc-d">
        {gratis && <button type="button" className="pro-completa" onClick={abrirPlanes}><Sparkles size={14} /><span>Completa</span></button>}
        <button type="button" className="pro-ico" onClick={abrirMias} aria-label="Favoritos y combinadas"><Star size={19} /></button>
        <button type="button" className="pro-ico" onClick={() => setBuscando(true)} aria-label="Buscar"><Search size={19} /></button>
      </div>
      {buscando && <Buscador cerrar={cerrarBusca} />}
    </div>
  );
}

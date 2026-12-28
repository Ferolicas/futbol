'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import BrandLogoMedia from '../../components/BrandLogoMedia';
import { INPUT_LIMITS } from '../../lib/input-limits';
import { DEPORTES } from '../pro/deportes';
import { titulos, texto as letra } from '../pro/fonts';
import '../pro/pro.css';

const nombre = (id) => DEPORTES.find((d) => d.id === id)?.nombre ?? id;
const pct = (n) => (n === null ? '–' : `${(n * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`);
const dia = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const PERIODOS = [['', 'Todo'], ['0', 'Hoy'], ['6', '7 días'], ['29', '30 días'], ['89', '90 días']];
const haceDias = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() - n * 86400000));

// Porcentaje acumulado día a día.
function Curva({ puntos }) {
  const [sobre, setSobre] = useState(null); if (puntos.length < 2) return null;
  const W = 800; const H = 200; const x = (i) => 66 + (i * (W - 78)) / (puntos.length - 1); const y = (v) => 12 + (1 - v) * (H - 40);
  const linea = puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.acumulado).toFixed(1)}`).join(' '); const p = sobre === null ? null : puntos[sobre];
  const mover = (e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((((e.clientX - r.left) / r.width) * W - 66) / (W - 78)) * (puntos.length - 1)); setSobre(Math.max(0, Math.min(puntos.length - 1, i))); };
  return (
    <div className="pro-curva">
      <p>{p ? `${dia(p.fecha)} · ${p.aciertos} ✓ · ${p.fallos} ✗ · acumulado ${pct(p.acumulado)}` : 'Porcentaje de cumplidos acumulado'}</p>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Porcentaje acumulado: ${pct(puntos.at(-1).acumulado)}`} onPointerMove={mover} onPointerDown={mover} onPointerLeave={() => setSobre(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1="66" x2={W - 12} y1={y(v)} y2={y(v)} /><text x="58" y={y(v) + 4} textAnchor="end">{v * 100}%</text></g>)}
        <text x="66" y={H - 6}>{dia(puntos[0].fecha)}</text><text x={W - 12} y={H - 6} textAnchor="end">{dia(puntos.at(-1).fecha)}</text>
        <path d={linea} />{p && <><line className="guia" x1={x(sobre)} x2={x(sobre)} y1="12" y2={H - 28} /><circle cx={x(sobre)} cy={y(p.acumulado)} r="5" /></>}
      </svg>
    </div>
  );
}

// Los números de las líneas fijas o de los O/U.
const Numeros = ({ r }) => (
  <>
    <div className="pro-rend-n">
      <div><small>Cumplidos</small><strong>{pct(r.total.porcentaje)}</strong></div><div><small>Aciertos</small><strong style={{ color: 'var(--ok)' }}>{r.total.aciertos.toLocaleString('es-ES')}</strong></div>
      <div><small>Fallos</small><strong style={{ color: 'var(--mal)' }}>{r.total.fallos.toLocaleString('es-ES')}</strong></div><div><small>Desde</small><strong>{r.desde ? dia(r.desde) : '–'}</strong></div>
    </div>
    <Curva puntos={r.curva} />
  </>
);
function PorMercado({ titulo, lista }) {
  const [todos, setTodos] = useState(false);
  return (
    <section className="pro-sec">
      <h2 className="pro-h2">{titulo}</h2>
      {!lista.length && <div className="pro-vacio">No hay picks terminados con estos filtros.</div>}
      <div className="pro-mercs">{(todos ? lista : lista.slice(0, 12)).map((m) => <div className="pro-merc" key={`${m.deporte}|${m.mercado}`}><small>{nombre(m.deporte)} · {m.mercado}</small><div><strong>{pct(m.porcentaje)}</strong><em>{m.aciertos} ✓ · {m.fallos} ✗</em></div><div className="pro-barra"><i style={{ width: `${m.porcentaje * 100}%` }} /></div></div>)}</div>
      {lista.length > 12 && <button type="button" className="pro-cerrada" style={{ marginTop: 10 }} onClick={() => setTodos((t) => !t)}>{todos ? 'Ver menos' : `Ver los ${lista.length} mercados`}</button>}
    </section>
  );
}
// Aciertos de un jugador o de un mercado: los de sus líneas fijas y, aparte, los de sus O/U.
const Cuenta = ({ c }) => <>{c.aciertos + c.fallos > 0 && <em>{c.aciertos}/{c.aciertos + c.fallos}</em>}{c.ou.aciertos + c.ou.fallos > 0 && <em>O/U {c.ou.aciertos}/{c.ou.aciertos + c.ou.fallos}</em>}</>;

export default function Rendimiento() {
  const [f, setF] = useState({ deporte: '', periodo: '', texto: '', resultado: '', pagina: 1 });
  const [d, setD] = useState(null); const [error, setError] = useState('');
  const pon = (k, v) => setF((s) => ({ ...s, pagina: 1, [k]: v }));
  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(async () => {
      const p = new URLSearchParams(); for (const k of ['deporte', 'resultado']) if (f[k]) p.set(k, f[k]); if (f.texto.trim()) p.set('texto', f.texto.trim()); if (f.periodo) p.set('desde', haceDias(Number(f.periodo))); p.set('pagina', f.pagina);
      try { const r = await fetch(`/api/public/rendimiento?${p}`, { signal: c.signal }); const j = await r.json(); if (!r.ok) throw new Error(j.error); setD(j); setError(''); } catch (e) { if (e.name !== 'AbortError') setError(e.message || 'No se pudo cargar el rendimiento.'); }
    }, f.texto ? 250 : 0);
    return () => { clearTimeout(t); c.abort(); };
  }, [f]);
  return (
    <div className={`pro pro-rend ${titulos.variable} ${letra.variable}`}>
      <header className="pro-top"><div className="pro-top-in"><div className="pro-enc" style={{ marginBottom: 0 }}><Link href="/" className="pro-entrar"><ArrowLeft size={18} /></Link><Link href="/" className="pro-logo" aria-label="Inicio"><BrandLogoMedia animated={false} /></Link><span /></div></div></header>
      <main className="pro-wrap">
        <section className="pro-sec">
          <h1 className="pro-h2">Rendimiento</h1>
          <div className="pro-rend-f">
            <div className="pro-v-fila">{PERIODOS.map(([v, n]) => <button type="button" key={n} className={`pro-tab${f.periodo === v ? ' on' : ''}`} aria-pressed={f.periodo === v} onClick={() => pon('periodo', v)}>{n}</button>)}</div>
            <div className="pro-v-fila"><button type="button" className={`pro-tab${f.deporte ? '' : ' on'}`} onClick={() => pon('deporte', '')}>Todos</button>{(d?.deportes.length && !f.deporte ? d.deportes.map((x) => x.deporte) : DEPORTES.map((x) => x.id)).map((id) => <button type="button" key={id} className={`pro-tab${f.deporte === id ? ' on' : ''}`} aria-pressed={f.deporte === id} onClick={() => pon('deporte', id)}>{nombre(id)}</button>)}</div>
            <label className="pro-busca"><Search size={18} aria-hidden="true" /><input type="search" value={f.texto} onChange={(e) => pon('texto', e.target.value)} maxLength={INPUT_LIMITS.search} placeholder="Equipo, jugador, mercado o liga" aria-label="Buscar" /></label>
          </div>
          {error && <p className="pro-v-error" role="alert">{error}</p>}
          {!d ? <div className="pro-esq" /> : (
            <Numeros r={d} />
          )}
        </section>
        {d && (
          <>
            <PorMercado titulo="Por mercado" lista={d.mercados} />
            {d.ou.mercados.length > 0 && (
              <>
                <section className="pro-sec"><h2 className="pro-h2">O/U</h2><Numeros r={d.ou} /></section>
                <PorMercado titulo="O/U por mercado" lista={d.ou.mercados} />
              </>
            )}
            <section className="pro-sec">
              <h2 className="pro-h2">Picks terminados</h2>
              <div className="pro-v-fila">{[['', 'Todos'], ['acierto', 'Aciertos'], ['fallo', 'Fallos']].map(([v, n]) => <button type="button" key={n} className={`pro-tab${f.resultado === v ? ' on' : ''}`} aria-pressed={f.resultado === v} onClick={() => pon('resultado', v)}>{n}</button>)}</div>
              {!d.jugadores.length ? <div className="pro-vacio">No hay picks terminados con estos filtros.</div> : (
                <ul className="pro-rj">{d.jugadores.map((j) => (
                  <li key={j.clave}><details open={d.jugadores.length <= 3}>
                    <summary className="q"><strong>{j.quien}</strong><small>{nombre(j.deporte)}</small><Cuenta c={j} /><ChevronDown size={16} aria-hidden="true" /></summary>
                    {j.mercados.map((m) => <div className="m" key={m.mercado}><span>{m.mercado}<Cuenta c={m} /></span><div>{m.picks.map((p) => <b key={p.clave} className={p.estado} title={`${p.local} vs ${p.visitante} · ${dia(p.fecha)}${p.cuota == null ? '' : ` · cuota ${Number(p.cuota).toFixed(2)}`}`}>{p.linea}<i>{p.estado === 'acierto' ? ' cumplida' : ' fallada'}</i></b>)}</div></div>)}
                  </details></li>
                ))}</ul>
              )}
              {d.paginas > 1 && <div className="pro-pags"><button type="button" className="pro-ico" disabled={d.pagina <= 1} onClick={() => setF((s) => ({ ...s, pagina: s.pagina - 1 }))} aria-label="Página anterior"><ChevronLeft size={18} /></button><span>{d.pagina} de {d.paginas}</span><button type="button" className="pro-ico" disabled={d.pagina >= d.paginas} onClick={() => setF((s) => ({ ...s, pagina: s.pagina + 1 }))} aria-label="Página siguiente"><ChevronRight size={18} /></button></div>}
            </section>
          </>
        )}
      </main>
      <footer className="pro-legal"><a href="/">Inicio</a><a href="/terminos">Términos</a><a href="/privacidad">Privacidad</a><a href="/cookies">Cookies</a></footer>
    </div>
  );
}

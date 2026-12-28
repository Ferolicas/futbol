'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { titulos, texto } from './fonts';

// Ventana sobre la página: bloquea el fondo, se cierra con Escape o tocando fuera y mantiene dentro el tabulador.
export default function Capa({ nombre, onCerrar, clase = '', children }) {
  const caja = useRef(null); const cerrar = useRef(onCerrar); cerrar.current = onCerrar;
  const [lista, setLista] = useState(false);
  useEffect(() => setLista(true), []);
  useEffect(() => {
    if (!lista) return undefined;
    const antes = document.activeElement; const { overflow } = document.body.style; document.body.style.overflow = 'hidden'; caja.current?.focus();
    const tecla = (e) => {
      if (e.key === 'Escape') { cerrar.current(); return; }
      if (e.key !== 'Tab') return;
      const n = [...(caja.current?.querySelectorAll('a[href], button:not(:disabled), input, textarea') ?? [])]; if (!n.length) return;
      if (e.shiftKey && (document.activeElement === n[0] || document.activeElement === caja.current)) { e.preventDefault(); n.at(-1).focus(); } else if (!e.shiftKey && document.activeElement === n.at(-1)) { e.preventDefault(); n[0].focus(); }
    };
    document.addEventListener('keydown', tecla);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', tecla); antes?.focus?.(); };
  }, [lista]);
  if (!lista) return null;
  return createPortal(
    <div className={`pro-capa ${titulos.variable} ${texto.variable}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <section className={`pro-caja-v ${clase}`} role="dialog" aria-modal="true" aria-label={nombre} tabIndex={-1} ref={caja}>
        <header className="pro-v-cab"><h2>{nombre}</h2><button type="button" onClick={onCerrar} aria-label="Cerrar"><X size={20} /></button></header>
        {children}
      </section>
    </div>, document.body);
}

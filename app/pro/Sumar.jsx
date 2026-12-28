'use client';

import { Check, Plus } from 'lucide-react';
import { usePro } from './contexto';

// Añade el pick a la combinada. Solo con cuota y antes de empezar el partido: después la cuota ya no vale.
export default function Sumar({ pick, partido }) {
  const { alternar, elegido } = usePro(); if (pick.cuota == null || pick.estado !== 'activa' || partido?.estado !== 'programado') return null;
  const on = elegido(pick.clave);
  return <button type="button" className={`pro-sumar${on ? ' on' : ''}`} onClick={() => alternar(pick, partido)} aria-pressed={on} aria-label={`${on ? 'Quitar de' : 'Añadir a'} la combinada: ${pick.titulo}`}>{on ? <Check size={16} strokeWidth={3.5} /> : <Plus size={16} strokeWidth={3} />}</button>;
}

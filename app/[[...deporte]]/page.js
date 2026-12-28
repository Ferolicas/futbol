import { notFound } from 'next/navigation';
import { accesoPro } from '../pro/_lib/acceso';
import { ProveedorPro } from '../pro/contexto';
import { DEPORTES } from '../pro/deportes';
import ProPanel from '../pro/ProPanel';

export const dynamic = 'force-dynamic';

const delCamino = (camino = []) => (camino.length > 1 ? null : camino.length ? DEPORTES.find((d) => d.id === camino[0]) ?? null : DEPORTES[0]);

export async function generateMetadata({ params }) {
  const { deporte } = await params; const d = delCamino(deporte);
  return { title: deporte?.length && d ? `${d.nombre} · CF Análisis` : 'CF Análisis' };
}

// cfanalisis.com: sin plan activo (o sin entrar) se ve la versión gratis.
export default async function Pagina({ params }) {
  if (!delCamino((await params).deporte)) notFound();
  const { user, completo } = await accesoPro();
  const usuario = user ? { id: user.id, nombre: user.displayName, email: user.email } : null;
  return <ProveedorPro usuario={usuario} gratis={!completo}><ProPanel /></ProveedorPro>;
}

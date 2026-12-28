// El canal instantáneo de ESPN, el de su propia web: manda cada cambio de un partido en cuanto lo publica, sin tener que preguntar.
// Cada partido es un tema (gp-<deporte>-<liga>-<partido>). Al apuntarse llega la dirección del documento entero, que es el mismo que el del resumen (summary), y después solo lo que va cambiando.
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { getJson } from './http.mjs';

const SERVIDOR = 'https://fastcast.semfs.engsvc.go.com/public/websockethost'; const PERFIL = 12000;
export const tema = (deporte, liga, id) => `gp-${deporte}-${liga}-${id}`;

// ───────── lectura (puras) ─────────
const PROHIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);
const trozos = (ruta) => ruta.split('/').slice(1).map((t) => { const n = t.replaceAll('~1', '/').replaceAll('~0', '~'); if (PROHIBIDAS.has(n)) throw new Error(`ruta no válida: ${ruta}`); return n; });
const hijo = (x, k, ruta) => { if (x === null || typeof x !== 'object' || !Object.hasOwn(x, k)) throw new Error(`no existe ${ruta}`); return x[k]; };
const leer = (doc, ruta) => trozos(ruta).reduce((x, k) => hijo(x, k, ruta), doc);
function poner(doc, ruta, valor, op) {
  const t = trozos(ruta); if (!t.length) return valor; const k = t.pop(); const en = t.reduce((x, y) => hijo(x, y, ruta), doc); if (en === null || typeof en !== 'object') throw new Error(`no existe ${ruta}`);
  if (Array.isArray(en)) {
    const i = k === '-' && op === 'add' ? en.length : Number(k); if (!Number.isInteger(i) || i < 0 || i > en.length || (op !== 'add' && i === en.length)) throw new Error(`no existe ${ruta}`);
    if (op === 'add') en.splice(i, 0, valor); else if (op === 'remove') en.splice(i, 1); else en[i] = valor;
  } else if (op === 'remove') { hijo(en, k, ruta); delete en[k]; } else en[k] = valor;
  return doc;
}
// Aplica al documento una lista de cambios (JSON Patch, RFC 6902). Si alguno no cuadra, falla: hay que volver a pedir el documento entero.
export function aplicarCambios(doc, cambios) {
  let d = doc;
  for (const c of cambios) {
    if (c.op === 'add' || c.op === 'replace' || c.op === 'remove') d = poner(d, c.path, c.value, c.op);
    else if (c.op === 'copy') d = poner(d, c.path, structuredClone(leer(d, c.from)), 'add');
    else if (c.op === 'move') { const v = leer(d, c.from); d = poner(poner(d, c.from, null, 'remove'), c.path, v, 'add'); } else if (c.op !== 'test') throw new Error(`cambio desconocido: ${c.op}`);
  }
  return d;
}
// Lo que trae un aviso: { cambios } o { entero: dirección del documento nuevo }. null si no trae nada.
export function abrirAviso(pl) {
  if (typeof pl !== 'string') return pl?.useCDN ? { entero: pl.edgeUrl } : null; if (/^https?:/.test(pl)) return { entero: pl }; if (pl[0] !== '{' && pl[0] !== '[') return null;
  const t = JSON.parse(pl); if (t.useCDN) return { entero: t.edgeUrl }; const x = !t.pl ? t : t['~c'] ? JSON.parse(zlib.inflateSync(Buffer.from(t.pl, 'base64')).toString()) : typeof t.pl === 'string' ? JSON.parse(t.pl) : t.pl; return Array.isArray(x) ? { cambios: x } : x?.useCDN ? { entero: x.edgeUrl } : null;
}
// En el canal algunas cosas van una sola vez, en entities, y donde se usan solo está su clave ($key). Los sucesos y las jugadas, como salen en el resumen.
const suceso = (x) => ({ ...x, ...(x.type ? { type: { ...x.type, type: x.type.type ?? x.type.slug } } : {}), ...(x.team ? { team: { ...x.team, id: x.team.id ?? x.team.$key } } : {}), ...(x.participants ? { participants: x.participants.map((p) => ({ ...p, athlete: { ...p.athlete, id: p.athlete?.id ?? p.athlete?.$key } })) } : {}) });
export function comoResumen(doc) {
  const de = doc.entities?.plays ?? {}; const lista = (l) => (l?.some((x) => x?.$key !== undefined) ? l.map((x) => (x?.$key === undefined ? x : de[x.$key] && suceso(de[x.$key]))).filter(Boolean) : l);
  const { entities, ...resto } = doc; return { ...resto, keyEvents: lista(doc.keyEvents), plays: lista(doc.plays) };
}
// Las partes que se leen. El documento se guarda entero (1 MB por partido): ESPN no manda otra vez un valor que ya está en otra parte, dice de dónde copiarlo, y puede ser de cualquiera.
const PARTES = ['header', 'boxscore', 'rosters', 'keyEvents', 'plays', 'entities']; const leido = (doc) => Object.fromEntries(PARTES.filter((k) => doc[k] !== undefined).map((k) => [k, doc[k]]));
// Los cambios que se ven aquí: marcador, reloj, equipos, jugadores, sucesos y jugadas. Lo demás (cuotas, pases, últimas jugadas, noticias…) no hace trabajar.
const NOS_SIRVE = /^\/(header\/competitions\/\d+\/(status|competitors|date)|boxscore\/(teams|players\/\d)|rosters|keyEvents|plays)(\/|$)/;
export const importa = (cambios) => cambios.some((c) => NOS_SIRVE.test(c.path));

// ───────── conexión ─────────
const LATIDO = 75000; // sin nada en ese tiempo (ESPN late cada 30 s), la conexión está muerta
// alCambiar(tema): el documento de ese tema ha cambiado en algo que se ve. Se lee con documento(tema).
export function abrirCanal({ alCambiar, log = () => {}, Socket = WebSocket, pedir = getJson }) {
  const temas = new Map(); // tema → { doc, cola, pidiendo, dentro, reintento }
  let ws = null; let sid = null; let fallos = 0; let vigila = null; let ultimo = 0; let abriendo = false;
  const decir = (op, tc) => { if (ws?.readyState === 1 && sid) ws.send(JSON.stringify({ op, sid, tc })); };
  const vaciar = (t) => { t.doc = null; t.cola = []; t.pidiendo = false; t.dentro = false; t.vez++; };
  const otraVez = (tc, t) => { vaciar(t); decir('U', tc); decir('S', tc); }; // el documento ya no cuadra: se pide entero

  function aplicar(tc, t) {
    if (!t.doc || !t.cola.length) return; const cambios = t.cola; t.cola = [];
    try { t.doc = aplicarCambios(t.doc, cambios); } catch (e) { log(`canal ESPN ${tc}: ${e.message}; se pide otra vez`); otraVez(tc, t); return; }
    if (importa(cambios)) alCambiar(tc);
  }
  async function entero(tc, t, url) {
    const vez = ++t.vez; t.pidiendo = true; t.cola = [];
    try {
      const doc = await pedir(url); if (t.vez !== vez) return; if (!doc?.header) throw new Error('documento sin cabecera');
      const cambios = t.cola; t.cola = []; t.doc = aplicarCambios(doc, cambios); t.pidiendo = false; alCambiar(tc);
    } catch (e) { if (t.vez !== vez) return; log(`canal ESPN ${tc}: ${e.message}`); vaciar(t); t.reintento = Date.now() + 15000; decir('U', tc); }
  }
  function llega(texto) {
    ultimo = Date.now(); const m = JSON.parse(texto);
    if (m.op === 'C') { if (m.rc && m.rc >= 400) throw new Error(`conexión ${m.rc}`); sid = m.sid; fallos = 0; for (const [tc, t] of temas) { vaciar(t); decir('S', tc); } return; }
    if (m.op === 'M') { ws.close(); return; } const t = temas.get(m.tc); if (!t) return;
    if (m.op === 'S') { t.dentro = m.rc === 200; if (!t.dentro) t.reintento = Date.now() + 30000; return; } // 404: ese partido aún no tiene canal
    if (m.op !== 'H' && m.op !== 'P' && m.op !== 'R') return; const a = abrirAviso(m.pl); if (!a) return;
    if (a.entero) entero(m.tc, t, a.entero); else { t.cola.push(...a.cambios); if (!t.pidiendo) aplicar(m.tc, t); }
  }
  function cerrar(aviso) {
    if (!ws) return; const w = ws; ws = null; sid = null; w.removeAllListeners?.(); w.on?.('error', () => {}); try { w.terminate(); } catch { /* ya cerrada */ }
    for (const t of temas.values()) vaciar(t); if (aviso) log(`canal ESPN: ${aviso}`); if (temas.size) setTimeout(abrir, Math.min(60000, 1000 * 2 ** fallos++)).unref?.();
  }
  async function abrir() {
    if (ws || abriendo || !temas.size) return; abriendo = true;
    try {
      const h = await pedir(SERVIDOR, { intentos: 1 }); const w = new Socket(`wss://${h.ip}:${h.securePort}/FastcastService/pubsub/profiles/${PERFIL}?TrafficManager-Token=${encodeURIComponent(h.token)}`, { perMessageDeflate: false, handshakeTimeout: 10000 }); ws = w; ultimo = Date.now();
      w.on('open', () => w.send('{"op":"C"}')); w.on('close', (c) => { if (ws === w) cerrar(c === 1000 ? null : `cerrado (${c})`); }); w.on('error', (e) => { if (ws === w) cerrar(e.message); });
      w.on('message', (x) => { if (ws !== w) return; try { llega(String(x)); } catch (e) { cerrar(e.message); } });
      vigila ??= setInterval(() => { if (ws && Date.now() - ultimo > LATIDO) cerrar('sin respuesta'); }, 15000); vigila.unref?.();
    } catch (e) { log(`canal ESPN: ${e.message}`); setTimeout(abrir, Math.min(60000, 1000 * 2 ** fallos++)).unref?.(); } finally { abriendo = false; }
  }
  return {
    // Los temas que hacen falta ahora: se apunta a los nuevos y a los que no estaban, y se borra de los demás.
    seguir(lista) {
      const quiero = new Set(lista); for (const tc of [...temas.keys()]) if (!quiero.has(tc)) { temas.delete(tc); decir('U', tc); }
      for (const tc of quiero) { const t = temas.get(tc); if (!t) { temas.set(tc, { doc: null, cola: [], pidiendo: false, dentro: false, reintento: Infinity, vez: 0 }); decir('S', tc); } else if (!t.dentro && t.reintento <= Date.now()) { t.reintento = Infinity; decir('S', tc); } }
      if (!temas.size) { if (ws) { fallos = 0; cerrar(null); } } else abrir();
    },
    // El documento de un partido ahora mismo, como el del resumen (una copia: el del canal sigue cambiando). null si no se tiene.
    documento(tc) { const t = temas.get(tc); return t?.doc && !t.pidiendo ? structuredClone(comoResumen(leido(t.doc))) : null; },
  };
}

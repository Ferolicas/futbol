// El directo: el canal instantáneo de ESPN, lo que se lee de él y el reloj con segundos.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import zlib from 'node:zlib';

process.env.PRO_DATABASE_URL ??= 'postgresql://nadie@localhost:1/nada';
const { abrirAviso, abrirCanal, aplicarCambios, comoResumen, importa, tema } = await import('../src/canal-espn.mjs');
const { firma, temaDe } = await import('../src/directo.mjs'); const { ceroReloj, estadoEspn, leerResumen } = await import('../src/futbol-espn.mjs');
const comprimir = (x) => JSON.stringify({ ts: 1, '~c': 1, pl: zlib.deflateSync(JSON.stringify(x)).toString('base64') }); const pausa = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

test('los cambios del canal se aplican como manda la norma, y si no cuadran fallan', () => {
  const doc = { a: { b: [1, 2, 3], c: 'x' }, d: { 'e/f': 1 } };
  assert.deepEqual(aplicarCambios(structuredClone(doc), [{ op: 'replace', path: '/a/c', value: 'y' }, { op: 'add', path: '/a/b/-', value: 4 }, { op: 'add', path: '/a/b/0', value: 0 }, { op: 'remove', path: '/a/b/1' }, { op: 'replace', path: '/d/e~1f', value: 2 }]), { a: { b: [0, 2, 3, 4], c: 'y' }, d: { 'e/f': 2 } });
  assert.deepEqual(aplicarCambios(structuredClone(doc), [{ op: 'copy', from: '/a/b', path: '/d/g' }, { op: 'move', from: '/a/c', path: '/d/h' }]), { a: { b: [1, 2, 3] }, d: { 'e/f': 1, g: [1, 2, 3], h: 'x' } });
  for (const c of [{ op: 'replace', path: '/a/b/3', value: 1 }, { op: 'remove', path: '/z/y' }, { op: 'copy', from: '/nada', path: '/a/c' }, { op: 'add', path: '/__proto__/x', value: 1 }, { op: 'raro', path: '/a' }]) assert.throws(() => aplicarCambios(structuredClone(doc), [c]), undefined, JSON.stringify(c));
  assert.equal({}.x, undefined);
});

test('un aviso trae cambios o la dirección del documento entero', () => {
  assert.deepEqual(abrirAviso(comprimir([{ op: 'add', path: '/a', value: 1 }])), { cambios: [{ op: 'add', path: '/a', value: 1 }] }); assert.deepEqual(abrirAviso('https://x/checkpoint'), { entero: 'https://x/checkpoint' });
  assert.deepEqual(abrirAviso(JSON.stringify({ useCDN: true, edgeUrl: 'https://y' })), { entero: 'https://y' }); assert.equal(abrirAviso('0'), null); assert.equal(abrirAviso(undefined), null);
  assert.ok(importa([{ path: '/odds/0' }, { path: '/header/competitions/0/status/displayClock' }])); assert.ok(!importa([{ path: '/header/competitions/0/odds/1' }, { path: '/recentPlays/3/$key' }, { path: '/entities/plays/7' }]));
});

const SAQUE = { id: '1', type: { slug: 'kickoff', text: 'Kickoff' }, period: { number: 1 }, clock: { displayValue: "0'" }, wallclock: '2026-12-27T16:30:27Z' };
const GOL = { id: '2', type: { slug: 'goal', text: 'Goal' }, period: { number: 1 }, clock: { displayValue: "12'" }, scoringPlay: true, team: { $key: '10' }, participants: [{ athlete: { $key: '77' } }], wallclock: '2026-12-27T16:42:00Z' };
const DOC = (extra = {}) => ({
  header: { league: { slug: 'eng.1' }, competitions: [{ id: '5', date: '2026-12-27T16:30Z', odds: [{ x: 1 }], status: { period: 1, displayClock: "13'", type: { name: 'STATUS_FIRST_HALF', state: 'in' } }, competitors: [{ id: '10', homeAway: 'home', score: '1', team: { id: '10', displayName: 'Local' } }, { id: '20', homeAway: 'away', score: '0', team: { id: '20', displayName: 'Visitante' } }] }] },
  boxscore: { teams: [{ team: { id: '10' }, statistics: [{ name: 'wonCorners', displayValue: '3' }] }] }, rosters: [{ team: { id: '10' }, roster: [{ starter: true, athlete: { id: '77', displayName: 'Nueve' }, stats: [{ name: 'totalShots', value: 2 }] }] }], keyEvents: [{ $key: '1' }, { $key: '2' }], entities: { plays: { 1: SAQUE, 2: GOL } }, odds: [1], leaders: [{ displayValue: '4' }], ...extra,
});

test('lo que se lee del canal es lo mismo que lo que se lee del resumen', () => {
  const canal = comoResumen(DOC()); const { entities, ...resumen } = DOC({ keyEvents: [{ ...SAQUE, type: { type: 'kickoff', text: 'Kickoff' } }, { ...GOL, type: { type: 'goal', text: 'Goal' }, team: { id: '10' }, participants: [{ athlete: { id: '77' } }] }] });
  assert.equal(firma(canal), firma(resumen)); const [a, b] = [leerResumen('5', canal), leerResumen('5', resumen)]; assert.deepEqual(a.ev, b.ev); assert.deepEqual(a.lados, b.lados); assert.deepEqual(a.ev, [{ t: 'Goal', r: "12'", p: 1, e: 10, g: true, q: [77] }]);
  assert.notEqual(firma(comoResumen(DOC({ rosters: [] }))), firma(canal)); assert.equal(firma(comoResumen(DOC({ odds: [2] }))), firma(canal));
});

test('cada partido tiene su tema', () => {
  assert.equal(tema('basketball', 'nba', 7), 'gp-basketball-nba-7'); assert.equal(temaDe('futbol', { id: 1, espn_id: 401, comp: 39 }), 'gp-soccer-eng.1-401'); assert.equal(temaDe('ncaaf', { id: 9 }), 'gp-football-college-football-9'); assert.equal(temaDe('ncaab', { id: 9 }), 'gp-basketball-mens-college-basketball-9');
});

test('el canal: se apunta, junta lo que llega mientras viene el documento, pide otra vez si algo no cuadra y se vuelve a conectar', async () => {
  const mandado = []; const abiertos = []; const cambian = [];
  class Falso extends EventEmitter { constructor() { super(); this.readyState = 1; abiertos.push(this); setTimeout(() => this.emit('open')); } send(x) { mandado.push(JSON.parse(x)); } terminate() { this.readyState = 3; } close() { this.emit('close', 1000); } llega(x) { this.emit('message', JSON.stringify(x)); } }
  let dar; let version = "13'"; const pedir = async (url) => { if (url.includes('websockethost')) return { ip: 'h', securePort: 1, token: 't' }; await new Promise((r) => { dar = r; }); const d = DOC(); d.header.competitions[0].status.displayClock = version; return d; };
  const canal = abrirCanal({ alCambiar: (t) => cambian.push(t), Socket: Falso, pedir }); const T = 'gp-soccer-eng.1-5'; canal.seguir([T]); await pausa(20);
  const [ws] = abiertos; ws.llega({ op: 'C', rc: 200, sid: 's' }); assert.deepEqual(mandado, [{ op: 'C' }, { op: 'S', sid: 's', tc: T }]);
  ws.llega({ op: 'S', tc: T, rc: 200 }); ws.llega({ op: 'H', tc: T, pl: 'https://x/1' }); await pausa(); ws.llega({ op: 'R', tc: T, pl: comprimir([{ op: 'replace', path: '/header/competitions/0/competitors/0/score', value: '2' }]) }); assert.equal(canal.documento(T), null); assert.deepEqual(cambian, []);
  dar(); await pausa(); assert.deepEqual(cambian, [T]); assert.equal(canal.documento(T).header.competitions[0].competitors[0].score, '2'); assert.equal(canal.documento(T).odds, undefined);
  ws.llega({ op: 'P', tc: T, pl: comprimir([{ op: 'replace', path: '/odds/0', value: 9 }]) }); assert.equal(cambian.length, 1, 'las cuotas no hacen trabajar');
  ws.llega({ op: 'P', tc: T, pl: comprimir([{ op: 'replace', path: '/header/competitions/0/status/displayClock', value: "14'" }]) }); assert.equal(cambian.length, 2); assert.equal(canal.documento(T).header.competitions[0].status.displayClock, "14'");
  mandado.length = 0; ws.llega({ op: 'P', tc: T, pl: comprimir([{ op: 'copy', from: '/leaders/0/displayValue', path: '/boxscore/teams/0/statistics/0/displayValue' }]) }); assert.deepEqual(mandado, [], 'ESPN copia valores desde partes que aquí no se leen'); assert.equal(canal.documento(T).boxscore.teams[0].statistics[0].displayValue, '4'); assert.equal(canal.documento(T).leaders, undefined);
  mandado.length = 0; ws.llega({ op: 'P', tc: T, pl: comprimir([{ op: 'copy', from: '/nada', path: '/rosters/0/roster' }]) }); assert.deepEqual(mandado.map((x) => x.op), ['U', 'S']); assert.equal(canal.documento(T), null);
  version = "15'"; ws.llega({ op: 'H', tc: T, pl: 'https://x/2' }); await pausa(); dar(); await pausa(); assert.equal(canal.documento(T).header.competitions[0].status.displayClock, "15'");
  ws.emit('close', 1006); assert.equal(canal.documento(T), null); await pausa(1100); assert.equal(abiertos.length, 2); mandado.length = 0; abiertos[1].llega({ op: 'C', rc: 200, sid: 'z' }); assert.deepEqual(mandado, [{ op: 'S', sid: 'z', tc: T }]);
  abiertos[1].llega({ op: 'S', tc: T, rc: 404 }); mandado.length = 0; canal.seguir([T]); assert.deepEqual(mandado, [], 'sin canal todavía: se prueba otra vez más tarde'); canal.seguir([]); assert.deepEqual(mandado, [{ op: 'U', sid: 'z', tc: T }]); assert.equal(abiertos[1].readyState, 3);
});

test('el reloj sale de la hora del saque y, si no la hay, de cuándo cambia el minuto', () => {
  const st = (name, displayClock, period) => ({ displayClock, period, type: { name, state: 'in' } }); const cero = (s, ev, previo, ahora) => ceroReloj(estadoEspn(s), s, ev, previo, Date.parse(`2026-12-27T${ahora}Z`))?.toISOString().slice(11, 19) ?? null;
  const uno = { type: { text: 'Kickoff' }, period: { number: 1 }, wallclock: '2026-12-27T16:30:27Z' }; const dos = { type: { text: 'Start 2nd Half' }, period: { number: 2 }, wallclock: '2026-12-27T17:33:10Z' }; const pausaAgua = { type: { text: 'Start Delay' }, period: { number: 1 }, wallclock: '2026-12-27T16:40:00Z' };
  assert.equal(cero(st('STATUS_FIRST_HALF', "15'", 1), [uno, pausaAgua], null, '16:44:52'), '16:30:27'); assert.equal(cero(st('STATUS_FIRST_HALF', "45'+3'", 1), [uno], null, '17:18:00'), '16:30:27'); assert.equal(cero(st('STATUS_HALFTIME', "45'", 1), [uno], null, '17:20:00'), null);
  assert.equal(cero(st('STATUS_SECOND_HALF', "56'", 2), [uno, dos], null, '17:44:00'), '16:48:10'); assert.equal(cero(st('STATUS_SHOOTOUT', "120'", 5), [uno, dos], null, '19:00:00'), null);
  // Sin la hora del saque: el minuto 30 va de 29:00 a 30:00; vale el aviso más temprano y no se mueve por llegar uno tarde.
  assert.equal(cero(st('STATUS_FIRST_HALF', "30'", 1), [], null, '16:46:00'), '16:17:00'); const previo = { estado_api: '1H', reloj_cero: '2026-12-27T16:17:00Z' }; assert.equal(cero(st('STATUS_FIRST_HALF', "31'", 1), [], previo, '16:47:12'), '16:17:00'); assert.equal(cero(st('STATUS_FIRST_HALF', "31'", 1), [], previo, '16:46:50'), '16:16:50');
  assert.equal(cero(st('STATUS_SECOND_HALF', "46'", 2), [], previo, '17:20:00'), '16:35:00'); assert.equal(cero(st('STATUS_SECOND_HALF', "90'+3'", 2), [], null, '18:12:00'), '16:40:00');
  assert.equal(cero(st('STATUS_FIRST_HALF', "15'", 1), [{ ...uno, wallclock: '2026-12-27T15:00:00Z' }], null, '16:44:52'), '16:30:52', 'una hora de saque que no cuadra no se usa');
});

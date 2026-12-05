/* Tests de desarrollo (node --test test/) — no forma parte de la extensión.
 * Simula browser.storage.local para probar almacenamiento + Elo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ---------- mock de WebExtension ---------- */
const store = new Map();
const local = {
  async get(key) {
    if (typeof key === 'string') return { [key]: store.get(key) };
    if (Array.isArray(key)) return Object.fromEntries(key.map((k) => [k, store.get(k)]));
    return Object.fromEntries(store);
  },
  async set(obj) {
    for (const [k, v] of Object.entries(obj)) store.set(k, JSON.parse(JSON.stringify(v)));
  },
  async remove(key) {
    (Array.isArray(key) ? key : [key]).forEach((k) => store.delete(k));
  }
};
globalThis.browser = {
  storage: { local, onChanged: { addListener() {} } }
};

const S = await import('../lib/storage.js');
const E = await import('../lib/stats.js');

const v = (winner, loser, extra = {}) =>
  ({ winner, loser, models: [winner, loser].filter(Boolean).map((n) => ({ id: n, name: n })), ...extra });

test('normalize recorta y pone valores por defecto', () => {
  const n = S.normalize({ winner: '  claude  ', rationale: 'x'.repeat(900), taskType: '' });
  assert.equal(n.winner, 'claude');
  assert.equal(n.rationale.length, S.NOTE_MAX);
  assert.equal(n.taskType, 'otros');
  assert.ok(n.ts > 0);
});

test('addVotes deduplica', async () => {
  store.clear();
  const r1 = await S.addVotes([v('a', 'b', { prompt: 'hola' })]);
  const r2 = await S.addVotes([v('a', 'b', { prompt: 'hola' })]);
  assert.deepEqual(r1, { added: 1, skipped: 0 });
  assert.deepEqual(r2, { added: 0, skipped: 1 });
  assert.equal((await S.getVotes()).length, 1);
});

test('patchVote y deleteVote', async () => {
  store.clear();
  await S.addVotes([v('a', 'b', { prompt: 'p1' })]);
  const [vote] = await S.getVotes();
  await S.patchVote(vote.id, { winner: 'b', rationale: 'mejor diseño' });
  const [patched] = await S.getVotes();
  assert.equal(patched.winner, 'b');
  assert.equal(patched.rationale, 'mejor diseño');
  await S.deleteVote(vote.id);
  assert.equal((await S.getVotes()).length, 0);
});

test('mutate en paralelo no pierde escrituras', async () => {
  store.clear();
  await Promise.all(Array.from({ length: 25 }, (_, i) => S.addVotes([v('m' + i, 'rival')])));
  assert.equal((await S.getVotes()).length, 25);
});

test('Elo: ganar sube, perder baja y el empate no rompe', () => {
  const votes = [
    v('A', 'B'), v('A', 'B'), v('A', 'B'),
    { models: [{ id: 'C', name: 'C' }, { id: 'D', name: 'D' }] }, // empate registrado
    v('B', 'A')
  ].map((x, i) => ({ ...x, ts: 1000 + i }));
  const elo = E.computeElo(votes, { kFactor: 24 });
  const A = elo.byKey.get('a');
  const B = elo.byKey.get('b');
  const C = elo.byKey.get('c');
  assert.ok(A.rating > 1000, 'A por encima de 1000');
  assert.ok(B.rating < A.rating, 'B por debajo de A');
  assert.equal(B.wins, 1, 'B ganó una vez');
  assert.ok(B.rating < 1000, 'pero perdió tres: sigue por debajo de 1000');
  assert.equal(C.matches, 1, 'el empate cuenta como participación');
  assert.equal(elo.models[0].key, 'a');
  assert.equal(elo.models.length, 4);
  const sum = elo.models.reduce((s, m) => s + m.rating, 0);
  assert.ok(Math.abs(sum - 4000) < 1e-9, 'cada duelo es de suma cero: el Elo total se conserva');
});

test('empate: los dos se quedan igual (1000)', () => {
  const elo = E.computeElo([{ ts: 1, models: [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }] }]);
  assert.equal(Math.round(elo.byKey.get('a').rating), 1000);
  assert.equal(Math.round(elo.byKey.get('b').rating), 1000);
  assert.equal(elo.byKey.get('a').ties, 1);
});

test('más de dos modelos: gana el elegido y los demás no inventan derrotas entre sí', () => {
  const vote = { ts: 1, winner: 'C', models: ['A', 'B', 'C', 'D'].map((n) => ({ id: n, name: n })) };
  const elo = E.computeElo([vote], { kFactor: 24 });
  const C = elo.byKey.get('c');
  const A = elo.byKey.get('a');
  assert.equal(C.wins, 1);
  assert.equal(A.losses, 1);
  // 3 duelos ganados; el segundo y el tercero ya no son 50/50 porque C sube
  assert.ok(C.rating - 1000 > 30 && C.rating - 1000 < 40, `subida razonable (${Math.round(C.rating - 1000)})`);
  const sum = elo.models.reduce((s, m) => s + m.rating, 0);
  assert.ok(Math.abs(sum - 4000) < 1e-9, 'suma de Elo conservada también con 4 modelos');
});

test('nombre del ganador no presente en models se añade', () => {
  const elo = E.computeElo([{ ts: 1, winner: 'X', models: [{ id: 'y', name: 'Y' }] }]);
  assert.deepEqual(elo.models.map((m) => m.key).sort(), ['x', 'y']);
  assert.equal(elo.byKey.get('x').wins, 1);
});

test('head-to-head y matrix cuentan duelos', () => {
  const votes = [
    v('A', 'B'), v('A', 'B'), v('B', 'A')
  ].map((x, i) => ({ ...x, ts: i + 1 }));
  const h2h = E.headToHead(votes);
  const duel = h2h.find((d) => d.a.key === 'a' && d.b.key === 'b');
  assert.equal(duel.total, 3);
  assert.equal(duel.aWins, 2);
  assert.equal(duel.bWins, 1);
  assert.equal(duel.a.name, 'A');

  const elo = E.computeElo(votes, { kFactor: 24 });
  const m = E.matrix(votes, elo.models);
  const ia = m.keys.indexOf('a');
  const ib = m.keys.indexOf('b');
  assert.equal(m.grid[ia][ib].w, 2);
  assert.equal(m.grid[ib][ia].w, 1);
});

test('breakdowns agrupa por tarea y motivo', () => {
  const votes = [
    v('A', 'B', { taskType: 'codigo', reason: 'funciona' }),
    v('A', 'B', { taskType: 'codigo', reason: 'menos_correcciones' }),
    v('B', 'A', { taskType: 'copy', reason: 'diseno' })
  ];
  const bd = E.breakdowns(votes);
  const codigo = bd.byTask.find((t) => t.key === 'codigo');
  assert.equal(codigo.total, 2);
  assert.equal(codigo.top[0].name, 'A');
  assert.equal(codigo.label, 'Código');
  assert.equal(bd.byReason.length, 3);
  assert.ok(bd.byModelReason.get('a').length >= 1);
});

test('summary y timeline', () => {
  const votes = [v('A', 'B', { rationale: 'nota' }), v('A', 'B'), v('B', 'A')].map((x, i) => ({ ...x, ts: 100 + i }));
  const elo = E.computeElo(votes, { kFactor: 24 });
  const s = E.summary(votes, elo, 2);
  assert.equal(s.votes, 3);
  assert.equal(s.withNotes, 1);
  assert.equal(s.podium.length, 2);
  const tl = E.ratingTimeline(elo.models);
  assert.equal(tl.series.length, 2);
  assert.ok(tl.series[0].length >= 2);
});

test('participants ignora duplicados por mayúsculas', () => {
  const p = E.participants({ winner: 'Claude', models: [{ id: 'claude', name: 'claude' }, { id: 'GPT', name: 'GPT' }] });
  assert.equal(p.length, 2);
});

test('buildPrefixGroups colapsa al prefijo común más largo y subdivide en 1 clic', () => {
  const names = ['gpt-5', 'gpt-6', 'gemini-3', 'claude-opus-4', 'claude-sonnet-4'];
  const g1 = E.buildPrefixGroups(names, []);
  assert.equal(g1.groupOf('gpt-5'), 'g* (3)');
  assert.equal(g1.groupOf('gemini-3'), 'g* (3)');
  assert.equal(g1.groupOf('claude-opus-4'), 'claude-* (2)');
  assert.equal(g1.groupOf('claude-sonnet-4'), 'claude-* (2)');
  assert.equal(g1.canSplit('g* (3)'), true);
  assert.equal(g1.canSplit('claude-* (2)'), true);

  // 1 clic en 'g' separa gpt-* (colapsado a 'gpt-') de gemini-3
  const g2 = E.buildPrefixGroups(names, ['g']);
  assert.equal(g2.groupOf('gpt-5'), 'gpt-* (2)');
  assert.equal(g2.groupOf('gpt-6'), 'gpt-* (2)');
  assert.equal(g2.groupOf('gemini-3'), 'gemini-3');

  // 1 clic en 'gpt-' separa gpt-5 y gpt-6
  const g3 = E.buildPrefixGroups(names, ['g', 'gpt-']);
  assert.equal(g3.groupOf('gpt-5'), 'gpt-5');
  assert.equal(g3.groupOf('gpt-6'), 'gpt-6');
});

test('compressVotes calcula Elo comprimido ignorando duelos internos del mismo grupo', () => {
  const names = ['gpt-5', 'gpt-6', 'claude-4'];
  const g = E.buildPrefixGroups(names, []);
  const votes = [
    v('gpt-5', 'gpt-6'), // duelo interno en g*: no debe contar
    v('gpt-5', 'claude-4')
  ];
  const elo = E.computeElo(E.compressVotes(votes, g.groupOf), { kFactor: 24 });
  assert.equal(elo.matches.length, 1);
  assert.equal(elo.models[0].name, 'gpt-* (2)');
  assert.ok(elo.models[0].rating > 1000);
});

/* Tests del parser con el formato real de Arena (pairwiseFeedbacks + RSC) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../lib/parse.js';

const P = globalThis.APRParse;
const conv = JSON.parse(fs.readFileSync(new URL('./fixtures-conv.json', import.meta.url)));
const html = fs.readFileSync(new URL('./fixtures-arena.html', import.meta.url), 'utf8');

test('objeto de conversación: value model_a/model_b -> ganador correcto', () => {
  const votes = P.votesFromObject(conv, { url: 'https://arena.ai/c/x' });
  assert.equal(votes.length, conv.pairwiseFeedbacks.length);
  const names = conv.revealedModels.map((m) => m.displayName || m.publicName);
  votes.forEach((v) => {
    assert.ok(v.winner, 'cada voto tiene ganador');
    assert.ok(v.loser, 'cada voto tiene rival');
    assert.notEqual(v.winner, v.loser);
    assert.ok(names.includes(v.winner), 'el ganador sale de revealedModels');
    assert.equal(v.unresolved, false);
    assert.ok(v.prompt.length > 0, 'prompt resuelto desde el mensaje de usuario');
    assert.ok(v.ts > 1600000000000, 'fecha real del mensaje');
  });
});

test('valor model_a vs model_b no se confunde con "model" genérico', () => {
  const ctx = P.conversationContext({
    messages: [{ id: 'm1', role: 'assistant', evaluationId: 'e1' }],
    revealedModels: [
      { id: 'A', displayName: 'alpha' },
      { id: 'B', displayName: 'beta' }
    ]
  });
  const base = {
    messages: ctx.msgs,
    revealedModels: [{ id: 'A', displayName: 'alpha' }, { id: 'B', displayName: 'beta' }]
  };
  const vA = P.votesFromObject({ ...base,
    pairwiseFeedbacks: [{ value: 'model_a', messageAId: 'm1', modelAId: 'A', modelBId: 'B' }] });
  assert.equal(vA[0].winner, 'alpha');
  assert.equal(vA[0].loser, 'beta');
  const vB = P.votesFromObject({ ...base,
    pairwiseFeedbacks: [{ value: 'model_b', messageAId: 'm1', modelAId: 'A', modelBId: 'B' }] });
  assert.equal(vB[0].winner, 'beta');
  assert.equal(vB[0].loser, 'alpha');
  const vNone = P.votesFromObject({ ...base,
    pairwiseFeedbacks: [{ value: 'skip', messageAId: 'm1', modelAId: 'A', modelBId: 'B' }] });
  assert.equal(vNone[0].winner, '', 'un valor desconocido no inventa ganador');
  assert.equal(vNone[0].models.length, 2);
});

test('empate registrado (value: tie) no se marca como ganador', () => {
  const votes = P.votesFromObject({
    messages: [{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'hola' }], evaluationId: 'e' }],
    pairwiseFeedbacks: [{ value: 'tie', messageAId: 'm1', modelAId: 'A', modelBId: 'B' }],
    revealedModels: [{ id: 'A', displayName: 'alpha' }, { id: 'B', displayName: 'beta' }]
  });
  assert.equal(votes.length, 1);
  assert.equal(votes[0].winner, '');
  assert.deepEqual(votes[0].models.map((m) => m.name), ['alpha', 'beta']);
});

test('HTML guardado (chunks self.__next_f): encuentra los votos', () => {
  const votes = P.fromHTML(html);
  assert.equal(votes.length, 2, 'dos feedbacks en el fixture');
  assert.ok(votes.every((v) => v.winner && v.prompt));
  assert.deepEqual(votes.map((v) => v.winner).sort(), ['gpt-6-sol-max', 'grok-4.7-xhigh']);
});

test('HTML guardado: deduplica entre el texto y su versión desescapada', () => {
  const votes = P.fromHTML(html);
  const keys = votes.map((v) => v.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('textos que no son de Arena no producen votos', () => {
  assert.equal(P.fromHTML('<html><body><p>hola</p></body></html>').length, 0);
  assert.equal(P.fromText('{"a":1,"b":[2,3]}').length, 0);
  assert.equal(P.fromText('').length, 0);
});

test('formato genérico con winner por nombre sigue funcionando', () => {
  const votes = P.fromText(JSON.stringify({
    type: 'vote',
    data: { winner: 'claude-sonnet-4.5', prompt: 'refactor', models: [{ name: 'claude-sonnet-4.5' }, { name: 'gpt-5' }] }
  }));
  assert.equal(votes.length, 1);
  assert.equal(votes[0].winner, 'claude-sonnet-4.5');
  assert.equal(votes[0].loser, 'gpt-5');
});

test('rendimiento: HTML de 2 MB por debajo de 1,5 s', () => {
  const t0 = Date.now();
  P.fromHTML(html);
  assert.ok(Date.now() - t0 < 1500, 'parser rápido');
});

test('feedback suelto con UUIDs no mete el ID como nombre de modelo', () => {
  const uuidA = '0195c1b2-1111-7000-8000-000000000001';
  const uuidB = '0195c1b2-2222-7000-8000-000000000002';
  const votes = P.fromText(JSON.stringify({
    value: 'model_a',
    modelAId: uuidA,
    modelBId: uuidB
  }));
  assert.equal(votes.length, 1);
  assert.equal(votes[0].winner, '');
  assert.equal(votes[0].loser, '');
  assert.equal(votes[0].unresolved, true);
  assert.deepEqual(votes[0].models.map((m) => m.name), ['', '']);
});

test('ambos mal (both_bad) se parsea como empate resuelto si hay nombres reales', () => {
  const votes = P.votesFromObject({
    messages: [{ id: 'm1', role: 'user', content: [{ type: 'text', text: 'test' }], evaluationId: 'e1' }],
    pairwiseFeedbacks: [{ value: 'both_bad', messageAId: 'm1', modelAId: 'idA', modelBId: 'idB' }],
    revealedModels: [{ id: 'idA', displayName: 'gpt-6.2' }, { id: 'idB', displayName: 'claude-4.5' }]
  });
  assert.equal(votes.length, 1);
  assert.equal(votes[0].winner, '');
  assert.equal(votes[0].loser, '');
  assert.equal(votes[0].unresolved, false);
  assert.ok(votes[0].rawType.includes('ambos_malos'));
  assert.deepEqual(votes[0].models.map((m) => m.name), ['gpt-6.2', 'claude-4.5']);
});

test('voteFromGenericNode ignora UUIDs en modelId / modelA / modelB', () => {
  const votes = P.fromText(JSON.stringify({
    modelA: { id: '01a1fb01-a30d-7438-aa7e-21240c18b04c' },
    modelB: { id: '01a13128-fbce-7dfb-94c0-6a032479956d' },
    models: ['01a1fb01-a30d-7438-aa7e-21240c18b04c', '01a13128-fbce-7dfb-94c0-6a032479956d']
  }));
  assert.equal(votes.length, 0);
});

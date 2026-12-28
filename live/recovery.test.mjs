import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecovery, purgeExpired } from '../public/together/recovery.js';
import { localTypes, mistakesTable, rankedMistakes } from '../public/together/insights.js';

function storage() {
  const store = Object.create({
    getItem(k) {
      return this[k] ?? null;
    },
    setItem(k, v) {
      this[k] = v;
    },
    removeItem(k) {
      delete this[k];
    },
  });
  return store;
}
test('same device resumes only the matching seat and drops submitted and expired checkpoints', async (t) => {
  globalThis.window = globalThis;
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  t.after(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
  });
  localStorage.setItem('solo', 'preserve');
  const seat = { code: '123456', num: 7 };
  const room = {
    ...seat,
    token: 'a'.repeat(48),
    answered: 3,
    correct: 1,
    mistakes: { 3: 1, 4: 1 },
    end: 20000,
  };
  const owner = { scope: '1'.repeat(64), localKey: '2'.repeat(64) };
  const { remember, forget, checkpoint } = await createRecovery(owner);
  const other = await createRecovery({ scope: '3'.repeat(64), localKey: '4'.repeat(64) });
  await remember(room, 1000);
  assert.equal(JSON.stringify(localStorage).includes(room.token), false);
  assert.equal(await other.checkpoint(), null);
  assert.equal(await other.checkpoint(seat), null);
  const wrongKey = await createRecovery({ ...owner, localKey: '5'.repeat(64) });
  assert.equal(await wrongKey.checkpoint(seat), null);
  other.forget(room);
  assert.equal((await checkpoint()).answered, 3);
  globalThis.sessionStorage = storage();
  assert.equal(await checkpoint(), null);
  assert.equal(await checkpoint({ ...seat, num: 8 }), null);
  assert.equal(await checkpoint({ ...seat, code: '654321' }), null);
  assert.deepEqual((await checkpoint(seat)).mistakes, room.mistakes);
  forget(room);
  assert.equal(await checkpoint(seat), null);
  await remember(room, room.end + 900001);
  purgeExpired();
  assert.deepEqual(Object.keys(localStorage), ['solo']);
  assert.equal(await checkpoint(), null);
});

test('class sorting distinguishes unique students, mistakes and rates. Own report skips unanswered and correct types', () => {
  const own = localTypes([0, 0, 0, 1, 2, 3], { 0: 3, 1: 1, 2: 1 });
  const rows = [
    { num: 1, types: own },
    {
      num: 2,
      types: [
        [0, 2, 0],
        [1, 4, 1],
      ],
    },
  ];
  assert.deepEqual(
    rankedMistakes(rows).map((t) => t.id),
    [1, 0, 2],
  );
  assert.equal(rankedMistakes(rows, 'count')[0].id, 0);
  assert.equal(rankedMistakes(rows, 'rate')[0].id, 2);
  assert.deepEqual([...rankedMistakes(rows)[0].wrong], [1, 2]);
  assert.match(mistakesTable(own), /2단/);
  assert.doesNotMatch(mistakesTable(own), /5단/);
  assert.match(mistakesTable([]), /푼 문항이 없/);
  assert.match(mistakesTable([[1, 1, 0]]), /모두 맞/);
});

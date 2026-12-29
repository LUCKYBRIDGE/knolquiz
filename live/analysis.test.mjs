import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { typeId, encodeMistakes, labels } from '../public/together/types.js';
import { combine, studentTypes, lessons, localTypes } from '../public/together/insights.js';
import { parseCsvQuestionBank } from '../public/quiz/core/importers/csv-question-bank.js';
import { pack, unpack, summarize } from './analysis.mjs';

test('all installed banks have stable, known types', () => {
  const files = [
    'gugudan-2to9.csv',
    'net-cube-100.json',
    'net-cuboid-100.json',
    'net-mixed-100.json',
    'average-chance-100.json',
  ];
  for (const file of files) {
    const url = new URL('../public/quiz/data/' + file, import.meta.url);
    if (file.startsWith('average') && !existsSync(url)) continue;
    const source = readFileSync(url, 'utf8');
    const bank = file.endsWith('.csv') ? parseCsvQuestionBank(source).bank : JSON.parse(source);
    const ids = new Set(bank.questions.map(typeId));
    assert.ok([...ids].every((id) => labels[id] && id !== 30));
    assert.equal(
      ids.size,
      file.startsWith('average') ? 16 : file.endsWith('csv') ? 8 : file.includes('mixed') ? 6 : 4,
    );
  }
});

test('two bytes per type, correct partial counts, impossible totals rejected', () => {
  const ids = [4, 4, 1, 5, 0];
  const packed = pack(ids, encodeMistakes(ids, { 4: 2 }), 3);
  assert.equal(packed.length, 8);
  assert.deepEqual(unpack(packed), [
    [4, 2, 2],
    [1, 1, 0],
    [5, 1, 0],
    [0, 1, 0],
  ]);
  for (const bad of ['20', '3000', '0200', '0010', '000x', '00000', {}, null, undefined])
    assert.equal(pack(ids, bad, 3), null);
  assert.deepEqual(unpack(pack([], '', 0)), []);
  assert.deepEqual(unpack(pack(Array(30).fill(23), 'u', 0)), [[23, 30, 30]]);
});

test('separate students, combine overlapping content, count repeated mistakes by lesson, preserve old totals', () => {
  const base = { num: 7, bank: 'a', answered: 5, correct: 3, expires: 1234 };
  const rows = summarize([
    { ...base, started: 4, skills: pack([4, 4, 4, 4, 2], '11', 3) },
    { ...base, started: 3, bank: 'b', skills: pack([4, 4, 3, 5, 1], '2000', 3) },
    { ...base, started: 2, skills: null },
    { ...base, started: 1, num: 8, skills: pack([4, 1, 1, 1, 1], '02', 3) },
  ]);
  const six = combine(rows).find((t) => t.id === 4);
  assert.deepEqual(
    [six.miss, six.n, six.students.size, six.wrong.size, six.lastN, six.lastMiss, six.repeated],
    [3, 7, 2, 1, 4, 1, 2],
  );
  const own = rows.filter((r) => r.num === 7);
  assert.equal(own.length, 2);
  assert.match(studentTypes(own), /유형 정보가 없는 기존 풀이 5개/);
  assert.match(studentTypes(own), /2회/);
  assert.match(lessons([{ ...base, started: 1, types: [] }], { a: '구구단' }), /정보 없음/);
});

test('every installed question is locally gradable including short answers and illustrated choices', async () => {
  const { createQuizEngine } = await import('../public/quiz/core/engine.js');
  for (const file of [
    'net-cube-100.json',
    'net-cuboid-100.json',
    'net-mixed-100.json',
    'average-chance-100.json',
    'gugudan-2to9.csv',
  ]) {
    const url = new URL('../public/quiz/data/' + file, import.meta.url);
    if (file.startsWith('average') && !existsSync(url)) continue;
    const source = readFileSync(url, 'utf8');
    const questionBank = file.endsWith('.csv') ? parseCsvQuestionBank(source).bank : JSON.parse(source);
    const engine = createQuizEngine({
      questionBank,
      settings: {
        questionCount: questionBank.questions.length,
        selectionMode: 'sequential',
        score: { base: 10 },
      },
    });
    for (const q of questionBank.questions) {
      if (q.renderKind !== 'text_short_answer') assert.ok(q.choices.includes(q.answer), q.id);
      for (const asset of [q.question, ...(q.choices || [])].filter((s) => s?.endsWith('.svg')))
        assert.ok(existsSync(new URL('../public/quiz/nets/' + asset, import.meta.url)), asset);
      const current = engine.nextQuestion();
      assert.equal(engine.submitAnswer(current.answer).correct, true, q.id);
    }
  }
});

test('repeated sets include partial rounds and support more than 31 mistakes per type', () => {
  const ids = [4, 4, 1, 5, 0];
  for (const total of [5, 6, 30, 31, 102, 999]) {
    const attempts = Array.from({length: total}, (_, i) => ids[i % ids.length]);
    const misses = {4: attempts.filter(x => x === 4).length, 1: 1};
    const correct = total - misses[4] - 1;
    const digits = encodeMistakes(ids, misses, total);
    const blob = pack(ids, digits, correct, total);
    assert.deepEqual(unpack(blob), localTypes(attempts, misses));
    assert.equal(pack(ids, digits, correct + 1, total), null);
  }
});

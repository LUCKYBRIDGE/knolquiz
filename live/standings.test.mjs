import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rank, ceremony, standings, awardGroups } from '../public/together/standings.js';
import { createRooms } from './rooms.mjs';

test('tied scores share places and unfinished students never receive a trophy', () => {
  const rows = [
    { num: 4, score: 30, answered: 4, peak: 41 },
    { num: 3, score: 30, answered: 3, peak: 0 },
    { num: 7, score: 100, peak: 90 },
    { num: 2, score: 20, answered: 2, peak: 52 },
  ];
  assert.deepEqual(
    rank(rows, false, true).map((p) => [p.num, p.place]),
    [
      [3, 1],
      [4, 1],
      [2, 3],
    ],
  );
  assert.equal(rank(rows, true, true)[0].num, 2);
  assert.match(ceremony({ players: rows }, 'test'), /공동 1위/);
});
test('30 climbers: current height can fall, peak cannot, one record per final submission', async (t) => {
  let time = Date.now();
  const app = createRooms({
    path: ':memory:',
    keys: [],
    banks: new Map([['a', Array(50).fill(4)]]),
    now: () => time,
  });
  t.after(() => app.close());
  const teacher = { id: 'owner', role: 'teacher', group: 'one' };
  const call = (action, body, user = teacher) => app.request(action, body, null, user);
  const { code } = await call('create', { classId: 1, size: 10, minutes: 3, jump: true, bank: 'a' });
  const group = await Promise.all(
    Array.from({ length: 30 }, async (_, i) => {
      const num = i + 1,
        user = { id: 's' + num, num, role: 'student', group: 'one' };
      const { token } = await call('join', { code, num }, user);
      return (action, body) => call(action, { code, num, token, ...body }, user);
    }),
  );
  await call('start', { code });
  time += 5000;
  for (let i = 0; i < 12; i++) {
    await Promise.all(
      group.map((send, n) =>
        send('score', { height: i === 11 ? Math.min(n * 100, 10) : n * 100, peak: n * 100, score: 10 }),
      ),
    );
    time += 10000;
  }
  assert.equal((await call('history', { classId: 1 })).rows.length, 0);
  const board = await call('board', { code });
  assert.equal(board.players[29].height, 10);
  assert.equal(board.players[29].peak, 2900);
  await assert.rejects(group[1]('score', { score: 30, height: 6100, peak: 6100 }));
  await call('stop', { code });
  await Promise.all(
    group.map((send) => send('finish', { height: 0, peak: 0, correct: 1, answered: 2, misses: '1' })),
  );
  assert.equal((await call('history', { classId: 1 })).rows.length, 30);
  assert.equal((await call('board', { code })).players[29].peak, 2900);
});

test('board marks tied medals, only celebrates genuine climbs and keeps last places per seat', () => {
  const players = [
    {num: 1, peak: 300, height: 190, score: 10},
    {num: 2, peak: 200, height: 100, score: 20},
    {num: 3, peak: 160, height: 95, score: 10},
    {num: 4, peak: 120, height: 40, score: 0},
  ];
  const room = {jump: true, players};
  const first = standings(room);
  assert.doesNotMatch(first.html, /data-rising/);
  assert.match(first.html, /7.80 m/);
  players[2].peak = 300;
  const next = standings(room, first.places);
  assert.equal((next.html.match(/data-medal="1"/g) || []).length, 2);
  assert.equal((next.html.match(/<em>공동/g) || []).length, 2);
  assert.match(next.html, /data-seat-id="3" data-place="1" data-medal="1" data-rising/);
  assert.match(next.html, /▲2/);
  assert.match(next.html, /현재 0.95 m · 10점/);
  assert.doesNotMatch(next.html, /data-medal="2"/);
  assert.doesNotMatch(standings(room, next.places).html, /data-rising/);
  const quiz = standings({...room, jump:false});
  assert.equal(quiz.places.get(2), 1);
  assert.match(quiz.html, /우리 반 총점<strong>40점/);
  assert.doesNotMatch(quiz.html, /현재 /);
  assert.doesNotMatch(standings({jump:false, players:[{num:1,score:0}]}).html, /data-medal/);
});

test('award order skips empty places and groups every winner without giving unfinished players a medal', () => {
  const groups = (scores, jump = false) => awardGroups({
    jump, players: [...scores.map((score, i) => ({num:i+1, score, peak:score, answered:1})), {num:90,score:999,peak:999}],
  });
  assert.deepEqual(groups([20,30,10,0]).map(g=>g.place), [3,2,1]);
  assert.deepEqual(groups([30,30,20,10]).map(g=>g.label), ['3위','공동 1위']);
  assert.deepEqual(groups([30,20,20,10]).map(g=>g.label), ['공동 2위','1위']);
  assert.deepEqual(groups([30,20,10,10]).map(g=>g.label), ['공동 3위','2위','1위']);
  assert.deepEqual(groups([5,5,5,1]).map(g=>g.place), [1]);
  assert.equal(groups(Array(60).fill(40))[0].names.length,60);
  assert.equal(groups([375],true)[0].mark,'3.75 m');
  assert.equal(groups([10])[0].mark,'10점');
  assert.deepEqual(groups([]),[]);
});

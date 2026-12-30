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
    rank(rows, false, true, 'none').map((p) => [p.num, p.place]),
    [
      [3, 1],
      [4, 1],
      [2, 2],
    ],
  );
  assert.equal(rank(rows, true, true)[0].num, 2);
  assert.match(ceremony({ players: rows, tie: 'none' }, 'test'), /공동 1위/);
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
  assert.match(next.html, /data-seat-id="2" data-place="2" data-medal="2"/);
  assert.doesNotMatch(standings(room, next.places).html, /data-rising/);
  const quiz = standings({...room, jump:false});
  assert.equal(quiz.places.get(2), 1);
  assert.match(quiz.html, /우리 반 총점<strong>40점/);
  assert.doesNotMatch(quiz.html, /현재 /);
  assert.doesNotMatch(standings({jump:false, players:[{num:1,score:0}]}).html, /data-medal/);
});

test('a tie never empties the next place and every winner is grouped without giving unfinished players a medal', () => {
  const groups = (scores, jump = false) => awardGroups({
    jump, players: [...scores.map((score, i) => ({num:i+1, score, peak:score, answered:1})), {num:90,score:999,peak:999}],
  });
  assert.deepEqual(groups([20,30,10,0]).map(g=>g.place), [3,2,1]);
  assert.deepEqual(groups([30,30,20,10]).map(g=>g.label), ['3위','2위','공동 1위']);
  assert.deepEqual(groups([30,20,20,10]).map(g=>g.label), ['3위','공동 2위','1위']);
  assert.deepEqual(groups([30,20,10,10]).map(g=>g.label), ['공동 3위','2위','1위']);
  assert.deepEqual(groups([5,5,5,1]).map(g=>g.place), [2,1]);
  assert.equal(groups(Array(60).fill(40))[0].names.length,60);
  assert.equal(groups([375],true)[0].mark,'3.75 m');
  assert.equal(groups([10])[0].mark,'10점');
  assert.deepEqual(groups([]),[]);
});

test('four drawings carry the show and meet the medal at every student slot', async () => {
  const { poses, contactMs, liftMs, raisedAt, waveMs, waves } = await import('../scripts/award-motion.mjs');
  const { medalSlots, raisedMedal } = await import('../public/together/award-art.js');
  const apart = ([a, b], [c, d]) => Math.hypot(a - c, b - d);
  const [, lift, cheer, wave] = poses;
  assert.deepEqual(poses.map(p => p.id), ['receive', 'lift', 'cheer', 'wave']);
  medalSlots.forEach((slot, i) => assert.deepEqual(poses[i].medal, slot.medal));
  assert.deepEqual(cheer.medal, raisedMedal);
  for (const p of [lift, cheer, wave]) assert.ok(apart(p.medal, p.fist) < 18, 'medal left the hand: ' + p.id);
  assert.deepEqual([wave.freeFist, wave.elbow], [cheer.freeFist, cheer.elbow]);
  assert.ok(contactMs < liftMs && liftMs < raisedAt);
  assert.ok(raisedAt + waveMs * waves < 5200, 'every place finishes its wave before the next one');
});

test('each group stands on the step of its own place and long ties are listed in full', () => {
  const html = scores => ceremony({ players: scores.map((score, i) => ({ num: i + 1, score, answered: 1 })) }, 'test');
  const steps = text => [...text.matchAll(/class="step tier(\d)".*?data-count="(\d)"/g)].map(m => m[1] + ':' + m[2]);
  assert.deepEqual(steps(html([30, 20, 10])), ['3:1', '2:1', '1:1']);
  assert.deepEqual(steps(html([30, 30, 20, 10])), ['3:1', '2:1', '1:2']);
  const crowd = html(Array(60).fill(40));
  assert.deepEqual(steps(crowd), ['1:3']);
  assert.match(crowd, /공동 60명/);
  assert.match(crowd, /class="roll tier1".*<span>60번<\/span>/s);
});

test('equal records are split by correct answers and accuracy unless the teacher shares places', () => {
  const places = (rows, jump, tie, final = true) => Object.fromEntries(rank(rows, jump, final, tie).map(p => [p.num, p.place]));
  const quiz = [[1, 8, 10], [2, 8, 9], [3, 8, 10], [4, 6, 6]].map(([num, correct, answered]) => ({ num, correct, answered, score: correct * 10 }));
  assert.deepEqual(places(quiz, false), { 2: 1, 1: 2, 3: 2, 4: 3 });
  assert.deepEqual(places(quiz, false, 'none'), { 1: 1, 2: 1, 3: 1, 4: 2 });
  assert.deepEqual(places(quiz, false, undefined, false), { 1: 1, 2: 1, 3: 1, 4: 2 }, 'accuracy waits for submission');
  const climb = [[1, 12, 20], [2, 10, 10], [3, 12, 15]].map(([num, correct, answered]) => ({ num, correct, answered, score: correct * 10, peak: 6000 }));
  assert.deepEqual(places(climb, true), { 3: 1, 1: 2, 2: 3 });
  assert.deepEqual(places(climb, true, 'rate'), { 2: 1, 3: 2, 1: 3 });
  assert.deepEqual(places(climb, true, 'none'), { 1: 1, 2: 1, 3: 1 });
  assert.deepEqual(places(climb, true, undefined, false), { 1: 1, 3: 1, 2: 2 });
  assert.deepEqual(awardGroups({ jump: false, players: quiz }).map(g => g.why), [[], ['정답률 80%'], ['정답률 88.9%']]);
  assert.deepEqual(awardGroups({ jump: true, players: climb }).map(g => g.why),
    [['정답 10개'], ['정답 12개', '정답률 60%'], ['정답 12개', '정답률 80%']]);
});

test('only nine visible seats are eligible and teacher decoding is bounded', async () => {
  const {unpackAward}=await import('../public/together/student-awards.js');
  const players=Array.from({length:60},(_,i)=>({num:i+1,score:30-i%3*10,answered:3,awardTag:String(i)}));
  const groups=awardGroups({players});
  assert.equal(groups.flatMap(g=>g.seats).length,9);
  assert.equal(groups.flatMap(g=>g.names).length,60);
  assert.equal(unpackAward('~'+'_a'.repeat(384)),'a'.repeat(128*192));
  for(const bad of [null,'~_a','~'+'_a'.repeat(385),'!'+'a'.repeat(24577),'!'+'<'.repeat(24576)])
    assert.equal(unpackAward(bad),null);
});

test('same pen names keep distinct numbers, plain numbers still work and HTML is inert',()=>{
  const room={players:['달토끼','달토끼',null,'<img onerror=x>'].map((quizName,i)=>({quizName,num:i+1,score:i<2?30:40-10*i,answered:3}))};
  const groups=awardGroups(room);
  assert.deepEqual(groups.map(g=>g.names),[['<img onerror=x> · 4번'],['3번'],['달토끼 · 1번','달토끼 · 2번']]);
  for(const html of [standings(room).html,ceremony(room,'연습')]){
    assert.doesNotMatch(html,/<img onerror/);
    assert.match(html,/&lt;img onerror=x&gt;/);
    assert.match(html,/달토끼/);
  }
});

test('a large tie reveals each alias once and retains the seat on tie-break plates',async()=>{
  const {revealPages}=await import('../public/together/standings.js');
  const players=Array.from({length:60},(_,i)=>({num:i+1,quizName:'같은별',score:10,correct:1,answered:2}));
  const [g]=awardGroups({players});
  const pages=revealPages(g);
  assert.equal(pages.length,10);
  assert.deepEqual(pages.flatMap(({start,end})=>g.names.slice(start,end)),g.names);
  const html=ceremony({players:[players[0],{...players[1],answered:1}]},'퀴즈');
  assert.match(html,/1번 · 10점 · 50%/);
  assert.match(html,/2번 · 10점 · 100%/);
});

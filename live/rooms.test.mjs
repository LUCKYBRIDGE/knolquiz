import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRooms, expiry } from './rooms.mjs';

function actor(body) {
  return body.key
    ? { role: 'teacher', id: 'teacher', group: 'class' }
    : { role: 'student', id: 'student' + body.num, num: body.num, group: 'class' };
}
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'quiz-test-'));
  const path = join(dir, 'summary.sqlite');
  let time = Date.parse('2026-02-28T10:00:00+09:00');
  const key = randomUUID(),
    other = randomUUID();
  const config = { path, keys: [key, other], banks: new Map([['a', Array(72).fill(1)]]), now: () => time };
  let server = createRooms(config);
  const db = new DatabaseSync(path, { readOnly: true });
  t.after(() => {
    server.close();
    db.close();
    rmSync(dir, { recursive: true });
  });
  const call = (action, body = {}, signal, user = actor(body)) => server.request(action, body, signal, user);
  const teacher = { key, classId: 1 };
  const create = () => call('create', { ...teacher, bank: 'a', size: 10, minutes: 5 });
  const count = () => db.prepare('SELECT count(*) n FROM results').get().n;
  return {
    call,
    create,
    teacher,
    other,
    count,
    advance: (ms) => (time += ms),
    set: (ms) => (time = ms),
    reboot() {
      server.close();
      server = createRooms(config);
    },
  };
}
test('30 students, one common start, no live writes, final summaries only, retries and permissions', async (t) => {
  const { call, create, teacher, other, count, advance } = setup(t);
  const { code, order } = await create();
  const host = { key: teacher.key, code };
  assert.equal(new Set(order).size, 10);
  await assert.rejects(call('start', { key: other, code }), { status: 403 });
  const students = await Promise.all(
    Array.from({ length: 30 }, async (_, i) => {
      const num = i + 1;
      const data = await call('join', { num, code });
      assert.deepEqual(data.order, order);
      return { num, code, token: data.token };
    }),
  );
  const first = students[0];
  await assert.rejects(call('join', { num: 1, code }), { status: 409 });
  await assert.rejects(call('state', { ...first, num: 2 }), { status: 403 });
  const waits = students.map((s) => call('wait', { ...s, end: 0 }));
  const start = await call('start', host);
  for (const state of await Promise.all(waits)) {
    assert.equal(state.start, start.start);
    assert.deepEqual(Object.keys(state).sort(), ['end', 'now', 'start']);
  }
  await assert.rejects(call('score', { ...first, score: 10 }));
  advance(4000);
  await assert.rejects(call('join', { num: 31, code }), { status: 409 });
  await assert.rejects(call('score', { ...first, score: 110 }));
  for (let score = 10; score <= 80; score += 10) {
    advance(10000);
    await Promise.all(students.map((s) => call('score', { ...s, score })));
  }
  await call('score', { ...first, score: 10 });
  assert.equal((await call('board', host)).players[0].score, 80);
  assert.equal((await call('board', host)).players[0].awardTag, undefined);
  assert.equal(count(), 0);
  await assert.rejects(call('finish', { ...first, answered: 9, correct: 8 }));
  await assert.rejects(call('finish', { ...first, answered: 10, correct: 11 }));
  const submit = (s) => call('finish', { ...s, answered: 10, correct: 9, misses: '1' });
  await Promise.all([...students.map(submit), submit(first)]);
  await submit(first);
  await assert.rejects(call('finish', { ...first, answered: 10, correct: 10, misses: '0' }), { status: 409 });
  assert.equal(count(), 30);
  const board = await call('board', host);
  assert.equal(board.end, board.now);
  assert.equal(board.players[0].score, 90);
  assert.match(board.players[0].awardTag, /^[a-f0-9]{64}$/);
  assert.equal(new Set(board.players.map(p=>p.awardTag)).size,30);
  assert.ok(!JSON.stringify(board).includes('student1'));
  assert.equal((await call('history', teacher)).rows.length, 30);
  assert.equal((await call('history', { ...teacher, key: other })).rows.length, 0);
  assert.equal((await call('history', { ...teacher, classId: 2 })).rows.length, 0);
});

test('KST March cutover and April purge on disk after downtime', async (t) => {
  const { call, create, teacher, count, set, reboot, advance } = setup(t);
  const march = Date.parse('2026-03-01T00:00:00+09:00');
  const april = Date.parse('2026-04-01T00:00:00+09:00');
  assert.equal(expiry(march - 1), april);
  assert.equal(expiry(march), Date.parse('2027-04-01T00:00:00+09:00'));
  for (const when of [march - 60000, march]) {
    set(when);
    const { code } = await create();
    const { token } = await call('join', { code, num: 7 });
    const host = { code, key: teacher.key };
    await call('start', host);
    advance(10000);
    await call('stop', host);
    await call('finish', { code, num: 7, token, correct: 1, answered: 3, misses: '2' });
    advance(900000);
    await assert.rejects(call('board', host), { status: 410 });
  }
  set(april - 1);
  const previous = () => call('history', { ...teacher, previous: true });
  assert.equal((await previous()).rows.length, 1);
  assert.equal(count(), 2);
  set(april);
  assert.equal((await previous()).rows.length, 0);
  reboot();
  assert.equal(count(), 1);
  assert.equal((await call('history', teacher)).rows[0].correct, 1);
});

test('running process removes last school year at midnight, no requests needed', async (t) => {
  const april = Date.parse('2026-03-31T15:00:00Z');
  let clock = Date.parse('2026-02-27T00:00:00Z');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dir = mkdtempSync(join(tmpdir(), 'quiz-purge-'));
  const path = join(dir, 'summary.sqlite');
  const key = randomUUID();
  const server = createRooms({
    path,
    keys: [key],
    banks: new Map([['a', Array(50).fill(1)]]),
    now: () => clock,
  });
  const db = new DatabaseSync(path, { readOnly: true });
  t.after(() => {
    server.close();
    db.close();
    rmSync(dir, { recursive: true });
  });
  const request = (action, body) => server.request(action, body, undefined, actor(body));
  const { code } = await request('create', { key, classId: 1, bank: 'a', minutes: 3, size: 5 });
  const { token } = await request('join', { code, num: 5 });
  await request('start', { key, code });
  clock += 15000;
  const submit = request('finish', { code, num: 5, token, answered: 5, correct: 3, misses: '2' });
  t.mock.timers.tick(250);
  await submit;
  const count = () => db.prepare('SELECT count(*) n FROM results').get().n;
  clock = april - 1;
  t.mock.timers.tick(86400000);
  assert.equal(count(), 1);
  clock = april;
  t.mock.timers.tick(1);
  assert.equal(count(), 0);
});

test('cache reuse, isolation, invalidation on commit and per-student detail', async (t) => {
  const { call, create, teacher, advance, other, count } = setup(t);
  const get = () => call('history', teacher);
  const first = await get();
  assert.equal((await get()).rows, first.rows);
  advance(10001);
  assert.notEqual((await get()).rows, first.rows);
  for (let i = 1; i <= 2; i++) {
    const { code } = await create();
    const { token } = await call('join', { code, num: 7 });
    await call('start', { key: teacher.key, code });
    advance(5000);
    const body = { code, num: 7, token, answered: 10, correct: 8 };
    await assert.rejects(call('finish', { ...body, misses: '1' }), { status: 400 });
    await assert.rejects(call('finish', { ...body, misses: '02' }), { status: 400 });
    assert.equal(count(), i - 1);
    await call('finish', { ...body, misses: '2' });
    const { rows } = await get();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sessions, i);
    assert.deepEqual(rows[0].types[0].slice(0, 5), [1, 10 * i, 2 * i, 10, 2]);
  }
  const query = { ...teacher, num: 7 };
  const detail = await call('history', query);
  assert.equal(detail.rows.length, 2);
  assert.deepEqual(detail.rows[0].types, [[1, 10, 2]]);
  for (const scope of [{ num: 8 }, { classId: 2 }, { key: other }, { previous: true }]) {
    assert.equal((await call('history', { ...query, ...scope })).rows.length, 0);
  }
});

test('late join uses the original deadline, resume requires a matching token and final analytics stay private', async (t) => {
  const { call, create, teacher, advance, count } = setup(t);
  const { code, order } = await create();
  const host = { key: teacher.key, code };
  const first = await call('join', { code, num: 1 });
  const start = await call('start', host);
  advance(65000);
  const seat = { code, num: 7, late: true };
  const preview = await call('preview', seat);
  assert.deepEqual(preview.order, order);
  const joined = await call('join', seat);
  assert.equal(joined.end, start.end);
  assert.equal(joined.start, start.start);
  await assert.rejects(call('join', seat), { status: 409 });
  await assert.rejects(call('state', { ...seat, token: first.token }), { status: 403 });
  const auth = { ...seat, token: joined.token };
  await call('score', { ...auth, score: 10 });
  const state = await call('state', auth);
  assert.equal(state.submitted, false);
  assert.equal(state.end, start.end);
  assert.equal(state.players, undefined);
  const active = await call('board', host);
  assert.equal(active.players[1].late, true);
  assert.equal(active.players[1].types, undefined);
  assert.equal(count(), 0);
  await call('stop', host);
  await assert.rejects(call('preview', seat), { status: 409 });
  await assert.rejects(call('join', { ...seat, num: 8 }), { status: 409 });
  await call('finish', { ...auth, answered: 3, correct: 1, misses: '2' });
  assert.equal((await call('state', auth)).submitted, true);
  const board = await call('board', host);
  assert.deepEqual(board.players[1].types, [[1, 3, 2]]);
  assert.equal((await call('board', { ...host, seen: 1 })).unchanged, true);
  await call('finish', { code, num: 1, token: first.token, answered: 0, correct: 0, misses: '' });
  assert.equal((await call('board', { ...host, seen: 1 })).players.length, 2);
  assert.equal(count(), 2);
  advance(900000);
  await assert.rejects(call('state', auth), { status: 410 });
});

test('same number or leaked seat token is insufficient after a login change', async (t) => {
  const { call, create, teacher, advance } = setup(t);
  const { code } = await create();
  const seat = { code, num: 7 };
  const joined = await call('join', seat);
  const host = { code, key: teacher.key };
  await call('start', host);
  advance(5000);
  const body = {
    ...seat,
    token: joined.token,
    score: 20,
    answered: 10,
    correct: 8,
    misses: '2',
    account: 'student7',
  };
  for (const user of [
    { ...actor(seat), id: 'different' },
    actor({ num: 8 }),
    { ...actor(seat), group: 'other' },
  ]) {
    for (const action of ['state', 'score', 'wait', 'finish']) {
      await assert.rejects(call(action, body, undefined, user), { status: 403 });
    }
  }
  await assert.rejects(call('join', { code, num: 8, late: true }, undefined, actor(seat)), { status: 403 });
  await assert.rejects(call('board', host, undefined, { ...actor(host), id: 'second-teacher' }), {
    status: 403,
  });
  await assert.rejects(call('history', teacher, undefined, actor(seat)), { status: 403 });
  const own = await call('join', { code, num: 8, late: true });
  assert.notEqual(own.token, joined.token);
  await call('finish', body);
  const { players } = await call('board', host);
  assert.equal(players[0].score, 80);
  assert.equal(players[1].score, 0);
  assert.deepEqual(
    (await call('history', teacher, undefined, { ...actor(host), id: 'second-teacher' })).rows,
    [],
  );
});

test('class invitation can be refused, reopened, withdrawn and closed by finishing the quiz', async (t) => {
  const { call, teacher, create, advance, count } = setup(t);
  const { code } = await create();
  const host = { key: teacher.key, code };
  const student = actor({ num: 7 });
  const inbox = (body = {}, user = student, signal) => call('watch', body, signal, user);
  const empty = { invitation: null };
  assert.deepEqual(await inbox(), empty);
  const pending = inbox({ seen: '' });
  await assert.rejects(call('invite', host, undefined, student), { status: 403 });
  await call('invite', host);
  const first = (await pending).invitation;
  assert.equal(first.code, code);
  assert.equal(first.key, undefined);
  assert.deepEqual(await inbox({}, { ...student, group: 'elsewhere' }), empty);
  await assert.rejects(inbox({}, actor(host)), { status: 403 });
  await call('decline', { id: first.id }, undefined, student);
  assert.deepEqual(await inbox(), empty);
  assert.equal((await inbox({}, actor({ num: 2 }))).invitation.id, first.id);
  await call('invite', host);
  const second = (await inbox()).invitation;
  assert.notEqual(second.id, first.id);
  await call('decline', { id: first.id }, undefined, student);
  assert.equal((await inbox()).invitation.id, second.id);
  const listening = inbox({ seen: second.id });
  await call('withdraw', host);
  assert.deepEqual(await listening, empty);
  await call('join', { code, num: 7 });
  await call('start', host);
  advance(6000);
  await call('invite', host);
  assert.deepEqual(await inbox(), empty);
  assert.equal((await inbox({}, actor({ num: 2 }))).invitation.code, code);
  await call('stop', host);
  assert.deepEqual(await inbox({}, actor({ num: 2 })), empty);
  await assert.rejects(call('invite', host), { status: 409 });
  assert.equal(count(), 0);
});

test('the latest invitation replaces its predecessor, expires and never writes a result', async (t) => {
  const { call, teacher, create, advance, count } = setup(t);
  const one = await create(),
    two = await create();
  const first = { key: teacher.key, code: one.code },
    second = { ...first, code: two.code };
  const watch = (body = {}, signal) => call('watch', body, signal, actor({ num: 7 }));
  const cancel = new AbortController();
  const waiting = watch({ seen: '' }, cancel.signal);
  cancel.abort();
  assert.deepEqual(await waiting, { invitation: null });
  await call('invite', first);
  const before = (await watch()).invitation;
  const replacing = watch({ seen: before.id });
  await call('invite', second);
  assert.equal((await replacing).invitation.code, two.code);
  await call('withdraw', first);
  assert.equal((await watch()).invitation.code, two.code);
  assert.equal((await call('board', first)).inviting, false);
  advance(1800000);
  assert.deepEqual(await watch(), { invitation: null });
  assert.equal(count(), 0);
});

test('jump positions stay in the active room, exclude self, expire and never reach results', async (t) => {
  const { call, teacher, advance, count } = setup(t);
  const { code } = await call('create', { ...teacher, bank: 'a', size: 10, minutes: 5, jump: true });
  const join = async (num) => ({
    code, num, token: (await call('join', { code, num })).token,
    score: 10, height: 5, peak: 20, x: 400, y: 11900,
  });
  const one = await join(1), two = await join(4);
  const host = { key: teacher.key, code };
  await call('start', host);
  advance(4000);
  await assert.rejects(call('score', { ...one, token: two.token }), { status: 403 });
  assert.equal((await call('score', one)).peers, '');
  const peers = async () => Buffer.from((await call('score', two)).peers, 'base64');
  assert.deepEqual([...await peers()], [1, 1, 144, 46, 124]);
  assert.ok((await call('board', host)).players.every(p => !('point' in p)));
  advance(15001);
  for (const x of [-2, 4001, 0.2, '7', null]) await call('score', { ...one, x });
  assert.equal((await peers()).length, 0);
  assert.equal(count(), 0);
  await call('stop', host);
  assert.equal((await call('score', one)).peers, undefined);
});

test('only the host can extend an active timer once per observed end, then stop', async t => {
  const { call, create, teacher, advance } = setup(t);
  const { code } = await create();
  const host = { code, key: teacher.key };
  const { token } = await call('join', { code, num: 1 });
  const seat = { code, num: 1, token };
  const { end } = await call('start', host);
  const extend = { ...host, extendFrom: end };
  advance(4000);
  await assert.rejects(call('start', { ...seat, extendFrom: end }), { status: 403 });
  const waiting = call('wait', { ...seat, end });
  const changed = await call('start', extend);
  assert.equal(changed.end, end + 60000);
  assert.equal((await waiting).end, changed.end);
  assert.equal((await call('start', extend)).end, changed.end);
  assert.equal((await call('state', seat)).end, changed.end);
  const stopped = await call('stop', host);
  assert.ok(stopped.end < end && stopped.clockVersion > changed.clockVersion);
  await assert.rejects(call('start', extend), { status: 409 });
});

test('Hansan course follows the room, including recovery, high scores and peer coordinates', async t => {
  const { call, teacher, advance } = setup(t);
  const params = { ...teacher, bank: 'a', size: 5, minutes: 5, jump: true, course: 'hansan-v2' };
  await assert.rejects(call('create', { ...params, jump: false }));
  await assert.rejects(call('create', { ...params, course: 'unknown' }));
  const { code } = await call('create', params);
  const join = async num => {
    const seat = { num, code };
    assert.equal((await call('preview', seat)).course, params.course);
    const room = await call('join', seat);
    assert.equal(room.course, params.course);
    return { ...seat, token: room.token, score: 10, height: 8000, peak: 12000, x: 200, y: 28000 };
  };
  const a = await join(1), b = await join(2);
  const host = { key: teacher.key, code };
  await call('start', host);
  advance(4000);
  assert.equal((await call('state', a)).course, params.course);
  await call('score', a);
  const points = Buffer.from((await call('score', b)).peers, 'base64');
  assert.equal(points.readUInt16BE(3), a.y);
  await assert.rejects(call('score', { ...a, peak: 36001 }));
  await call('stop', host);
  await call('finish', { ...a, answered: 1, correct: 1, misses: '0' });
  assert.equal((await call('board', host)).players[0].peak, a.peak);
});

test('jump rounds accumulate score and mistakes, persisting only the final result', async t => {
  const {call, teacher, advance, count} = setup(t);
  const {code} = await call('create', {...teacher, bank:'a', jump:true, size:5, minutes:5});
  const {token} = await call('join', {code, num:1});
  const seat = {num:1, token, code, height:200, peak:360};
  const host = {key:teacher.key,code};
  await call('start',host);
  advance(90000);
  await call('score',{...seat,score:600});
  assert.equal(count(),0);
  await call('stop',host);
  await call('finish',{...seat,answered:101,correct:60,misses:'19'});
  const player=(await call('board',host)).players[0];
  assert.equal(player.score,600);
  assert.deepEqual(player.types,[[1,101,41]]);
  assert.equal(count(),1);
});

test('same account transfers its seat, cancels the old wait, and rejects stale writes and racing joins', async t => {
  const { call, create, teacher, advance, count } = setup(t);
  const {code} = await create();
  const seat = { code, num: 1 }, host = { code, key: teacher.key };
  const transfer = async () => {
    const { round, generation } = await call('preview', seat);
    return { ...seat, round, generation, transfer: true, late: true };
  };
  const original = await call('join', await transfer());
  const old = {...seat, token: original.token};
  const {end} = await call('start', host);
  advance(5000);
  const resume = 'a'.repeat(80);
  await call('score', {...old,score:10,resume});
  const waiting = assert.rejects(call('wait',{...old,end}),{status:412});
  const request = await transfer();
  await assert.rejects(call('join', request, undefined, {...actor(seat),id:'another'}), {status:403});
  await assert.rejects(call('join', request, undefined, {...actor(seat),group:'other'}), {status:403});
  const next = await call('join', request);
  await waiting;
  assert.notEqual(next.token, old.token);
  assert.equal(next.resume,resume);
  assert.equal(next.end,end);
  assert.equal(next.score,10);
  assert.equal(next.useLocal,false);
  await assert.rejects(call('join',request),{status:412});
  await assert.rejects(call('state',old),{status:412});
  await assert.rejects(call('score',{...old,score:100}),{status:412});
  const local = await call('join',{...await transfer(), previous:next.token});
  assert.ok(local.useLocal);
  const current = {...seat,token:local.token};
  const board=await call('board',host);
  assert.equal(board.players.length,1);
  assert.equal(board.players[0].score,10);
  assert.equal(board.players[0].resume,undefined);
  assert.equal(count(),0);
  await call('stop',host);
  await assert.rejects(call('finish',{...old,correct:1,answered:1,misses:'0'}),{status:412});
  await call('finish',{...current,correct:1,answered:2,misses:'1'});
  assert.equal(count(),1);
  assert.equal((await call('preview',seat)).submitted,true);
  await assert.rejects(call('join',{...request,generation:local.generation}),{status:409});
});

test('only teacher board gets the verified name, never a submitted label or historical record',async t=>{
  const {call,create,teacher,advance}=setup(t);
  const {code}=await create(),host={...teacher,code},seat={code,num:1,quizName:'가짜 이름'};
  const student={...actor(seat),quizName:'달토끼'};
  const joined=await call('join',seat,undefined,student);
  assert.equal(joined.quizName,undefined);
  assert.equal((await call('board',host)).players[0].quizName,'달토끼');
  await call('start',host);advance(4100);
  const answer=await call('finish',{...seat,token:joined.token,correct:10,answered:10,misses:'0'},undefined,{...student,quizName:'은하수'});
  assert.equal(answer.quizName,undefined);
  assert.equal((await call('board',host)).players[0].quizName,'은하수');
  assert.doesNotMatch(JSON.stringify(await call('history',teacher)),/은하수|달토끼|가짜 이름/);
});

test('number-only room never returns a profile or pen name on teacher or resumed boards',async t=>{
  const {call,teacher,advance}=setup(t);
  const {code}=await call('create',{...teacher,bank:'a',size:10,minutes:5,numbersOnly:true});
  const seat={code,num:2},host={key:teacher.key,code},student={...actor(seat),quizName:'은하수'};
  const joined=await call('join',seat,undefined,student);
  assert.equal(joined.numbersOnly,true);
  await call('start',host);advance(4100);
  for(const action of ['score','finish']){
    await call(action,{...seat,token:joined.token,score:10,answered:10,correct:10,misses:'0'},undefined,student);
    const board=await call('board',host);
    assert.equal(board.numbersOnly,true);
    assert.ok(!JSON.stringify(board).includes('은하수'));
  }
});

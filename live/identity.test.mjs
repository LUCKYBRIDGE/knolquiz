import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIdentity } from './identity.mjs';

test('session verification is account, class and number scoped, even on a shared device', async () => {
  let calls = 0,
    time = 0;
  const sessions = new Map();
  const identify = createIdentity('https://story.example.test', {
    now: () => time,
    fetcher: async (url, options) => {
      calls++;
      assert.equal(url.pathname, '/api/v1/class/me');
      assert.equal(options.redirect, 'error');
      assert.ok(!options.headers.cookie.includes('unrelated'));
      const data = sessions.get(options.headers.cookie);
      return Response.json({ success: !!data, data }, { status: data ? 200 : 401 });
    },
  });
  const a = '__Host-knolstory-next-session=a',
    b = '__Host-knolstory-next-session=b';
  const user = { role: 'student', account: { id: 'account-seven' }, student: { classId: 'C', number: 7 } };
  sessions.set(a, user);
  await assert.rejects(identify('', 'identity'), { status: 401 });
  await assert.rejects(identify(a + '; ' + a, 'identity'), { status: 401 });
  assert.equal(calls, 0);
  const first = await identify('unrelated=x; ' + a, 'identity');
  assert.equal(first.num, 7);
  assert.equal(first.scope.length, 64);
  assert.equal(first.localKey.length, 64);
  assert.ok(!JSON.stringify(first).includes('account-seven'));
  await identify(a, 'wait');
  await identify(a, 'score');
  assert.equal(calls, 1);
  time = 60001;
  await identify(a, 'idle-watch');
  assert.equal(calls, 1);
  await identify(a, 'score');
  assert.equal(calls, 2);
  await identify(a, 'peek');
  assert.equal(calls, 3);
  time += 300001;
  await identify(a, 'idle-watch');
  assert.equal(calls, 4);
  sessions.set(b, user);
  const again = await identify(b, 'identity');
  assert.equal(first.scope, again.scope);
  assert.equal(first.localKey, again.localKey);
  for (const next of [
    { account: { id: 'different' } },
    { student: { number: 8, classId: 'C' } },
    { student: { number: 7, classId: 'D' } },
  ]) {
    sessions.set(b, { ...user, ...next });
    const changed = await identify(b, 'identity');
    assert.notEqual(first.scope, changed.scope);
    assert.notEqual(first.localKey, changed.localKey);
  }
  sessions.set(b, { role: 'member', account: { id: 'other' } });
  await assert.rejects(identify(b, 'identity'), { status: 403 });
  sessions.delete(a);
  await assert.rejects(identify(a, 'finish'), { status: 401 });
  await assert.rejects(identify(a, 'score'), { status: 401 });
});

test('only use the verified quiz alias or an editable pen name from older Story servers', async () => {
  let fields={quizName:'달토끼',authorName:'은하수',authorNameEditable:true};
  const identify=createIdentity('https://story.example.test',{fetcher:async()=>Response.json({success:true,
    data:{role:'student',account:{id:'s'},student:{number:7,name:'비공개',classId:'c',...fields}}})});
  const name=async()=> (await identify('__Host-knolstory-next-session=test','join')).quizName;
  assert.equal(await name(),'달토끼');
  fields={authorName:'은하수',authorNameEditable:true};
  assert.equal(await name(),'은하수');
  for (const value of [{quizName:'',authorName:'은하수',authorNameEditable:true},{authorName:'비공개',authorNameEditable:true},
    {authorName:'7번 비공개',authorNameEditable:false},{quizName:'<img>'},{}]){
    fields=value;
    assert.equal(await name(),undefined);
  }
});

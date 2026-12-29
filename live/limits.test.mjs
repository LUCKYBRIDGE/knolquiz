import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientAddress, createLimits, LIMITS } from './limits.mjs';

test('a full table never refuses other visitors', () => {
  const limits = createLimits({ play: 1, invite: 1, address: 2, rejected: 1 }, 2);
  assert.ok(limits.add('address', 'a'));
  assert.ok(limits.add('play', 's1'));
  assert.ok(limits.add('play', 's1'));
  assert.ok(limits.add('address', 'b'));
  assert.ok(limits.add('address', 'c'));
  assert.equal(limits.add('address', 'd'), false);
  assert.ok(limits.add('address', 'a'));
  limits.reset();
  assert.ok(limits.add('address', 'd'));
});
test('forwarded address is used only when trusted and valid', () => {
  const req = (ip) => ({ headers: { 'x-knolstory-client-ip': ip }, socket: { remoteAddress: '10.0.0.2' } });
  assert.equal(clientAddress(req('203.0.113.9'), true), '203.0.113.9');
  assert.equal(clientAddress(req('203.0.113.9'), false), '10.0.0.2');
  assert.equal(clientAddress(req('not-an-ip'), true), '10.0.0.2');
  assert.equal(clientAddress(req(undefined), true), '10.0.0.2');
});
test('sessions behind one proxy are limited separately and invitations do not spend play', async (t) => {
  let lookups = 0;
  const story = http.createServer((req, res) => {
    lookups++;
    const number = Number(req.headers.cookie?.match(/session=student-(\d+)$/)?.[1]);
    res.writeHead(number ? 200 : 401, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        success: !!number,
        data: { role: 'student', account: { id: 'a' + number }, student: { classId: 'C', number } },
      }),
    );
  });
  await new Promise((resolve) => story.listen(0, '127.0.0.1', resolve));
  const probe = http.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const directory = mkdtempSync(join(tmpdir(), 'quiz-limits-'));
  const origin = 'http://127.0.0.1:' + story.address().port;
  const child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
    env: {
      PATH: process.env.PATH, PORT: port, QUIZ_AUTH: 'story', QUIZ_ORIGIN: origin,
      QUIZ_STORY_ORIGIN: origin, QUIZ_DATA_DIR: directory, QUIZ_TRUST_CLIENT_IP: '1',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    child.kill();
    await new Promise((resolve) => child.once('exit', resolve));
    story.close();
    rmSync(directory, { recursive: true });
  });
  await new Promise((resolve) => child.stdout.once('data', resolve));
  const call = async (action, name, ip = '203.0.113.9') =>
    (
      await fetch(`http://127.0.0.1:${port}/api/together/${action}`, {
        method: 'POST',
        headers: {
          origin, 'content-type': 'application/json', 'x-knolstory-client-ip': ip,
          ...(name ? { cookie: 'knolstory-next-session=' + name } : {}),
        },
        body: '{}',
      })
    ).status;
  const many = (count, ...args) => Promise.all(Array.from({ length: count }, () => call(...args)));
  // decline without an open invitation is a cheap 200.
  assert.ok((await many(LIMITS.invite, 'decline', 'student-1')).every((s) => s === 200));
  assert.equal(await call('decline', 'student-1'), 429);
  assert.ok((await many(LIMITS.play, 'identity', 'student-1')).every((s) => s === 200));
  assert.equal(await call('identity', 'student-1'), 429);
  assert.equal(await call('identity', 'student-2'), 200);
  assert.equal(await call('decline', 'student-2'), 200);
  // Refused sessions stop reaching the login server, for that address only.
  for (let i = 0; i < LIMITS.rejected; i += 100)
    await Promise.all(Array.from({ length: 100 }, (_, j) => call('identity', `bad-${i + j}`)));
  const before = lookups;
  assert.equal(await call('identity', 'bad-new'), 429);
  assert.equal(lookups, before);
  assert.equal(await call('identity', 'student-3', '203.0.113.10'), 200);
});

// Jump-class load rehearsal. Never point it at the live service.
//   node live/load-check.mjs 300 [seconds]     mock login server, temporary DB, local server
//   QUIZ_LOAD_URL=http://quiz:5189 node ...    an isolated container that uses `load-check.mjs mock` as api:4000
import http from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PER_CLASS = 30;
// Cookie value: <role>-<class>-<number>
function mock(port, host) {
  const server = http.createServer(async (req, res) => {
    const [, role, group, number] = req.headers.cookie?.match(/session=(\w+)-(\d+)-(\d+)$/) || [];
    await sleep(8);
    res.writeHead(role ? 200 : 401, { 'content-type': 'application/json' });
    const student = role === 'student';
    res.end(
      JSON.stringify({
        success: !!role,
        data: role && {
          role,
          account: { id: [role, group, number].join('-') },
          ...(student
            ? { student: { classId: 'C' + group, number: Number(number) } }
            : { classroom: { id: 'C' + group } }),
        },
      }),
    );
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}
if (process.argv[2] === 'mock') await mock(4000, '0.0.0.0');
else await main(Number(process.argv[2] || 300), Number(process.argv[3] || 40));

async function main(total, seconds) {
  let base = process.env.QUIZ_LOAD_URL;
  let origin = 'https://knolquiz.com';
  let cookieName = '__Host-knolstory-next-session';
  let cleanup = () => {};
  if (base && !/^http:\/\/(quiz|localhost|127\.0\.0\.1):\d+$/.test(base)) throw Error('Isolated targets only');
  if (!base) {
    const story = await mock(0, '127.0.0.1');
    const port = 20000 + Math.floor(Math.random() * 20000);
    const directory = mkdtempSync(join(tmpdir(), 'quiz-load-'));
    origin = 'http://127.0.0.1:' + story.address().port;
    cookieName = 'knolstory-next-session';
    base = 'http://127.0.0.1:' + port;
    const child = spawn(process.execPath, [new URL('./server.mjs', import.meta.url).pathname], {
      env: {
        PATH: process.env.PATH, PORT: port, QUIZ_AUTH: 'story', QUIZ_ORIGIN: origin,
        QUIZ_STORY_ORIGIN: origin, QUIZ_DATA_DIR: directory, QUIZ_TRUST_CLIENT_IP: '1',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((resolve) => child.stdout.once('data', resolve));
    cleanup = async () => {
      child.kill();
      await new Promise((resolve) => child.once('exit', resolve));
      story.close();
      rmSync(directory, { recursive: true });
    };
  }
  const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
  const stats = {};
  function call(action, session, body = {}, limit = action === 'wait' || action === 'watch' ? 35000 : 8000) {
    const started = performance.now();
    const entry = (stats[action] ??= { times: [], status: {} });
    const done = (status) => {
      entry.status[status] = (entry.status[status] || 0) + 1;
      entry.times.push(performance.now() - started);
    };
    return new Promise((resolve) => {
      const req = http.request(
        `${base}/api/together/${action}`,
        {
          agent,
          method: 'POST',
          signal: AbortSignal.timeout(limit),
          headers: {
            origin,
            'content-type': 'application/json',
            cookie: `${cookieName}=${session}`,
            // The whole school behind one address.
            'x-knolstory-client-ip': '203.0.113.9',
          },
        },
        (res) => {
          let text = '';
          res.on('data', (chunk) => (text += chunk));
          res.on('error', () => {});
          res.on('end', () => {
            done(res.statusCode);
            resolve(res.statusCode === 200 ? JSON.parse(text) : null);
          });
        },
      );
      req.on('error', (error) => {
        done(error.name === 'AbortError' || error.name === 'TimeoutError' ? 'timeout' : error.code || 'error');
        resolve(null);
      });
      req.end(JSON.stringify(body));
    });
  }
  let running = true;
  const background = [];
  const classes = Array.from({ length: Math.ceil(total / PER_CLASS) }, (_, i) => i + 1);
  const startedAt = Date.now();
  const rooms = await Promise.all(
    classes.map(async (group) => {
      await sleep(Math.random() * 2000);
      const teacher = `teacher-${group}-0`;
      const { scope } = (await call('identity', teacher)) || {};
      const room = await call('create', teacher, {
        scope, classId: 1, bank: 'gugudan-2to9.csv', jump: true, size: 30, minutes: 15,
      });
      return { group, teacher, scope, code: room?.code, students: [] };
    }),
  );
  // Classes arrive within ten seconds.
  await Promise.all(
    Array.from({ length: total }, async (_, i) => {
      const room = rooms[Math.floor(i / PER_CLASS)];
      const num = (i % PER_CLASS) + 1;
      const session = `student-${room.group}-${num}`;
      await sleep(Math.random() * 10000);
      const user = await call('identity', session);
      const seat = { scope: user?.scope, code: room.code, num };
      await call('preview', session, seat);
      const joined = await call('join', session, seat);
      const student = { session, auth: { ...seat, token: joined?.token } };
      if (joined) room.students.push(student);
      // Another service left open on the same login.
      background.push(
        (async () => {
          while (running) if (!(await call('watch', session, { seen: '' }))) await sleep(3000);
        })(),
      );
    }),
  );
  await Promise.all(rooms.map((r) => call('start', r.teacher, { scope: r.scope, code: r.code })));
  await sleep(4200);
  const resume = randomBytes(420).toString('base64');
  const end = Date.now() + seconds * 1000;
  await Promise.all(
    rooms.flatMap((r) => [
      (async () => {
        while (Date.now() < end) {
          await call('board', r.teacher, { scope: r.scope, code: r.code });
          await sleep(4000);
        }
      })(),
      ...r.students.map(async ({ session, auth }) => {
        let roundEnd = 0;
        background.push(
          (async () => {
            while (running) {
              const state = await call('wait', session, { ...auth, end: roundEnd });
              if (state) roundEnd = state.end;
              else if (running) await sleep(3000);
              if (state?.end && state.now >= state.end) return;
            }
          })(),
        );
        await sleep(Math.random() * 5000);
        while (Date.now() < end) {
          await call('score', session, {
            ...auth, resume, score: 0, x: 100, y: 200, height: 100, peak: 100,
          });
          await sleep(5000);
        }
      }),
    ]),
  );
  // Every class ends at the same moment: all results arrive together.
  await Promise.all(rooms.map((r) => call('stop', r.teacher, { scope: r.scope, code: r.code })));
  const finishing = performance.now();
  let saved = 0;
  await Promise.all(
    rooms.flatMap((r) =>
      r.students.map(async ({ session, auth }) => {
        for (let delay = 1000, i = 0; i < 6; i++, delay *= 2) {
          const ok = await call('finish', session, {
            ...auth, height: 100, peak: 100, correct: 0, answered: 0, misses: '',
          });
          if (ok) return saved++;
          await sleep(delay);
        }
      }),
    ),
  );
  const finishMs = Math.round(performance.now() - finishing);
  running = false;
  const report = Object.fromEntries(
    Object.entries(stats).map(([name, { times, status }]) => {
      times.sort((a, b) => a - b);
      const at = (q) => Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]);
      return [name, name === 'wait' || name === 'watch' ? { status } : { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), status }];
    }),
  );
  console.log(JSON.stringify({ students: total, joined: rooms.reduce((n, r) => n + r.students.length, 0), saved, finishMs, elapsedSec: Math.round((Date.now() - startedAt) / 1000) }));
  for (const [name, row] of Object.entries(report)) console.log(name.padEnd(9), JSON.stringify(row));
  agent.destroy();
  await cleanup();
  process.exit(saved === total ? 0 : 1);
}

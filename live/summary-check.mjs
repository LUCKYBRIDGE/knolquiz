// Standalone fixture. Never opens the service database.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createRooms, expiry } from './rooms.mjs';
import { pack } from './analysis.mjs';
const dir = mkdtempSync(join(tmpdir(), 'quiz-summary-'));
const path = join(dir, 'fixture.sqlite');
const key = randomUUID();
const teacher = { role: 'teacher', id: 'teacher', group: 'class' };
const credential = createHash('sha256').update(key).digest('hex');
const owner = createHash('sha256')
  .update(JSON.stringify([credential, teacher.id, teacher.group]))
  .digest('hex');
const now = () => Date.parse('2026-12-29T08:00:00+09:00');
const service = createRooms({ path, keys: [key], banks: new Map(), now });
const db = new DatabaseSync(path);
try {
  const stmt = db.prepare('INSERT INTO results VALUES(?,?,?,?,?,?,?,?,?,?,?,?,NULL)');
  const types = pack(
    Array.from({ length: 30 }, (_, i) => i % 8),
    '11110000',
    26,
  );
  db.exec('BEGIN');
  for (let i = 0; i < 100; i++) {
    const started = now() - i * 86400000;
    for (let num = 1; num <= 30; num++)
      stmt.run(
        owner,
        1,
        started,
        String(i),
        'gugudan-2to9.csv',
        30,
        num,
        260,
        26,
        30,
        expiry(started),
        types,
      );
  }
  db.exec('COMMIT');
  const old = db
    .prepare(
      'SELECT started,bank,size,num,score,correct,answered,expires FROM results WHERE owner=? AND classId=? AND expires>? ORDER BY started DESC,num',
    )
    .all(owner, 1, now());
  const before = performance.now();
  const first = await service.request('history', { key, classId: 1 }, undefined, teacher);
  const after = performance.now();
  const again = await service.request('history', { key, classId: 1 }, undefined, teacher);
  const end = performance.now();
  assert.equal(first.rows, again.rows);
  assert.equal(first.rows.length, 30);
  assert.equal(first.rows[0].sessions, 100);
  const bytes = (rows) => Buffer.byteLength(JSON.stringify({ now: now(), rows }));
  console.log({
    lessons: 100,
    students: 30,
    oldBytes: bytes(old),
    summaryBytes: bytes(first.rows),
    firstMs: after - before,
    cachedMs: end - after,
  });
} finally {
  db.close();
  service.close();
  rmSync(dir, { recursive: true });
}

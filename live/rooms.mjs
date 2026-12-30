import { createInvitations } from './invitations.mjs';
import { pack, unpack, summarize } from './analysis.mjs';
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const minute = 60000;
const token = () => randomBytes(24).toString('hex');
const digest = (key) => createHash('sha256').update(key).digest('hex');
const valid = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
function requireThat(condition, status = 400) {
  if (!condition) throw Object.assign(new Error('Invalid request'), { status });
}

// Korean academic year starts in March. Keep February results through March.
export function expiry(time) {
  const kst = new Date(time + 9 * 3600000);
  return Date.UTC(kst.getUTCFullYear() + Number(kst.getUTCMonth() >= 2), 3, 1, -9);
}

export function createRooms({ path, keys, banks, now = Date.now }) {
  const owners = new Set(keys.map(digest));
  const rooms = new Map();
  const invitations = createInvitations(now);
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA secure_delete=ON;
    PRAGMA journal_mode=DELETE;
    CREATE TABLE IF NOT EXISTS results(
      owner TEXT, classId INTEGER, started INTEGER, room TEXT, bank TEXT, size INTEGER,
      num INTEGER, score INTEGER, correct INTEGER, answered INTEGER, expires INTEGER,
      PRIMARY KEY(room,num));
    CREATE INDEX IF NOT EXISTS by_class ON results(owner,classId,started DESC);
    CREATE INDEX IF NOT EXISTS by_expiry ON results(expires);`);
  if (
    !db
      .prepare('PRAGMA table_info(results)')
      .all()
      .some((col) => col.name === 'skills')
  )
    db.exec('ALTER TABLE results ADD COLUMN skills BLOB');
  if (
    !db
      .prepare('PRAGMA table_info(results)')
      .all()
      .some((c) => c.name === 'peak')
  )
    db.exec('ALTER TABLE results ADD COLUMN peak INTEGER');
  const cache = new Map();
  const purge = db.prepare('DELETE FROM results WHERE expires<=?');
  const scope = 'FROM results WHERE owner=? AND classId=? AND expires>? AND started>=? AND started<?';
  const summary = db.prepare(
    `SELECT started,bank,num,correct,answered,expires,skills ${scope} ORDER BY started DESC`,
  );
  const history = db.prepare(
    `SELECT started,bank,size,num,score,correct,answered,expires,skills,peak ${scope} AND num=? ORDER BY started DESC`,
  );
  const insert = db.prepare(
    'INSERT OR IGNORE INTO results(owner,classId,started,room,bank,size,num,score,correct,answered,expires,skills,peak) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
  );
  const pending = [];
  let flushTimer;
  function flush() {
    clearTimeout(flushTimer);
    const batch = pending.splice(0);
    if (!batch.length) return;
    try {
      db.exec('BEGIN');
      for (const { r, p, correct, answered, skills } of batch) {
        requireThat(r.expires > now(), 410);
        insert.run(
          r.owner,
          r.classId,
          r.start,
          r.id,
          r.bank,
          r.size,
          p.num,
          correct * 10,
          correct,
          answered,
          r.expires,
          skills,
          r.jump ? p.peak : null,
        );
      }
      db.exec('COMMIT');
      for (const { r, p, correct, answered, skills, resolve } of batch) {
        cache.delete([r.owner, r.classId, r.expires].join(':'));
        delete p.resume;
        Object.assign(p, { correct, answered, skills, score: correct * 10 });
        resolve();
      }
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      for (const item of batch) item.reject(error);
    }
  }
  function save(r, p, correct, answered, skills) {
    if (!pending.length) flushTimer = setTimeout(flush, 250);
    return new Promise((resolve, reject) =>
      pending.push({ r, p, correct, answered, skills, resolve, reject }),
    );
  }
  function wake(r) {
    for (const done of r.waiters) done();
  }
  function sweep() {
    const time = now();
    for (const [key, entry] of cache) if (entry.until <= time) cache.delete(key);
    for (const [code, r] of rooms) {
      if (time >= r.expires || time >= (r.end ? r.end + 15 * minute : r.created + 30 * minute)) {
        invitations.close(r);
        rooms.delete(code);
        wake(r);
      }
    }
  }
  let deletion;
  function clean() {
    purge.run(now());
    cache.clear();
    sweep();
    const date = new Date(now() + 9 * 3600000);
    const april = Date.UTC(date.getUTCFullYear() + Number(date.getUTCMonth() >= 3), 3, 1, -9);
    deletion = setTimeout(clean, Math.min(86400000, Math.max(1, april - now()))).unref();
  }
  clean();
  const timer = setInterval(sweep, minute).unref();
  function active(code) {
    const r = rooms.get(code);
    requireThat(
      r && now() < r.expires && now() < (r.end ? r.end + 15 * minute : r.created + 30 * minute),
      410,
    );
    return r;
  }
  const info = (r) => ({
    code: r.code,
    bank: r.bank,
    jump: r.jump,
    numbersOnly: r.numbersOnly || undefined,
    course: r.course,
    size: r.size,
    order: r.order,
    start: r.start,
    end: r.end,
    clockVersion: r.clockVersion || 0,
    now: now(),
  });
  const board = (r, seen) => {
    // Submissions are immutable and seats cannot join after the deadline.
    if (
      r.end &&
      now() >= r.end &&
      seen > 0 &&
      seen === [...r.players.values()].filter((p) => p.answered !== undefined).length
    )
      return { unchanged: true, now: now(), end: r.end };
    return {
      ...info(r),
      inviting: invitations.isOpen(r),
      classId: r.classId,
      minutes: r.minutes,
      players: [...r.players.values()].map(
        ({ num, score, answered, correct, last, skills, late, height, peak, account, quizName }) => ({
          quizName: r.numbersOnly ? undefined : quizName,
          // Bind the seat to the submitted account without sending its persistent identifier.
          awardTag: r.end && now() >= r.end && answered !== undefined ? digest('award:' + r.code + ':' + account) : undefined,
          height,
          peak,
          late: late || undefined,
          num,
          score,
          answered,
          correct,
          types: r.end && now() >= r.end && skills ? unpack(skills) : undefined,
          offline: now() - last > 65000 && answered === undefined,
        }),
      ),
    };
  };
  async function request(action, b, signal, user) {
    requireThat(user?.id && user.group, 401);
    const time = now();
    requireThat(b && typeof b === 'object');
    if (action === 'watch' || action === 'decline') {
      requireThat(user.role === 'student', 403);
      if (action === 'watch') return invitations.watch(user, b.seen, signal);
      invitations.decline(user, b.id);
      return {};
    }
    if (['create', 'history', 'board', 'start', 'stop', 'invite', 'withdraw'].includes(action)) {
      const credential = owners.size ? digest(typeof b.key === 'string' ? b.key : '') : digest('story');
      requireThat(user.role === 'teacher' && (!owners.size || owners.has(credential)), 403);
      const owner = digest(JSON.stringify([credential, user.id, user.group]));
      if (action === 'create' || action === 'history') {
        requireThat(valid(b.classId, 99) && b.classId > 0);
        if (action === 'history') {
          const year = new Date(expiry(time) + 9 * 3600000).getUTCFullYear() - 1;
          const from = Date.UTC(year - Number(b.previous === true), 2, 1, -9);
          const args = [
            owner,
            b.classId,
            time,
            from,
            Date.UTC(year + 1 - Number(b.previous === true), 2, 1, -9),
          ];
          if (b.num !== undefined) {
            requireThat(valid(b.num, 99) && b.num > 0);
            return {
              now: time,
              rows: history
                .all(...args, b.num)
                .map(({ skills, ...row }) => ({ ...row, types: unpack(skills) })),
            };
          }
          const expires = expiry(from);
          if (expires <= time) return { now: time, rows: [] };
          const key = [owner, b.classId, expires].join(':');
          let entry = cache.get(key);
          if (!entry || time >= entry.until) {
            entry = { until: Math.min(expires, time + 10000), rows: summarize(summary.iterate(...args)) };
            if (cache.size >= 32) cache.delete(cache.keys().next().value);
            cache.set(key, entry);
          }
          return { now: time, rows: entry.rows };
        }
        requireThat(b.course === undefined || (b.jump === true && b.course === 'hansan-v2'));
        const types = banks.get(b.bank);
        const count = types?.length;
        requireThat(count && [5, 10, 20, 30].includes(b.size) && [3, 5, 10, 15].includes(b.minutes));
        requireThat(rooms.size < 500, 429);
        let code;
        do {
          code = String(randomInt(100000, 1000000));
        } while (rooms.has(code));
        const pool = Array.from({ length: count }, (_, i) => i);
        const order = Array.from({ length: b.size }, () => pool.splice(randomInt(pool.length), 1)[0]);
        const r = {
          owner,
          group: user.group,
          code,
          created: time,
          id: token(),
          classId: b.classId,
          bank: b.bank,
          jump: b.jump === true,
          numbersOnly: b.numbersOnly === true,
          course: b.course,
          size: b.size,
          minutes: b.minutes,
          order,
          types: order.map((i) => types[i]),
          players: new Map(),
          waiters: new Set(),
          start: 0,
          end: 0,
          expires: expiry(time),
        };
        rooms.set(code, r);
        return board(r);
      }
      const r = active(b.code);
      requireThat(owner === r.owner, 403);
      if (action === 'invite') {
        requireThat(!r.end || r.end > time, 409);
        invitations.publish(r);
      }
      if (action === 'withdraw') invitations.close(r);
      // Reuse the teacher start route. A repeated request with an old deadline is a no-op.
      if (action === 'start' && b.extendFrom !== undefined) {
        requireThat(r.start && time >= r.start && time < r.end && Number.isSafeInteger(b.extendFrom), 409);
        if (r.end === b.extendFrom) {
          requireThat(r.end + minute < r.expires, 409);
          r.minutes++;
          r.end += minute;
          r.clockVersion = (r.clockVersion || 0) + 1;
          wake(r);
        }
        return board(r);
      }
      if (action === 'start' && !r.start) {
        requireThat(r.players.size > 0, 409);
        r.start = time + 4000;
        r.end = r.start + r.minutes * minute;
        r.expires = expiry(r.start);
        if (invitations.isOpen(r)) invitations.notify(r.group);
        wake(r);
      }
      if (action === 'stop') {
        requireThat(r.start && time >= r.start, 409);
        if (time < r.end) r.clockVersion = (r.clockVersion || 0) + 1;
        r.end = Math.min(time, r.end);
        invitations.close(r);
        wake(r);
      }
      return board(r, action === 'board' ? b.seen : undefined);
    }
    const r = active(b.code);
    requireThat(user.role === 'student' && r.group === user.group && user.num === b.num, 403);
    if (action === 'preview') {
      const current = r.players.get(b.num);
      requireThat(!current || current.account === user.id, 403);
      if (current && (current.saving || current.answered !== undefined)) return { submitted: true };
      requireThat(!r.end || time < r.end, 409);
      return { ...info(r), round: r.id, generation: current?.generation || 0 };
    }
    requireThat(valid(b.num, 99) && b.num > 0);
    if (action === 'join') {
      const current = r.players.get(b.num);
      if (b.transfer === true) {
        requireThat(b.round === r.id && (!r.end || time < r.end), 409);
        requireThat(!current || current.account === user.id, 403);
        // Compare the seat observed before loading assets. A delayed older join
        // must never reclaim a seat that has already changed hands.
        requireThat(b.generation === (current?.generation || 0), 412);
        if (current) {
          requireThat(!current.saving && current.answered === undefined, 409);
          const useLocal = current.token === b.previous;
          current.quizName = r.numbersOnly ? undefined : user.quizName;
          current.token = token();
          current.generation++;
          current.last = time;
          current.endWait?.();
          return {
            ...info(r), round: r.id, token: current.token, generation: current.generation,
            useLocal, resume: current.resume, score: current.score, peak: current.peak,
          };
        }
      }
      requireThat(
        (!r.start || (b.late === true && time < r.end)) &&
          !r.players.has(b.num) &&
          ![...r.players.values()].some((p) => p.account === user.id) &&
          r.players.size < 60,
        409,
      );
      const p = {
        account: user.id,
        quizName: r.numbersOnly ? undefined : user.quizName,
        num: b.num,
        token: token(),
        generation: 1,
        score: 0,
        ...(r.jump ? { height: 0, peak: 0 } : {}),
        last: time,
        late: !!r.start && time >= r.start,
      };
      r.players.set(p.num, p);
      invitations.notify(r.group, r.players.size >= 60 ? undefined : user.id);
      return { ...info(r), round: r.id, token: p.token, generation: p.generation };
    }
    const p = r.players.get(b.num);
    requireThat(p && p.account === user.id, 403);
    requireThat(p.token === b.token, p.generation > 1 ? 412 : 403);
    // All student actions carry the authenticated identity. Never use a name
    // from a score submission, and never write it to the SQLite history.
    p.quizName = r.numbersOnly ? undefined : user.quizName;
    p.last = time;
    // Bound totals by elapsed round time, without limiting play to one set.
    const maxAttempts = r.jump ? r.size + Math.max(0, Math.floor((Math.min(time, r.end) - r.start) / 250)) : r.size;
    const recordHeight = () => {
      if (!r.jump) return;
      const limit = r.course === 'hansan-v2' ? 36000 : 6000;
      requireThat(valid(b.height, limit) && valid(b.peak, limit) && b.peak >= b.height);
      p.height = b.height;
      p.peak = Math.max(p.peak, b.peak);
    };
    if (action === 'state') return { ...info(r), submitted: p.answered !== undefined };
    if (action === 'wait' && r.end === b.end && (!r.end || time < r.end)) {
      requireThat(!p.waiting, 429);
      p.waiting = true;
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', done);
          r.waiters.delete(done);
          p.waiting = false;
          delete p.endWait;
          resolve();
        };
        const timeout = setTimeout(done, 25000);
        p.endWait = done;
        r.waiters.add(done);
        signal?.addEventListener('abort', done, { once: true });
      });
      active(r.code);
      requireThat(p.token === b.token, 412);
    } else if (action === 'score') {
      requireThat(r.start && time >= r.start && valid(b.score, maxAttempts * 10) && b.score % 10 === 0);
      if (time < r.end && !p.saving && p.answered === undefined) {
        if (b.resume !== undefined) {
          requireThat(typeof b.resume === 'string' && /^[A-Za-z0-9+/]{38,700}={0,2}$/.test(b.resume));
        }
        recordHeight();
        if (b.resume && b.score >= p.score) p.resume = b.resume;
        // Optional for older clients. Room-local insertion order is stable until expiry.
        if (r.jump && valid(b.x, 4000) && valid(b.y, r.course === 'hansan-v2' ? 36000 : 12000)) {
          p.point = { x: b.x, y: b.y, at: time };
        }
        p.score = Math.max(p.score, b.score);
      }
    } else if (action === 'finish') {
      requireThat(r.start && time >= r.start && valid(b.answered, maxAttempts) && valid(b.correct, b.answered));
      requireThat((!r.jump && b.answered === r.size) || time >= r.end, 409);
      const skills = pack(r.types, b.misses, b.correct, b.answered);
      requireThat(skills !== null);
      if (p.answered === undefined && !p.saving) {
        requireThat(b.correct * 10 >= p.score);
        recordHeight();
        p.saving = save(r, p, b.correct, b.answered, skills).finally(() => {
          p.saving = null;
        });
      }
      await p.saving;
      requireThat(p.answered === b.answered && p.correct === b.correct && skills.equals(p.skills), 409);
      if (time < r.end && [...r.players.values()].every((other) => other.answered !== undefined)) {
        r.end = Math.min(r.end, now());
        invitations.close(r);
        wake(r);
      }
    } else requireThat(['wait', 'state'].includes(action));
    const response = { now: now(), start: r.start, end: r.end };
    if (r.clockVersion) response.clockVersion = r.clockVersion;
    if (action === 'score' && r.jump && time < r.end && p.point && p.answered === undefined) {
      // 1 byte for the temporary slot, 2 bytes per axis. Never send account IDs.
      const packed = Buffer.alloc(5 * (r.players.size - 1));
      let offset = 0, slot = 0;
      for (const peer of r.players.values()) {
        slot++;
        if (peer === p || !peer.point || peer.answered !== undefined || time - peer.point.at > 15000) continue;
        packed[offset++] = slot;
        offset = packed.writeUInt16BE(peer.point.x, offset);
        offset = packed.writeUInt16BE(peer.point.y, offset);
      }
      response.peers = packed.subarray(0, offset).toString('base64');
    }
    return response;
  }
  return {
    request,
    close() {
      invitations.stop();
      clearInterval(timer);
      clearTimeout(deletion);
      flush();
      db.close();
    },
  };
}

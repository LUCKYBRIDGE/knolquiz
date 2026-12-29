import { typeCounts } from '../public/together/types.js';

// Legacy records are even-sized. Longer games use an odd-sized tagged summary,
// independent of the number of rounds and without storing individual answers.
export function pack(ids, digits, correct, answered = ids.length) {
  if (typeof digits !== 'string' || !Number.isSafeInteger(answered) || answered < 0 || answered > 0xffffffff) return null;
  const counts = typeCounts(ids, answered);
  const wide = answered > 30;
  const fields = wide ? digits.split('.') : [...digits];
  if (counts.size !== fields.length) return null;
  const result = Buffer.alloc(wide ? 1 + counts.size * 10 : counts.size * 2);
  if (wide) result[0] = 1;
  let i = 0, wrong = 0;
  for (const [id, n] of counts) {
    const field = fields[i];
    if (!/^[0-9a-v]{1,7}$/.test(field)) return null;
    const missed = parseInt(field, 32);
    if (missed > n || missed.toString(32) !== field) return null;
    wrong += missed;
    if (wide) {
      result[1 + 10*i] = id;
      result.writeUInt32LE(n, 2 + 10*i);
      result.writeUInt32LE(missed, 6 + 10*i);
    } else result.writeUInt16LE((id << 10) | (n << 5) | missed, 2*i);
    i++;
  }
  return wrong === answered - correct ? result : null;
}

export function unpack(blob) {
  const types = [];
  if (blob?.length % 2) {
    if (blob[0] !== 1 || (blob.length - 1) % 10) return types;
    const data = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    for (let i = 1; i < blob.length; i += 10)
      types.push([blob[i], data.getUint32(i + 1, true), data.getUint32(i + 5, true)]);
    return types;
  }
  if (blob)
    for (let i = 0; i < blob.length; i += 2) {
      const v = blob[i] | (blob[i + 1] << 8);
      types.push([v >> 10, (v >> 5) & 31, v & 31]);
    }
  return types;
}

// Query is newest first. Keep one summary per student and bank, including the latest attempt per type.
export function summarize(results) {
  const byStudent = new Map();
  for (const row of results) {
    const { num, bank, correct, answered, started, expires } = row;
    const key = num + ':' + bank;
    if (!byStudent.has(key))
      byStudent.set(key, {
        num,
        bank,
        started,
        expires,
        latest: [correct, answered],
        correct: 0,
        answered: 0,
        sessions: 0,
        types: new Map(),
      });
    const group = byStudent.get(key);
    group.sessions++;
    group.correct += correct;
    group.answered += answered;
    for (const [id, n, miss] of unpack(row.skills)) {
      if (!group.types.has(id)) group.types.set(id, [id, 0, 0, n, miss, started, 0]);
      const entry = group.types.get(id);
      entry[1] += n;
      entry[2] += miss;
      entry[6] += Number(miss > 0);
    }
  }
  return [...byStudent.values()].map((g) => ({ ...g, types: [...g.types.values()] }));
}

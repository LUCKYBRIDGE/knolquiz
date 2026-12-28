// Each field fits in five bits. No question IDs, response strings or answer order are stored.
export function pack(ids, digits, correct) {
  if (typeof digits !== 'string' || !/^[0-9a-v]*$/.test(digits)) return null;
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  if (counts.size !== digits.length) return null;
  const result = Buffer.alloc(counts.size * 2);
  let i = 0,
    wrong = 0;
  for (const [id, n] of counts) {
    const missed = parseInt(digits[i], 32);
    if (missed > n) return null;
    wrong += missed;
    result.writeUInt16LE((id << 10) | (n << 5) | missed, 2 * i++);
  }
  return wrong === ids.length - correct ? result : null;
}

export function unpack(blob) {
  const types = [];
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

import { randomUUID } from 'node:crypto';

// One invitation per classroom. No list of students, answers or persistent delivery log.
export function createInvitations(now) {
  const open = new Map(),
    waiting = new Map();
  const deadline = (r) => Math.min(r.expires, r.end || r.created + 1800000);
  function notify(group, id) {
    for (const item of waiting.get(group) || []) if (!id || id === item.id) item.done();
  }
  function close(r) {
    if (open.get(r.group)?.room !== r) return;
    open.delete(r.group);
    notify(r.group);
  }
  function publish(room) {
    open.set(room.group, { room, id: randomUUID(), declined: new Set() });
    notify(room.group);
  }
  function get(user) {
    const entry = open.get(user.group);
    if (!entry) return null;
    const { room: r, id, declined } = entry;
    const remaining = deadline(r) - now();
    if (remaining <= 0) {
      close(r);
      return null;
    }
    if (declined.has(user.id) || r.players.has(user.num) || r.players.size >= 60) return null;
    return { id, code: r.code, bank: r.bank, size: r.size, minutes: r.minutes, remaining };
  }
  function decline(user, id) {
    const current = open.get(user.group);
    if (current && current.id === id) {
      current.declined.add(user.id);
      notify(user.group, user.id);
    }
  }
  async function watch(user, seen, signal) {
    const current = get(user);
    if (seen !== (current?.id || '') || signal?.aborted) return { invitation: current };
    const group = user.group;
    const set = waiting.get(group) || new Set();
    if (set.size >= 240) throw Object.assign(Error('Too many listeners'), { status: 429 });
    waiting.set(group, set);
    await new Promise((resolve) => {
      const listener = { id: user.id, done };
      function done() {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', done);
        set.delete(listener);
        if (!set.size) waiting.delete(group);
        resolve();
      }
      const timeout = setTimeout(done, Math.min(25000, current?.remaining ?? 25000));
      set.add(listener);
      signal?.addEventListener('abort', done, { once: true });
    });
    return { invitation: get(user) };
  }
  return {
    publish,
    close,
    notify,
    watch,
    decline,
    isOpen: (r) => open.get(r.group)?.room === r && deadline(r) > now(),
    stop() {
      open.clear();
      for (const group of waiting.keys()) notify(group);
    },
  };
}

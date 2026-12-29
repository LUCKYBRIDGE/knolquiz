import { isIP } from 'node:net';

// Requests per minute. A jump round uses about 15 per student, an idle invitation tab about 3.
export const LIMITS = {
  play: 120, // per login session: rooms, scores, results, teacher board
  invite: 60, // per login session: watch, peek, decline. Never spends the play allowance.
  address: 30000, // per visitor address. A whole school can share one, so this only stops floods.
  rejected: 3000, // per visitor address: session cookies the login server refused
};
const MAX_KEYS = 50000;

export function createLimits(limits = LIMITS, maxKeys = MAX_KEYS) {
  const counts = new Map();
  const value = (kind, key) => counts.get(kind + ':' + key) || 0;
  function add(kind, key) {
    const id = kind + ':' + key;
    // A full table must not refuse other visitors. New keys share one address bucket
    // and new sessions go uncounted until the next minute; the address limit still applies.
    if (!counts.has(id) && counts.size >= maxKeys) {
      if (kind !== 'address') return true;
      return add('address', 'overflow');
    }
    const next = (counts.get(id) || 0) + 1;
    counts.set(id, next);
    return next <= limits[kind];
  }
  // Room for the shared bucket even when the table is full.
  const reset = () => {
    counts.clear();
    counts.set('address:overflow', 0);
  };
  reset();
  return {
    add,
    reset,
    blocked: (kind, key) => value(kind, key) >= limits[kind],
  };
}

// Only the ingress can reach this container and it replaces any client-sent copy.
export function clientAddress(req, trusted) {
  const forwarded = trusted ? req.headers['x-knolstory-client-ip'] : undefined;
  return isIP(forwarded || '') ? forwarded : req.socket.remoteAddress;
}

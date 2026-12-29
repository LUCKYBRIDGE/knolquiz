const safe = (op) => {
  try {
    return op();
  } catch {
    return null;
  }
};
function read(storage, name) {
  return safe(() => JSON.parse(window[storage].getItem(name)));
}

const prefix = 'together.resume.v2.';
const pointer = 'together.attempt.v2.';
const encoder = new TextEncoder();
const bytes = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
const base64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));

export function purgeExpired() {
  for (const storage of ['sessionStorage', 'localStorage'])
    safe(() => {
      for (const name of Object.keys(window[storage])) {
        if (
          name.startsWith('together.resume.v1.') ||
          name === 'together.attempt.v1' ||
          ((name.startsWith(prefix) || name.startsWith(pointer)) &&
            !(read(storage, name)?.until > Date.now()))
        )
          window[storage].removeItem(name);
      }
    });
}

// Only opaque account scope, expiration and authenticated ciphertext persist across logins.
export async function createRecovery({ scope, localKey, trial = false }) {
  if (!/^[a-f0-9]{64}$/.test(scope) || !/^[a-f0-9]{64}$/.test(localKey)) throw Error('Missing account');
  const secret = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(localKey.match(/../g), (h) => parseInt(h, 16)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
  if (trial) scope += '-test';
  const key = ({ code }) => prefix + scope + '.' + code;
  const tabKey = pointer + scope;
  let version = 0;
  const algorithm = (iv, until) => ({
    name: 'AES-GCM',
    iv,
    additionalData: encoder.encode(scope + '.' + until),
  });
  async function load(storage, name) {
    const envelope = read(storage, name);
    if (envelope?.scope !== scope || !(envelope.until > Date.now())) return null;
    try {
      const data = await crypto.subtle.decrypt(
        algorithm(bytes(envelope.iv), envelope.until),
        secret,
        bytes(envelope.data),
      );
      return JSON.parse(new TextDecoder().decode(data));
    } catch {
      return null;
    }
  }
  async function checkpoint(seat) {
    const tab = await load('sessionStorage', tabKey);
    const target = seat || tab;
    if (!target) return null;
    const device = await load('localStorage', key(target));
    if (
      device &&
      device.num === target.num &&
      key(device) === key(target) &&
      (seat || device.token === tab.token)
    )
      return device;
    return tab && tab.num === target.num && key(tab) === key(target) ? tab : null;
  }
  async function remember(room, now) {
    const current = ++version;
    const { code, num, token, correct, answered, mistakes, finished, joined, climb, round, generation } = room;
    const until = Date.now() + Math.max(0, (room.end ? room.end + 900000 : joined + 1800000) - now);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = JSON.stringify({ code, num, token, correct, answered, mistakes, finished, joined, climb, round, generation });
    const data = await crypto.subtle.encrypt(algorithm(iv, until), secret, encoder.encode(plain));
    if (version !== current) return;
    // An old tab may still be draining its last async write after a transfer.
    const previous = read('localStorage', key(room));
    if (previous?.round === round && previous?.generation > generation) return;
    const envelope = JSON.stringify({ scope, until, iv: base64(iv), data: base64(data), round, generation });
    safe(() => sessionStorage.setItem(tabKey, envelope));
    safe(() => localStorage.setItem(key(room), envelope));
  }
  function detach() {
    version++;
    safe(() => sessionStorage.removeItem(tabKey));
  }
  function forget(room) {
    detach();
    const current = read('localStorage', key(room));
    if (current?.round === room.round && !(current?.generation > room.generation))
      safe(() => localStorage.removeItem(key(room)));
  }

  // The room retains a sealed checkpoint, never the answers or seat token.
  const context = (iv, room) => ({
    name: 'AES-GCM', iv,
    additionalData: encoder.encode(JSON.stringify([scope, room.round, room.num, 'progress'])),
  });
  async function seal(room, position) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const state = [room.answered, room.correct, room.mistakes, position];
    const cipher = await crypto.subtle.encrypt(context(iv, room), secret, encoder.encode(JSON.stringify(state)));
    return base64(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
  }
  async function restore(room) {
    if (!room.resume) return null;
    try {
      const data = bytes(room.resume);
      const plain = await crypto.subtle.decrypt(context(data.slice(0, 12), room), secret, data.slice(12));
      const [answered, correct, mistakes, position] = JSON.parse(new TextDecoder().decode(plain));
      const climb = position && { position, peak: position.peak, height: position.height };
      return { answered, correct, mistakes, climb };
    } catch {
      return null;
    }
  }
  return { remember, checkpoint, forget, detach, seal, restore };
}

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
    const { code, num, token, correct, answered, mistakes, finished, joined, climb } = room;
    const until = Date.now() + Math.max(0, (room.end ? room.end + 900000 : joined + 1800000) - now);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = JSON.stringify({ code, num, token, correct, answered, mistakes, finished, joined, climb });
    const data = await crypto.subtle.encrypt(algorithm(iv, until), secret, encoder.encode(plain));
    if (version !== current) return;
    const envelope = JSON.stringify({ scope, until, iv: base64(iv), data: base64(data) });
    safe(() => sessionStorage.setItem(tabKey, envelope));
    safe(() => localStorage.setItem(key(room), envelope));
  }
  function forget(room) {
    version++;
    safe(() => localStorage.removeItem(key(room)));
    safe(() => sessionStorage.removeItem(tabKey));
  }
  return { remember, checkpoint, forget, seatLock: (room, open) => seatLock(key(room), open) };
}
// Hold the seat only while this tab is playing. Closing or reloading releases the lock.
function seatLock(name, open) {
  if (!navigator.locks) return open(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(name, { ifAvailable: true }, async (lock) => {
        if (!lock) throw Object.assign(new Error(), { status: 423 });
        let release;
        const held = new Promise((done) => {
          release = done;
        });
        await open(release);
        resolve();
        await held;
      })
      .catch(reject);
  });
}

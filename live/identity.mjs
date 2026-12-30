import { createHash, createHmac, randomBytes } from 'node:crypto';

function deny(status) {
  throw Object.assign(new Error('Account unavailable'), { status });
}
const hash = (value) => createHash('sha256').update(value).digest('hex');

// The Story session cookie belongs to Story's host. Route this API there too.
export function createIdentity(story, { fetcher = fetch, now = Date.now } = {}) {
  const url = new URL('/api/v1/class/me', story);
  const secure = url.protocol === 'https:';
  if (!secure && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
    throw Error('HTTPS required');
  const cookieName = (secure ? '__Host-' : '') + 'knolstory-next-session';
  const cache = new Map();
  const processKey = randomBytes(32);
  const derive = (context) => createHmac('sha256', processKey).update(context).digest('hex');
  function sessionCookie(cookie) {
    const cookies = (cookie || '')
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c.startsWith(cookieName + '='));
    return cookies.length === 1 && cookies[0].length > cookieName.length + 1 ? cookies[0] : null;
  }
  async function identify(cookie, action) {
    const value = sessionCookie(cookie);
    if (!value) deny(401);
    const session = hash(value);
    const previous = cache.get(session);
    // Idle watches may only see an opaque change ID. Fetching the invitation
    // and acting on it always revalidates the current Story session.
    if (action === 'idle-watch' && previous?.watchUntil > now()) return previous.user;
    if (['score', 'wait', 'board', 'watch'].includes(action) && previous?.until > now()) return previous.user;
    cache.delete(session);
    let response;
    try {
      // Only the isolated Docker network can resolve api:4000. Never forward other cookies.
      const endpoint = process.env.QUIZ_PRIVATE_API === '1' ? new URL(url.pathname, 'http://api:4000') : url;
      response = await fetcher(endpoint, {
        headers: { cookie: value },
        redirect: 'error',
        signal: AbortSignal.timeout(4500),
      });
    } catch {
      deny(503);
    }
    if (!response.ok) deny([401, 403].includes(response.status) ? 401 : 503);
    const { success, data } = await response.json();
    if (!success || !data?.account?.id) deny(401);
    const role = data.role === 'admin' ? 'teacher' : data.role;
    const student = role === 'student';
    const classroom = student ? data.student?.classId : data.classroom?.id;
    const num = student ? data.student?.number : undefined;
    if (
      !['teacher', 'student'].includes(role) ||
      typeof classroom !== 'string' ||
      !classroom ||
      (student && (!Number.isInteger(num) || num < 1 || num > 99))
    )
      deny(403);
    const group = hash(JSON.stringify([url.origin, classroom]));
    const id = hash(JSON.stringify([group, role, data.account.id, num]));
    // Older Story servers only supply authorName. Never substitute the roster name.
    const record = data.student;
    const alias = student && (record.quizName ?? (record.authorNameEditable ? record.authorName : ''));
    const user = {
      quizName: typeof alias === 'string' && alias.trim() && [...alias].length <= 12 &&
        alias.trim() !== record.name?.trim() && !/[<>\p{Cc}\p{Cf}]/u.test(alias) ? alias.trim() : undefined,
      session,
      role,
      group,
      id,
      num,
      scope: derive('scope:' + id),
      localKey: student ? derive('recovery:' + id) : undefined,
    };
    if (cache.size >= 4096) cache.delete(cache.keys().next().value);
    cache.set(session, { user, until: now() + 60000, watchUntil: now() + 300000 });
    return user;
  }
  // Rate-limit key for a request. Not proof that the session is valid.
  identify.session = (cookie) => {
    const value = sessionCookie(cookie);
    return value && hash(value);
  };
  return identify;
}

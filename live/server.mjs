import { createIdentity } from './identity.mjs';
import { clientAddress, createLimits } from './limits.mjs';
import http from 'node:http';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import qr from 'qrcode-generator';
import { typeId } from '../public/together/types.js';
import { createRooms } from './rooms.mjs';
import { parseCsvQuestionBank } from '../public/quiz/core/importers/csv-question-bank.js';

process.umask(0o077);
const keys = (process.env.QUIZ_TEACHER_KEYS || '').split(',').filter(Boolean);
if ((!keys.length && process.env.QUIZ_AUTH !== 'story') || keys.some((k) => k.length < 24))
  throw Error('Set QUIZ_TEACHER_KEYS to random keys (24+ characters)');
const directory = process.env.QUIZ_DATA_DIR || join(homedir(), '.knolquiz-live');
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
const banks = new Map();
for (const file of [
  'gugudan-2to9.csv',
  'net-cube-100.json',
  'net-cuboid-100.json',
  'net-mixed-100.json',
  'average-chance-100.json',
]) {
  const url = new URL('../public/quiz/data/' + file, import.meta.url);
  if (!fs.existsSync(url)) continue;
  const source = fs.readFileSync(url, 'utf8');
  const bank = file.endsWith('.csv') ? parseCsvQuestionBank(source).bank : JSON.parse(source);
  if (bank?.questions.length >= 30) banks.set(file, bank.questions.map(typeId));
}
const normal = createRooms({ path: join(directory, 'results.sqlite'), keys, banks });
const trials = createRooms({ path: join(directory, 'test-results.sqlite'), keys, banks });
const testReceivers = new Map();
setInterval(() => {
  for (const [session, time] of testReceivers) if (time <= Date.now()) testReceivers.delete(session);
}, 60000).unref();
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 5189);
const origin = new URL(process.env.QUIZ_ORIGIN || `http://${host}:${port}`).origin;
const identify = createIdentity(process.env.QUIZ_STORY_ORIGIN || origin);
// Service sites can only receive and decline invitations. Never share account/teacher APIs.
const receivers = new Set([
  origin,
  new URL(process.env.QUIZ_STORY_ORIGIN || origin).origin,
  ...(process.env.QUIZ_INVITE_ORIGINS || '')
    .split(',')
    .filter(Boolean)
    .map((value) => {
      const url = new URL(value);
      if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname))
        throw Error('HTTPS required');
      return url.origin;
    }),
]);
const trustClientIp = process.env.QUIZ_TRUST_CLIENT_IP === '1';
const limits = createLimits();
setInterval(limits.reset, 60000).unref();
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');
  try {
    const action = req.url.match(/^\/api\/together\/([a-z]+)$/)?.[1];
    const receiving = ['watch', 'peek', 'decline'].includes(action);
    const allowed = receiving ? receivers.has(req.headers.origin) : req.headers.origin === origin;
    if (!action || !allowed) return res.writeHead(403).end('{}');
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader('Access-Control-Max-Age', '600');
        return res.writeHead(204).end();
      }
    }
    const content = req.headers['content-type']?.split(';')[0];
    if (req.method !== 'POST' || (content !== 'application/json' && !(receiving && content === 'text/plain')))
      return res.writeHead(403).end('{}');
    const address = clientAddress(req, trustClientIp);
    const session = identify.session(req.headers.cookie);
    if (
      !limits.add('address', address) ||
      (session && !limits.add(receiving ? 'invite' : 'play', session)) ||
      (session && limits.blocked('rejected', address))
    )
      return res.writeHead(429, { 'Retry-After': '30' }).end('{}');
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return res.writeHead(413).end('{}');
    }
    if (req.aborted || res.destroyed) return;
    const input = JSON.parse(body);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return res.writeHead(400).end('{}');
    const mode = action === 'watch' && input.seen === '' ? 'idle-watch' : action;
    const user = await identify(req.headers.cookie, mode).catch((error) => {
      if (session && error.status === 401) limits.add('rejected', address);
      if (action !== 'identity' && error.status === 403) error.status = 401;
      throw error;
    });
    if (req.aborted || res.destroyed) return;
    // A test room never broadcasts to the regular class inbox. Only the opted-in
    // browser session can receive test alerts, even with the same class/account.
    const trial = receiving ? testReceivers.get(user.session) > Date.now() : input.trial === true;
    const rooms = trial ? trials : normal;
    const suffix = trial ? '&test=1' : '';
    if (action === 'identity' && user.role === 'student') {
      if (trial) testReceivers.set(user.session, Date.now() + 1800000);
      else testReceivers.delete(user.session);
    }
    if (action === 'identity') {
      const { scope, role, num, localKey } = user;
      return res.end(
        JSON.stringify({
          scope,
          role,
          num,
          localKey,
          quizName: user.quizName,
          requiresKey: keys.length > 0,
          banks: [...banks.keys()],
        }),
      );
    }
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    if (receiving) {
      if (action === 'decline') {
        await rooms.request('decline', { id: input.id }, abort.signal, user);
        return res.end('{}');
      }
      const { invitation } = await rooms.request(
        'watch',
        { seen: action === 'watch' ? input.seen : undefined },
        abort.signal,
        user,
      );
      if (action === 'watch') return res.end(JSON.stringify({ id: invitation?.id || '' }));
      return res.end(
        JSON.stringify(
          invitation && input.id === invitation.id
            ? { ...invitation, href: origin + '/together/?code=' + invitation.code + suffix }
            : null,
        ),
      );
    }
    if (input?.scope !== user.scope) return res.writeHead(401).end('{}');
    const data = await rooms.request(action, input, abort.signal, user);
    if (action === 'create' || (action === 'board' && input.includeQR === true)) {
      const image = qr(0, 'M');
      image.addData(origin + '/together/?code=' + data.code + suffix);
      image.make();
      data.qr = image.createDataURL(5, 20);
    }
    res.end(JSON.stringify(data));
  } catch (e) {
    res.writeHead(e.status || (e instanceof SyntaxError ? 400 : 500)).end('{}');
  }
});
server.listen(port, host, () => console.log('Together API ready on port', port));
for (const event of ['SIGTERM', 'SIGINT'])
  process.on(event, () => {
    normal.close();
    trials.close();
    process.exit(0);
  });

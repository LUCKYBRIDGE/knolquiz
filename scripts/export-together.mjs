// Build a self-contained, static bundle. No network or credentials at build time.
import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../public/', import.meta.url));
if (!process.argv[2]) throw Error('Provide an output folder');
const dest = resolve(process.argv[2]);
if (!dest.endsWith('/together') || dest === join(root, 'together'))
  throw Error('Choose a separate together directory');
mkdirSync(dest, { recursive: true });
function copy(src, target = src) {
  const to = join(dest, target);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(join(root, src), to, { recursive: true });
}
function adapt(name, transform) {
  const file = join(dest, name);
  writeFileSync(file, transform(readFileSync(file, 'utf8')));
}
for (const name of [
  'app.js',
  'climb.js',
  'types.js',
  'recovery.js',
  'standings.js',
  'student-awards.js',
  'awards.css',
  'award-art.js',
  'award-motion.css',
  ...['sejong', 'leesunsin', 'heonanseolheon'].map(name => `award-${name}.png`),
  'medalists.png',
  'podium.webp',
  'cup-1.webp',
  'cup-2.webp',
  'cup-3.webp',
  'medal-1.webp',
  'medal-2.webp',
  'medal-3.webp',
  'insights.js',
  'index.html',
  'style.css',
  'board.css',
  'drawing.css',
  'drawing.js',
])
  copy('together/' + name, name);
for (const name of ['app.js', 'climb.js'])
  adapt(name, (s) =>
    s
      .replaceAll('../quiz/', './content/quiz/')
      .replaceAll('../jumpmap-runtime/', './content/jumpmap-runtime/'),
  );
adapt('index.html', (s) =>
  s.replace(
    'name="together-api-origin" content=""',
    'name="together-api-origin" content="https://story.knolquiz.com"',
  ),
);
for (const path of ['quiz/core', 'quiz/renderers', 'quiz/data', 'jumpmap-runtime/legacy/compat'])
  copy(path, 'content/' + path);
adapt('content/jumpmap-runtime/legacy/compat/runtime-owned/index.html', (s) =>
  s.replace(/<script src="\/visitor-counter.js".*?<\/script>/, ''),
);
const files = new Set();
for (const file of ['net-cube-100', 'net-cuboid-100', 'net-mixed-100', 'average-chance-100']) {
  for (const q of JSON.parse(readFileSync(join(root, 'quiz/data/' + file + '.json'))).questions) {
    for (const path of [q.question, ...q.choices]) if (path?.endsWith('.svg')) files.add(path);
  }
}
for (const asset of files) {
  if (!/^[a-zA-Z0-9_/-]+\.svg$/.test(asset)) throw Error('Invalid asset');
  copy('quiz/nets/' + asset, 'content/quiz/nets/' + asset);
}
console.log('Included question diagrams', files.size);
adapt('content/quiz/core/graders/place-value-area-model.js', (s) => s.trimEnd() + '\n');

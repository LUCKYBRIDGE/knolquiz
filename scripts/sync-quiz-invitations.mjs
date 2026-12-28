import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.env.KNOL_DEV_ROOT;
if (!root) throw Error('Set KNOL_DEV_ROOT to the integration workspace');
const source = readFileSync(new URL('../public/together/quiz-invitations.js', import.meta.url));
for (const dir of [
  'new-knolstory-quiz-invite-1229/apps/web/public',
  'quiz-invite-hub/src',
  'quiz-invite-discuss/public',
  'quiz-invite-art',
  'quiz-invite-santa/web',
  'quiz-invite-knol-rollingpaper/docs',
  'quiz-invite-knolmanito/src',
]) {
  const path = join(root, dir, 'quiz-invitations.js');
  if (process.argv.includes('--write')) writeFileSync(path, source);
  if (!readFileSync(path).equals(source)) throw Error('Invitation client differs in ' + dir);
}
console.log('Seven service invitation clients match');

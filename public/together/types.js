// IDs are persisted. Append new types without renumbering existing ones.
export const labels = [
  '2단',
  '3단',
  '4단',
  '5단',
  '6단',
  '7단',
  '8단',
  '9단',
  '고르게 나누기',
  '자료에서 평균 구하기',
  '빠진 값 찾기',
  '평균으로 합계 구하기',
  '평균 비교',
  '회전판 가능성',
  '카드 뽑기',
  '가능성 비교',
  '가능성을 말로 표현',
  '가능성 추론',
  '정육면체 · 평행한 면',
  '직육면체 · 평행한 면',
  '정육면체 · 맞물리는 모서리',
  '직육면체 · 맞물리는 모서리',
  '올바른 전개도 찾기',
  '잘못된 전개도 찾기',
  '평균 용어',
  '평균의 의미',
  '분수와 평균',
  '가능성 용어',
  '가능성의 의미',
  '가능성을 분수로 표현',
  '기타 유형',
];
const stats = [
  'mean-level',
  'mean-read',
  'mean-missing',
  'mean-total',
  'mean-compare',
  'chance-wheel',
  'chance-cards',
  'chance-compare',
  'chance-words',
  'chance-reason',
];
const additions = [
  'mean-term',
  'mean-meaning',
  'mean-fraction',
  'chance-term',
  'chance-meaning',
  'chance-fraction',
];
export function typeId(question) {
  const { type, tags, mode, prompt } = question;
  if (type === 'csv_choice' && /^[2-9] x /.test(prompt)) return Number(prompt[0]) - 2;
  if (stats.includes(type)) return 8 + stats.indexOf(type);
  if (additions.includes(type)) return 24 + additions.indexOf(type);
  if (type === 'validity') return mode === 'invalid' ? 23 : 22;
  if (['facecolor', 'edgecolor'].includes(type))
    return (type === 'facecolor' ? 18 : 20) + Number(tags.includes('cuboid'));
  return 30;
}

// Count full rounds and the last partial round in one pass over the original set.
export function typeCounts(ids, answered = ids.length) {
  const counts = new Map();
  const rounds = Math.floor(answered / ids.length);
  const extra = answered % ids.length;
  ids.forEach((id, index) => {
    const n = rounds + Number(index < extra);
    if (n) counts.set(id, (counts.get(id) || 0) + n);
  });
  return counts;
}

export function encodeMistakes(ids, mistakes, answered = ids.length) {
  const digits = [...typeCounts(ids, answered).keys()].map(id => (mistakes[id] || 0).toString(32));
  return answered > 30 ? digits.join('.') : digits.join('');
}

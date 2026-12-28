import { labels } from './types.js';

export const rate = (right, total) => (total ? Math.round((right / total) * 1000) / 10 + '%' : '—');
export const table = (headers, rows) =>
  '<table><thead><tr>' +
  headers.map((h) => '<th>' + h + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map((row) => '<tr>' + row.map((cell) => '<td>' + cell + '</td>').join('') + '</tr>').join('') +
  '</tbody></table>';

export function combine(rows) {
  const types = new Map();
  for (const row of rows) {
    for (const [id, n, miss, lastN, lastMiss, time, sessions] of row.types || []) {
      if (!types.has(id))
        types.set(id, {
          id,
          label: labels[id],
          n: 0,
          miss: 0,
          students: new Set(),
          wrong: new Set(),
          time: 0,
          repeated: 0,
        });
      const item = types.get(id);
      item.n += n;
      item.miss += miss;
      item.repeated += sessions || 0;
      item.students.add(row.num);
      if (miss) item.wrong.add(row.num);
      if (time > item.time) Object.assign(item, { time, lastN, lastMiss });
    }
  }
  return [...types.values()].sort((a, b) => b.wrong.size - a.wrong.size || b.miss - a.miss || a.id - b.id);
}
export function rankedMistakes(rows, sort = 'students') {
  const types = combine(rows).filter((t) => t.miss);
  if (sort === 'count') types.sort((a, b) => b.miss - a.miss);
  if (sort === 'rate') types.sort((a, b) => b.miss / b.n - a.miss / a.n);
  return types;
}

export function classTypes(rows, sort) {
  const types = rankedMistakes(rows, sort);
  if (!types.length) {
    const hasUnknown = rows.some((r) => r.answered > r.correct);
    return (
      '<h2>우리 반 오답 유형</h2><p>' +
      (hasUnknown
        ? '유형 정보가 없는 기록입니다.'
        : rows.some((r) => r.answered)
          ? '제출한 풀이에 오답이 없습니다.'
          : '아직 푼 문항이 없습니다.') +
      '</p>'
    );
  }
  return table(
    ['유형', '틀린 학생 / 푼 학생', '오답 / 풀이', '오답률'],
    types.map((t) => [
      `<button class="type-link" data-type="${t.id}">${t.label} ›</button>`,
      t.wrong.size + ' / ' + t.students.size + '명',
      t.miss + ' / ' + t.n,
      rate(t.miss, t.n),
    ]),
  );
}

export function mountTypes(root, rows, select) {
  const types = rankedMistakes(rows);
  if (!types.length) {
    root.innerHTML = classTypes(rows);
    return;
  }
  const sort = root.querySelector('select')?.value || 'students';
  root.innerHTML =
    '<h2>우리 반 오답 유형</h2><label>정렬 기준<select><option value="students">틀린 학생이 많은 순</option><option value="count">오답 수가 많은 순</option><option value="rate">오답률이 높은 순</option></select></label><p>유형을 누르면 틀린 학생을 볼 수 있어요. 학생 수는 중복을 제외하고, 오답률은 푼 문항으로 계산합니다.</p><div></div>';
  const picker = root.querySelector('select');
  const list = root.querySelector('div');
  picker.value = sort;
  picker.onchange = () => {
    list.innerHTML = classTypes(rows, picker.value);
  };
  picker.onchange();
  list.onclick = (event) => {
    const button = event.target.closest('[data-type]');
    if (button) select(types.find((t) => t.id === Number(button.dataset.type)));
  };
}

export function mistakesTable(types) {
  if (!types?.length) return '<p>푼 문항이 없습니다.</p>';
  const wrong = rankedMistakes([{ types }], 'count');
  if (!wrong.length) return '<p>푼 문항을 모두 맞혔어요.</p>';
  return table(
    ['틀린 유형', '오답 / 풀이', '정답률'],
    wrong.map((t) => [t.label, t.miss + ' / ' + t.n, rate(t.n - t.miss, t.n)]),
  );
}

export function localTypes(ids, mistakes) {
  const totals = new Map();
  for (const id of ids) totals.set(id, (totals.get(id) || 0) + 1);
  return [...totals].map(([id, n]) => [id, n, mistakes[id] || 0]);
}
export function studentTypes(list) {
  const types = combine(list);
  const missing = list.reduce((s, r) => s + r.answered, 0) - types.reduce((s, t) => s + t.n, 0);
  const body = types.length
    ? table(
        ['유형', '오답 / 풀이', '누적 정답률', '최근 정답 / 풀이', '틀린 수업'],
        types.map((t) => [
          t.label,
          t.miss + ' / ' + t.n,
          rate(t.n - t.miss, t.n),
          t.lastN - t.lastMiss + ' / ' + t.lastN,
          t.repeated >= 2 ? '<strong class="repeat">' + t.repeated + '회</strong>' : t.repeated + '회',
        ]),
      )
    : '';
  return (
    body +
    (missing ? '<p>유형 정보가 없는 기존 풀이 ' + missing + '개는 전체 정답률에만 포함됩니다.</p>' : '')
  );
}
export function lessons(rows, names) {
  return table(
    ['날짜', '콘텐츠', '점수', '정답률', '정답/풀이/전체', '틀린 유형'],
    rows.map((r) => [
      new Date(r.started).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }),
      names[r.bank],
      r.peak == null ? r.score + '점' : r.score + '점 · ' + (r.peak / 100).toFixed(2) + ' m',
      rate(r.correct, r.answered),
      r.correct + '/' + r.answered + '/' + r.size,
      r.types
        .filter(([, , wrong]) => wrong)
        .map(([id, , wrong]) => labels[id] + ' ' + wrong + '개')
        .join(' · ') || (r.answered === 0 ? '미응답' : r.types.length ? '모두 정답' : '정보 없음'),
    ]),
  );
}

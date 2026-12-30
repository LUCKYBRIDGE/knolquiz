import { mountDrawing } from './drawing.js';
let rank, standings, presentAwards, playerLabel;
import { startClimb } from './climb.js';
if (['knolquiz.pages.dev', 'luckybridge.github.io'].includes(location.hostname))
  location.replace('https://knolquiz.com/together/' + location.search);
const trial = new URLSearchParams(location.search).get('test') === '1';
if (trial) document.querySelector('header strong').textContent = '[테스트] 함께 플레이';
import { createRecovery, purgeExpired } from './recovery.js';
import { typeId, encodeMistakes, typeCounts } from './types.js';
import {
  table,
  rate,
  combine,
  mountTypes,
  mistakesTable,
  localTypes,
  studentTypes,
  lessons,
} from './insights.js';
import { createQuizEngine } from '../quiz/core/engine.js';
import { parseCsvQuestionBank } from '../quiz/core/importers/csv-question-bank.js';

const $ = (id) => document.getElementById(id);
const names = {
  'gugudan-2to9.csv': '구구단',
  'average-chance-100.json': '평균과 가능성',
  'net-cube-100.json': '정육면체 전개도',
  'net-cuboid-100.json': '직육면체 전개도',
  'net-mixed-100.json': '전개도 종합',
};
const tiles = (left, a, right, b) =>
  `<div class="pair"><div class="tile">${left}<b>${a}</b></div><div class="tile">${right}<b>${b}</b></div></div>`;
// How the teacher wants equal records to be ordered, remembered on this device.
// A quiz score already is the number of correct answers, so only accuracy helps.
const tieRules = (jump) => jump
  ? { correct: '정답 수, 정답률 순으로 가리기 (기본)', rate: '정답률, 정답 수 순으로 가리기', none: '공동 순위로 두기' }
  : { correct: '정답률로 가리기 (기본)', none: '공동 순위로 두기' };
const tieKey = jump => 'together-tie-' + (jump ? 'jump' : 'quiz');
const tieChoices = new Map();
function savedTie(jump) {
  if (tieChoices.has(jump)) return tieChoices.get(jump);
  try {
    const choice = localStorage.getItem(tieKey(jump)) ?? localStorage.getItem('together-tie');
    if (Object.hasOwn(tieRules(jump), choice)) return choice;
  } catch { /* Storage may be disabled on shared devices. */ }
  return 'correct';
}
const clock = (ms) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function show(id) {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id;
  $('error').textContent = '';
}
const apiOrigin =
  document.querySelector('meta[name="together-api-origin"]')?.content ||
  (location.hostname === 'knolquiz.com' ? 'https://story.knolquiz.com' : location.origin);
let identity,
  recovery,
  locked = false;
function changedAccount() {
  if (locked) return;
  locked = true;
  document.documentElement.style.visibility = 'hidden';
  location.reload();
}
async function api(action, body = {}) {
  if (locked) throw new Error('Account changed');
  const response = await fetch(apiOrigin + '/api/together/' + action, {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, trial, scope: identity?.scope }),
    signal: AbortSignal.timeout(action === 'wait' ? 32000 : 8000),
  });
  if (
    identity &&
    (response.status === 401 ||
      (response.status === 403 &&
        identity.role === 'student' &&
        (action === 'wait' || action === 'score' || action === 'finish')))
  )
    changedAccount();
  if (!response.ok) throw Object.assign(new Error(), { status: response.status, action });
  return response.json();
}
function warn(e) {
  $('error').textContent =
    {
      400: '입력한 값을 확인해 주세요.',
      403: '로그인한 계정의 학급과 참여 권한을 확인해 주세요.',
      409: e.action === 'join'
        ? '이 방은 입장이 마감됐거나 제출을 처리 중이에요.'
        : e.action === 'preview' ? '이미 끝난 방입니다. 선생님께 새 참여 코드를 확인해 주세요.'
        : e.action === 'submitted' ? '이미 결과를 제출한 방입니다.' : '현재 방 상태를 확인해 주세요.',
      412: '새 화면에서 이어서 참여하고 있어요.',
      410: '방이 없거나 만료되었습니다.',
      429: '잠시 후 다시 시도해 주세요.',
    }[e.status] || '함께 플레이 서버에 연결할 수 없습니다. 연결을 확인해 주세요.';
}
let teacher,
  code,
  poll,
  rows = [],
  roomEnd,
  historyTimer,
  revision = 0;
function clearReport() {
  clearTimeout(historyTimer);
  lessonCache.clear();
  rows = [];
  $('report').replaceChildren();
}
function inspectResults(done, selected) {
  const panel = $('personalContent');
  const numbers = selected.wrong ? [...selected.wrong].sort((a, b) => a - b) : [selected.num];
  panel.innerHTML = selected.wrong ? `<h2>${selected.label} · 오답 학생 ${numbers.length}명</h2>` : '';
  for (const num of numbers) {
    const student = done.find((p) => p.num === num);
    const match = student.types?.find(([id]) => id === selected.id);
    const detail = document.createElement('details');
    detail.open = numbers.length === 1;
    detail.innerHTML =
      `<summary>${playerLabel(student)} · ${match ? match[2] + ' / ' + match[1] + '개 오답' : student.score + '점 · ' + rate(student.correct, student.answered)}</summary>` +
      mistakesTable(student.types);
    panel.append(detail);
  }
  $('personal').showModal();
}
$('personal').onclose = () => $('personalContent').replaceChildren();
function resultRank(results, num) {
  const place = results.find(row => row.num === num)?.place;
  if (!place) return '—';
  const tied = results.filter(row => row.place === place).length > 1;
  return `<b class="final-place" data-place="${place}">${tied ? '공동 ' : ''}${place}위</b>`;
}
async function monitor(action) {
  clearTimeout(poll);
  const current = code;
  const attempt = ++revision;
  try {
    const r = await api(action === 'extend' ? 'start' : action, {
      ...(action === 'extend' ? { extendFrom: roomEnd } : {}),
      key: teacher.key,
      code,
      seen: Number($('breakdown').dataset.count) || undefined,
    });
    if (current !== code || attempt !== revision) return;
    $('error').textContent = '';
    if (r.unchanged) {
      if (r.now - r.end <= 14 * 60000)
        poll = setTimeout(() => monitor('board'), r.now - r.end > 30000 ? 15000 : 4000);
      return;
    }
    if (!r.start)
      $('room').innerHTML =
        `<div class="row"><div><small>${teacher.key ? r.classId + '반' : '우리 반'} · ${r.course ? '한산 · ' : ''}${names[r.bank]}</small><h1>참여 코드</h1><code>${r.code}</code></div><img alt="학생 참여 QR 코드" src="${teacher.qr}"></div>`;
    else
      $('room').innerHTML =
        `<small>${teacher.key ? r.classId + '반' : '우리 반'} · ${r.course ? '한산 · ' : ''}${names[r.bank]}${r.now >= r.end ? ' · ' + r.code : ''}</small><h1>${r.now >= r.end ? '최종 결과' : r.now < r.start ? '잠시 후 시작' : '<span>남은 시간</span> ' + clock(r.end - r.now)}</h1>`;
    if (r.start && r.now < r.end) {
      $('room').insertAdjacentHTML(
        'beforeend',
        `<div class="row"><div><small>참여 코드</small><br><code>${r.code}</code></div><img alt="중간 합류 QR 코드" src="${teacher.qr}"></div>`,
      );
    }
    r.tie = teacher.tie;
    const done = r.players.filter((p) => p.answered !== undefined);
    const ended = r.end && r.now >= r.end;
    $('invitations').hidden = !!ended;
    $('invite').textContent = r.inviting ? '미참여 학생 다시 초대하기' : '학생 초대 열기';
    $('withdraw').hidden = !r.inviting;
    $('inviteState').textContent = r.inviting
      ? '초대 중 · 다시 초대하면 거절한 학생에게도 새 초대가 표시됩니다.'
      : '우리 반 학생이 다른 놀 서비스를 사용하고 있어도 초대를 보낼 수 있어요.';
    roomEnd = r.end;
    clearTimeout(historyTimer);
    if (ended) historyTimer = setTimeout(() => $('back').click(), Math.max(0, r.end + 900000 - r.now));
    $('start').hidden = !!r.start;
    $('start').disabled = !r.players.length;
    $('stop').hidden = !r.start || ended || r.now < r.start;
    $('extend').hidden = $('stop').hidden;
    $('back').hidden = !!r.start && !ended;
    const live = !!r.start && !ended;
    const results = rank(r.players, r.jump, true, r.tie);
    $('award').hidden = !ended || !results.length;
    $('award').textContent =
      done.length === r.players.length ? '🏆 시상식 열기' : '🏆 제출한 학생으로 시상하기';
    const covered = ended && !teacher.revealed && (results.length || done.length < r.players.length);
    $('awardCover').hidden = $('revealResults').hidden = !covered;
    $('boardDetails').hidden = !!covered;
    if (covered) {
      $('awardCover').innerHTML = `<div><small>놀퀴즈 · ${r.jump ? '최고 높이' : '점수'} 시상식</small>
        <h2>${results.length ? '오늘의 주인공은?' : '결과를 모으고 있어요'}</h2>
        <p>${r.players.length}명 참여 · ${done.length}명 제출</p></div>`;
    }
    const revealResults = () => {
      teacher.revealed = true;
      $('awardCover').hidden = $('revealResults').hidden = true;
      $('boardDetails').hidden = false;
    };
    $('revealResults').onclick = revealResults;
    $('award').onclick = () => presentAwards($('prizes'), r, names[r.bank], revealResults, apiOrigin);
    $('board').classList.toggle('live-board', live);
    $('board').classList.toggle('final-board', !!ended);
    if (live) {
      const { html, places } = standings(r, teacher.places);
      teacher.places = places;
      if (teacher.standings !== html) {
        $('standings').innerHTML = html;
        teacher.standings = html;
      }
    } else {
      $('standings').replaceChildren();
    }
    const sum = (key) => done.reduce((s, p) => s + p[key], 0);
    if (live) {
      $('roster').innerHTML =
        `<h2><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 6H3Q3 17 12 17M24 6H29Q29 17 20 17M16 18V26M10 28H22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path fill="currentColor" d="M7 3H25L23 13Q22 20 16 20Q10 20 9 13Z"/><path fill="#875302" d="M16 5l1.5 3 3.5.5-2.5 2.5.6 3.4-3.1-1.6-3.1 1.6.6-3.4L11 8.5l3.5-.5Z"/></svg>${r.jump ? '최고 높이 순위' : '점수 순위'}</h2>
        <span class="race-count">${r.players.length}명 참여${done.length ? ' · ' + done.length + '명 제출' : ''}</span>
        <span class="race-key"><b>▲</b> 지난 순위보다 상승</span>`;
    } else {
      $('roster').innerHTML =
        `<h2>${r.players.length}명 참여 · ${done.length}명 제출</h2>
        <p>${r.size}문항 · ${r.minutes}분 · ${ended ? '제출된 결과 기준 · 기록이 같으면 ' + (tieRules(r.jump)[r.tie] || tieRules(r.jump).correct).replace(' (기본)', '') : '모두 입장하면 시작해 주세요.'}</p>` +
        (done.length
          ? tiles(
              '평균 점수',
              Math.round((sum('score') / done.length) * 10) / 10 + '점',
              '전체 정답률',
              rate(sum('correct'), sum('answered')),
            )
          : '') +
        table(
          [
            ...(ended ? ['순위'] : []),
            '학생',
            ...(r.jump ? ['최고 높이'] : []),
            '점수',
            '정답률',
            '정답/풀이',
            '상태',
          ],
          r.players
            .sort((a, b) =>
              ended
                ? (results.find((p) => p.num === a.num)?.place ?? 999) -
                    (results.find((p) => p.num === b.num)?.place ?? 999) || a.num - b.num
                : a.num - b.num,
            )
            .map((p) => [
              ...(ended ? [resultRank(results, p.num)] : []),
              ended && p.answered !== undefined
                ? `<button class="type-link" data-seat="${p.num}">${playerLabel(p)} ›</button>`
                : playerLabel(p),
              ...(r.jump ? [(p.peak / 100).toFixed(2) + ' m'] : []),
              p.score + '점',
              rate(p.correct, p.answered),
              p.answered === undefined ? '—' : p.correct + '/' + p.answered,
              p.answered !== undefined
                ? p.answered >= r.size
                  ? '완료'
                  : p.answered
                    ? '일부 풀이'
                    : '미응답'
                : p.offline
                  ? '연결 확인'
                  : ended
                    ? '미제출'
                    : r.start
                      ? p.late
                        ? '중간 합류'
                        : '진행 중'
                      : '준비 완료',
            ]),
        );
    }
    if (ended && done.length) {
      const root = $('breakdown');
      if (root.dataset.count !== String(done.length)) {
        root.dataset.count = String(done.length);
        mountTypes(root, done, (t) => inspectResults(done, t));
      }
      $('roster').onclick = (event) => {
        const target = event.target.closest('[data-seat]');
        if (target) inspectResults(done, { num: Number(target.dataset.seat) });
      };
    }
    if (ended && (done.length === r.players.length || r.now - r.end > 14 * 60000)) return;
  } catch (e) {
    if (current !== code || attempt !== revision) return;
    warn(e);
    if ([403, 410].includes(e.status)) {
      $('back').click();
      warn(e);
      return;
    }
  }
  if (code === current)
    poll = setTimeout(
      () => monitor('board'),
      roomEnd && Date.now() < roomEnd ? 8000 : roomEnd && Date.now() > roomEnd + 30000 ? 15000 : 4000,
    );
}
for (const action of ['invite', 'withdraw']) {
  $(action).onclick = async () => {
    $('invite').disabled = $('withdraw').disabled = true;
    try {
      await monitor(action);
    } finally {
      $('invite').disabled = $('withdraw').disabled = false;
    }
  };
}
$('start').onclick = () => monitor('start');
$('extend').onclick = async () => {
  $('extend').disabled = true;
  try {
    await monitor('extend');
  } finally {
    $('extend').disabled = false;
  }
};
$('stop').onclick = () => {
  if (confirm('반 전체의 실시간 플레이를 종료하고 지금까지의 결과를 제출할까요?')) monitor('stop');
};
$('back').onclick = $('return').onclick = () => {
  clearTimeout(poll);
  $('invitations').hidden = true;
  code = null;
  teacher = null;
  clearReport();
  $('prizes').close();
  $('revealResults').onclick = null;
  $('boardDetails').hidden = false;
  $('awardCover').hidden = $('revealResults').hidden = true;
  $('awardCover').replaceChildren();
  $('prizes').replaceChildren();
  $('award').onclick = null;
  $('standings').replaceChildren();
  $('personal').close();
  $('roster').onclick = null;
  delete $('breakdown').dataset.count;
  for (const id of ['roster', 'room', 'report', 'breakdown']) $(id).replaceChildren();
  show('home');
};
const lessonCache = new Map();
function report() {
  const bank = $('filter').value;
  const filtered = rows.filter((r) => !bank || r.bank === bank);
  const students = new Map();
  for (const r of filtered) {
    if (!students.has(r.num)) students.set(r.num, []);
    students.get(r.num).push(r);
  }
  $('report').innerHTML =
    `<h2>${teacher.key ? teacher.classId + '반' : '우리 반'} · ${students.size}명</h2>` +
    (students.size
      ? '<div id="allTypes"></div>' +
        '<h2>학생별 학습 기록</h2><p>번호를 펼치면 유형별로 가장 최근에 푼 수업과 누적 결과를 볼 수 있어요. 두 수업 이상에서 틀린 유형은 횟수를 강조합니다. 풀이 수가 적을 때는 더 풀어 본 뒤 판단해 주세요.</p><label>오답이 있는 학생 찾기<select id="focus"><option value="">전체 학생</option></select></label><div id="students"></div>'
      : '이 기간에 제출한 기록이 없습니다.');
  if (!students.size) return;
  const focus = $('focus');
  for (const t of combine(filtered))
    if (t.miss) focus.add(new Option(t.label + ' · ' + t.wrong.size + '명', t.id));
  function renderStudents() {
    const selected = focus.value;
    const target = $('students');
    target.replaceChildren();
    for (const [num, list] of [...students].sort(([a], [b]) => a - b)) {
      const types = combine(list);
      const match = types.find((t) => t.id === Number(selected));
      if (selected !== '' && !match?.miss) continue;
      const total = (key) => list.reduce((s, r) => s + r[key], 0);
      const recent = list[0];
      const note =
        selected !== ''
          ? `선택 유형 ${match.miss}/${match.n}개 오답`
          : types
              .filter((t) => t.miss)
              .slice(0, 2)
              .map((t) => t.label + ' ' + t.miss + '/' + t.n + '개 오답')
              .join(' · ');
      const panel = document.createElement('details');
      panel.innerHTML =
        `<summary>${num}번 · ${total('sessions')}회 · 누적 ${rate(total('correct'), total('answered'))} · 최근 ${rate(...recent.latest)}<span class="hint">${note}</span></summary>` +
        studentTypes(list) +
        '<button class="light">수업별 결과 보기</button>';
      const button = panel.querySelector('button');
      button.onclick = async () => {
        button.disabled = true;
        try {
          if (!lessonCache.has(num)) {
            const data = await api('history', { ...teacher, num, previous: $('year').selectedIndex === 1 });
            if (!button.isConnected) return;
            lessonCache.set(num, data.rows);
          }
          button.insertAdjacentHTML(
            'afterend',
            lessons(
              lessonCache.get(num).filter((r) => !bank || r.bank === bank),
              names,
            ),
          );
          button.remove();
        } catch (e) {
          warn(e);
          button.disabled = false;
        }
      };
      target.append(panel);
    }
  }
  mountTypes($('allTypes'), filtered, (t) => {
    focus.value = String(t.id);
    renderStudents();
    focus.focus();
    focus.scrollIntoView({ block: 'start' });
  });
  focus.onchange = renderStudents;
  renderStudents();
}
async function history() {
  const context = teacher;
  clearReport();
  const data = await api('history', { ...teacher, previous: $('year').selectedIndex === 1 });
  if (teacher !== context) return;
  rows = data.rows;
  show('records');
  report();
  if (rows.length) {
    const expires = rows.reduce((min, r) => Math.min(min, r.expires), Infinity);
    // Clear an unattended teacher screen even when the tab remains open.
    historyTimer = setTimeout(
      () => $('return').click(),
      Math.min(15 * 60000, Math.max(0, expires - data.now)),
    );
  }
}
$('filter').onchange = report;
$('year').onchange = async () => {
  $('year').disabled = true;
  try {
    await history();
  } catch (e) {
    warn(e);
  } finally {
    $('year').disabled = false;
  }
};
$('setup').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  // Story scopes ownership by authenticated account and classroom. Keep the
  // existing default results bucket for compatibility with saved lessons.
  teacher = f.has('key') ? { key: f.get('key'), classId: +f.get('classId') } : { classId: 1 };
  for (const b of e.target.querySelectorAll('button')) b.disabled = true;
  try {
    if (e.submitter?.value === 'history') await history();
    else {
      const room =
        e.submitter?.value === 'resume'
          ? await api('board', { key: teacher.key, code: f.get('resume'), includeQR: true })
          : await api('create', {
              ...teacher,
              bank: f.get('bank'),
              numbersOnly: f.get('display') === 'number',
              jump: f.get('game') === 'jump',
              course: f.get('game') === 'jump' && f.get('course') || undefined,
              size: +f.get('size'),
              minutes: +f.get('minutes'),
            });
      // A resumed room may have a different game from the setup form.
      teacher.tie = e.submitter?.value === 'resume' ? savedTie(!!room.jump) : f.get('tie');
      teacher.classId = room.classId;
      e.target.elements.resume.value = room.code;
      code = room.code;
      teacher.qr = room.qr;
      show('board');
      await monitor('board');
    }
    if (e.target.elements.key) e.target.elements.key.value = '';
  } catch (e2) {
    warn(e2);
  } finally {
    for (const b of e.target.querySelectorAll('button')) b.disabled = false;
  }
};

const stage = $('stage');
const imagePath = (file) => '../quiz/nets/' + file;
async function prepare(room) {
  if (!Object.hasOwn(names, room.bank)) throw Error();
  const response = await fetch('../quiz/data/' + room.bank);
  const bank = room.bank.endsWith('.csv')
    ? parseCsvQuestionBank(await response.text()).bank
    : await response.json();
  const questions = room.order.map((i) => bank.questions[i]);
  const files = new Set(
    questions
      .flatMap((q) => [q.type === 'validity' ? '' : q.question, ...(q.choices || [])])
      .filter((f) => f?.endsWith('.svg')),
  );
  await Promise.all(
    [...files].map(
      (file) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = resolve;
          image.onerror = reject;
          image.src = imagePath(file);
        }),
    ),
  );
  return questions;
}
function play(room, questions) {
  show('game');
  const { num, token, code } = room;
  const auth = { num, token, code };
  const markSeat = () => {
    const shown = stage.querySelector('[data-my-name]');
    shown.toggleAttribute('data-only-number', !!room.numbersOnly);
    shown.textContent = !room.numbersOnly && identity.quizName ? identity.quizName + ' · ' + num + '번' : num + '번';
  };
  const ids = questions.map(typeId);
  room.mistakes ??= {};
  let offset = room.now - Date.now(),
    sent = 0,
    done = false,
    playing = false,
    scoring = false;
  const now = () => Date.now() + offset;
  let displaced = false;
  const persist = () =>
    !displaced && recovery.remember(room, now()).catch(() => {
      $('sync').textContent = '이 기기에 이어하기를 저장할 수 없어요.';
    });
  const forget = () => {
    recovery.forget(room);
  };
  $('leaveGame').hidden = false;
  $('leaveGame').onclick = async () => {
    if (done) return;
    if (!confirm('내 화면에서 나갈까요? 반 전체 경기는 계속됩니다. 종료 전에 다시 참여해야 결과를 제출할 수 있어요.')) {
      if (room.jump) $('climb')?.focus();
      else $('leaveGame').blur();
      return;
    }
    done = true;
    clearInterval(timer);
    stopClimb?.();
    await persist();
    location.replace('../');
  };
  const score = () => room.correct * 10;
  let stopClimb;
  function transferred() {
    if (displaced) return;
    displaced = done = true;
    clearInterval(timer);
    recovery.detach();
    stopClimb?.();
    stopClimb = null;
    $('leaveGame').hidden = true;
    $('game').classList.remove('climbing');
    $('sync').textContent = '';
    stage.innerHTML = '<h1>새 화면에서 이어서 참여하고 있어요</h1><p>이 화면은 닫아도 됩니다.</p>';
  }
  const heights = () => (room.jump ? { height: room.climb?.height || 0, peak: room.climb?.peak || 0 } : {});
  function record(result) {
    if (done) return;
    const id = ids[room.answered % room.size];
    if (!result.correct) room.mistakes[id] = (room.mistakes[id] || 0) + 1;
    room.answered++;
    room.correct += Number(result.correct);
    persist();
  }
  const makeEngine = (offset) => createQuizEngine({
    questionBank: { questions: questions.slice(offset) },
    settings: {
      selectionMode: 'sequential',
      questionCount: room.size - offset,
      score: { base: 10 },
      shuffleChoices: false,
    },
  });
  let batch = makeEngine(room.answered % room.size);
  const engine = {
    nextQuestion() {
      const question = batch.nextQuestion();
      if (question || !room.jump) return question;
      batch = makeEngine(0);
      return batch.nextQuestion();
    },
    submitAnswer: choice => batch.submitAnswer(choice),
  };
  function update(state) {
    if (done) return;
    // An earlier score response can arrive after the instructor changed the timer.
    if ((state.clockVersion || 0) < (room.clockVersion || 0)) return;
    room.clockVersion = state.clockVersion || 0;
    offset = state.now - Date.now();
    if (!room.start && state.start) room.start = state.start;
    if (state.end && room.end !== state.end) {
      room.end = state.end;
      persist();
    }
    room.now = state.now;
  }
  async function listen() {
    while (!done) {
      try {
        const response = await api('wait', { ...auth, end: room.end });
        update(response);
        if (!done) $('sync').textContent = '';
        if (response.end && response.now >= response.end) return;
      } catch (e) {
        if (done) return;
        if (e.status === 412) return transferred();
        if ([403, 410].includes(e.status)) {
          warn(e);
          forget();
          done = true;
          clearInterval(timer);
          stage.textContent = '참여가 종료되었어요.';
          return;
        }
        $('sync').textContent = '연결을 복구하고 있어요. 계속 풀어도 됩니다.';
        await sleep(3000);
      }
    }
  }
  async function send() {
    if (done) return;
    const pos = room.jump && !document.hidden && window.knolQuizClimb?.sample?.();
    const payload = { score: score(), ...heights() };
    if (pos) Object.assign(payload, { x: Math.round(pos.x), y: Math.round(pos.y) });
    const value = JSON.stringify([payload, room.answered]);
    if (playing && (pos || sent !== value) && !scoring) {
      scoring = true;
      try {
        if (room.round) {
          const position = pos || room.climb?.position;
          payload.resume = await recovery.seal(room, position);
        }
        if (done) return;
        const state = await api('score', { ...auth, ...payload });
        if (done) return;
        update(state);
        if (pos) window.knolQuizClimb?.showPeers?.(state.peers);
        sent = value;
      } catch (e) {
        if (e.status === 412) return transferred();
        if (!done) $('sync').textContent = '점수를 다음 갱신 때 다시 보냅니다.';
      } finally {
        scoring = false;
      }
    }
    if (!done) setTimeout(send, room.jump ? 5000 : 10000);
  }
  async function finish() {
    if (done || locked) return;
    $('leaveGame').hidden = true;
    done = true;
    clearInterval(timer);
    stopClimb?.();
    stopClimb = null;
    $('game').classList.remove('climbing');
    room.finished = true;
    persist();
    stage.innerHTML =
      `<small>${names[room.bank]} · <bdi data-my-name></bdi></small><h1>도전 완료!</h1>` +
      tiles('내 점수', score() + '점', '정답률', rate(room.correct, room.answered)) +
      `<p>정답 ${room.correct}개 · 풀이 ${room.answered}개 · 미응답 ${Math.max(0, room.size - room.answered)}개</p>`;
    markSeat();
    stage.insertAdjacentHTML(
      'beforeend',
      (room.jump ? '<h2>최고 높이 ' + (heights().peak / 100).toFixed(2) + ' m</h2>' : '') +
        '<h2>내 오답 유형</h2>' +
        mistakesTable(localTypes(ids, room.mistakes, room.answered)),
    );
    $('sync').textContent = '결과 제출 중…';
    let delay = 1000;
    while (now() < room.end + 15 * 60000) {
      try {
        await api('finish', {
          ...auth,
          ...heights(),
          correct: room.correct,
          answered: room.answered,
          misses: encodeMistakes(ids, room.mistakes, room.answered),
        });
        forget();
        $('sync').textContent = '선생님께 결과를 보냈어요.';
        stage.insertAdjacentHTML('beforeend', '<a href="./">나가기</a>');
        return;
      } catch (e) {
        if (e.status === 412) return transferred();
        if ([400, 403, 410].includes(e.status)) break;
        $('sync').textContent = '제출을 다시 시도하고 있어요. 이 창을 열어 두세요.';
        await sleep(delay);
        delay = Math.min(delay * 2, 15000);
      }
    }
    forget();
    $('sync').textContent = '제출하지 못했습니다. 이 화면을 선생님께 보여 주세요.';
  }
  function question(dialog, onAnswer) {
    if (done) return;
    const q = engine.nextQuestion();
    if (!q) return finish();
    const host = dialog || stage;
    host.innerHTML = `<div class="row"><strong>${room.jump ? Math.floor(room.answered / room.size) + 1 + '회차 · ' : ''}${room.answered % room.size + 1} / ${room.size}</strong>${dialog ? '' : '<b id="time"></b>'}<strong>${score()}점</strong></div>
      <h2 id="prompt"></h2><div id="figure"></div><div class="choices" id="choices"></div><p role="status" id="feedback"></p>`;
    $('prompt').textContent = q.prompt;
    if (q.question && q.type !== 'validity') {
      const img = new Image();
      img.src = imagePath(q.question);
      img.alt = q.questionAlt || '문제 그림';
      $('figure').append(img);
    }
    const answer = (choice, button) => {
      if (done || now() >= room.end) return;
      const result = engine.submitAnswer(choice);
      if (!result) return;
      record(result);
      for (const b of $('choices').querySelectorAll('button,input')) b.disabled = true;
      button.classList.add(result.correct ? 'good' : 'bad');
      $('feedback').textContent = result.correct ? '정답이에요! +10점' : '아쉬워요. 다음 문제에 도전해요.';
      if (dialog) {
        onAnswer(result.correct);
        setTimeout(() => {
          dialog.close();
          dialog.remove();
          $('climb')?.focus();
        }, 1100);
      } else if (room.answered === room.size) finish();
      else setTimeout(question, 750);
    };

    if (q.renderKind === 'text_short_answer') {
      const form = document.createElement('form');
      form.innerHTML =
        '<label>내 답<input required maxlength="60" autocomplete="off"></label><button>답 확인</button>';
      const input = form.querySelector('input');
      form.onsubmit = (event) => {
        event.preventDefault();
        if (input.value.trim()) answer(input.value.trim(), form.querySelector('button'));
      };
      $('choices').append(form);
      input.focus();
      return;
    }
    for (const [i, choice] of q.choices.entries()) {
      const button = document.createElement('button');
      if (q.renderKind === 'text_choice') button.textContent = choice;
      else {
        const img = new Image();
        img.src = imagePath(choice);
        img.alt = i + 1 + '번';
        button.append(img);
      }
      button.onclick = () => answer(choice, button);
      $('choices').append(button);
    }
  }
  function tick() {
    if (!room.start) {
      if (now() - room.joined >= 30 * 60000) {
        done = true;
        clearInterval(timer);
        forget();
        stage.textContent = '대기 시간이 끝났어요.';
      }
      return;
    }
    if (now() >= room.end || (!room.jump && room.answered === room.size) || room.finished) return finish();
    if (now() < room.start) {
      stage.innerHTML = '<h1>' + Math.ceil((room.start - now()) / 1000) + '</h1>';
      return;
    }
    if (!playing) {
      playing = true;
      if (room.jump) {
        $('game').classList.add('climbing');
        stopClimb = startClimb(stage, room, engine, record, persist);
        if (room.course === 'hansan-v2') {
          window.knolQuizClimb.ask = (onAnswer) => {
            if (done || now() >= room.end || stage.querySelector('dialog')) return;
            const dialog = document.createElement('dialog');
            dialog.className = 'climb-question';
            dialog.setAttribute('aria-label', '점프맵 퀴즈');
            dialog.oncancel = (event) => event.preventDefault();
            stage.append(dialog);
            question(dialog, onAnswer);
            // Opening our own modal returns focus from the map iframe synchronously.
            openingQuiz = true;
            try { dialog.showModal(); } finally { openingQuiz = false; }
          };
        }
      } else question();
      setTimeout(send, (room.jump ? 3000 : 8000) + Math.random() * 2000);
    }
    if ($('time')) $('time').textContent = clock(room.end - now());
  }
  stage.innerHTML = `<small>${names[room.bank]} · ${room.size}문항</small><h1><bdi data-my-name></bdi> 준비 완료!</h1><p>선생님이 시작하기를 기다리고 있어요.</p>`;
  markSeat();
  if (!room.start) mountDrawing(stage);
  const timer = setInterval(tick, 200);
  window.addEventListener(
    'pagehide',
    () => {
      done = true;
      clearInterval(timer);
    },
    { once: true },
  );
  room.joined ??= room.now;
  persist();
  tick();
  listen();
}
function validProgress(saved, state, questions) {
  if (!saved || !Number.isSafeInteger(saved.answered) || saved.answered < 0 ||
      !Number.isSafeInteger(saved.correct) || saved.correct < 0 || saved.correct > saved.answered ||
      (!state.jump && saved.answered > state.size) || saved.correct * 10 < (state.score || 0)) return false;
  const counts = typeCounts(questions.map(typeId), saved.answered);
  let total = 0;
  for (const [id, count] of counts) {
    const n = saved.mistakes?.[id] ?? 0;
    if (!Number.isInteger(n) || n < 0 || n > count) return false;
    total += n;
  }
  return total === saved.answered - saved.correct;
}

async function enter(seat, automatic = false) {
  const saved = await recovery.checkpoint(seat);
  if (automatic && !saved) return;
  let preview;
  try {
    preview = await api('preview', seat);
  } catch (error) {
    // Preserve late submission retries after the host closed the round.
    if (error.status !== 409 || !saved) throw error;
    const state = await api('state', { ...seat, token: saved.token });
    if (state.submitted) {
      recovery.forget(saved);
      throw Object.assign(new Error(), { status: 409, action: 'submitted' });
    }
    const questions = await prepare(state);
    if (!validProgress(saved, state, questions)) throw Object.assign(new Error(), { status: 400 });
    play({ ...saved, ...state }, questions);
    return;
  }
  if (preview.submitted) {
    if (saved) recovery.forget(saved);
    throw Object.assign(new Error(), { status: 409, action: 'submitted' });
  }
  if (automatic && (preview.round !== saved.round || preview.generation !== saved.generation)) return;
  const questions = await prepare(preview);
  // Do not displace the previous player until this browser has the question assets.
  const latest = await recovery.checkpoint(seat);
  const state = await api('join', {
    ...seat, late: true, transfer: true, previous: latest?.token,
    round: preview.round, generation: preview.generation,
  });
  state.num = seat.num;
  const remote = await recovery.restore(state);
  const local = state.useLocal && latest?.round === state.round ? latest : null;
  const progress = [local, remote].filter(item => validProgress(item, state, questions))
    .sort((a, b) => b.answered - a.answered)[0] ||
    { answered: (state.score || 0) / 10, correct: (state.score || 0) / 10, mistakes: {} };
  if (state.jump) {
    const climb = progress.climb || { height: 0, peak: 0 };
    climb.peak = Math.max(climb.peak, state.peak || 0);
    if (climb.position) climb.position.peak = climb.peak;
    progress.climb = climb;
  }
  play({ ...progress, ...state }, questions);
}
$('join').onsubmit = async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  button.textContent = '문제 준비 중…';
  const f = new FormData(e.target);
  const auth = { code: f.get('code'), num: identity.num };
  try {
    await enter(auth);
  } catch (error) {
    warn(error);
  } finally {
    button.disabled = false;
    button.textContent = '참여하기';
  }
};
const roomCode = new URLSearchParams(location.search).get('code');
const qr = /^\d{6}$/.test(roomCode || '') ? roomCode : null;
$('loginLink').href = apiOrigin + (qr ? '/student' : '/login');
function showSeat(user) {
  identity.quizName = user.quizName || '';
  const seat = (identity.quizName ? identity.quizName + ' · ' : '') + identity.num + '번';
  $('mySeat').textContent = '내 참여 이름  ' + seat;
  const shown = document.querySelector('[data-my-name]');
  if (shown && !shown.hasAttribute('data-only-number')) shown.textContent = seat;
}
let checking = false, refreshName = false;
// Another tab can edit the profile while the code field is filled out. The
// notification carries no identity; recheck the current signed-in account.
function followNameChanges() {
  try {
    const channel = new BroadcastChannel('knolquiz-name');
    channel.onmessage = ({data}) => {
      if (data !== 'saved' || locked) return;
      refreshName = true;
      if (!checking) verify();
    };
    window.addEventListener('pagehide', () => channel.close(), {once:true});
  } catch { /* Focus and visibility events still verify the session. */ }
}
async function verify() {
  if (checking || locked || (document.hidden && !refreshName)) return;
  checking = true;
  refreshName = false;
  try {
    const user = await api('identity');
    if (identity) {
      if (user.scope !== identity.scope) return changedAccount();
      if (identity.role === 'student') showSeat(user);
      if (document.hidden) return;
      $('checking').hidden = true;
      document.documentElement.style.visibility = '';
      return;
    }
    const { role, num, scope } = user;
    // Students never render the teacher's standings or ceremony.
    if (role === 'teacher') {
      const styles = $('awardStyles');
      if (styles) styles.replaceWith(styles.content.cloneNode(true));
      ({ rank, standings, presentAwards, playerLabel } = await import('./standings.js?v=20261230-names'));
    }
    if (role === 'student') {
      if (!globalThis.crypto?.subtle) {
        $('loginStatus').textContent = '안전한 이어하기를 위해 HTTPS 주소로 접속해 주세요.';
        return;
      }
      recovery = await createRecovery({ ...user, trial });
    }
    identity = { role, num, scope };
    $('error').textContent = '';
    $('join').hidden = role !== 'student';
    $('teacher').hidden = role !== 'teacher';
    $('teacher').open = role === 'teacher';
    if (role === 'teacher') {
      if (new URLSearchParams(location.search).get('game') === 'jump') $('setup').elements.game.value = 'jump';
      const { game, course, bank, tie } = $('setup').elements;
      const syncCourse = () => {
        $('courseField').hidden = game.value !== 'jump';
        const chosen = savedTie(game.value === 'jump');
        tie.replaceChildren(...Object.entries(tieRules(game.value === 'jump')).map(([id, text]) => new Option(text, id)));
        tie.value = chosen;
        if (!tie.value) tie.value = 'correct';
      };
      tie.onchange = () => {
        const jump = game.value === 'jump';
        tieChoices.set(jump, tie.value);
        try { localStorage.setItem(tieKey(jump), tie.value); } catch { /* This visit only. */ }
      };
      game.onchange = syncCourse;
      syncCourse();
      course.onchange = () => {
        const average = 'average-chance-100.json';
        if (course.value === 'hansan-v2' && user.banks.includes(average)) bank.value = average;
      };
      const localFields = $('localTeacherFields');
      if (user.requiresKey) localFields.replaceWith(localFields.content.cloneNode(true));
      else localFields.remove();
      for (const [file, label] of Object.entries(names)) {
        if (user.banks.includes(file)) $('setup').elements.bank.add(new Option(label, file));
        $('filter').add(new Option(label, file));
      }
    } else {
      $('join').elements.code.value = qr || '';
      showSeat(user);
      followNameChanges();
      const saved = qr ? null : await recovery.checkpoint();
      if (qr || (saved && saved.num === num)) {
        try {
          $('loginStatus').textContent = '수업에 참여하고 있어요…';
          await enter({ code: qr || saved.code, num }, !qr);
          if (!$('game').hidden) return;
        } catch (error) {
          warn(error);
        }
      }
    }
    const warning = $('error').textContent;
    show('home');
    $('error').textContent = warning;
  } catch (error) {
    if (identity) {
      if (error.status === 401 || error.status === 403) return changedAccount();
      // Do not reveal an old account's screen on a shared device until verified.
      if (document.documentElement.style.visibility === 'hidden') {
        $('checking').hidden = false;
        setTimeout(verify, 3000);
      }
      return;
    }
    $('loginStatus').textContent =
      error.status === 401
        ? qr
          ? '참여 코드 ' + qr + ' · 학생 계정으로 로그인한 뒤 이 화면으로 돌아와 주세요.'
          : '학생 또는 교사 계정으로 로그인해 주세요.'
        : error.status === 403
          ? '학급에 등록된 학생 또는 교사 계정으로 로그인해 주세요.'
          : '로그인 상태를 확인하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.';
    $('loginActions').hidden = false;
  } finally {
    checking = false;
    if (refreshName) verify();
  }
}
$('checkLogin').onclick = verify;
window.addEventListener('pageshow', (event) => {
  if (event.persisted) changedAccount();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && identity) document.documentElement.style.visibility = 'hidden';
  if (!document.hidden) verify();
});
let openingQuiz = false;
window.addEventListener('focus', () => { if (!openingQuiz) verify(); });
purgeExpired();
verify();

import { medalStyle, raisedMedal, heroes, podium } from './award-art.js';
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const display = p => p.quizName ? p.quizName + ' · ' + p.num + '번' : p.num + '번';
export const playerLabel = p => escapeText(display(p));
const meters = (value) => (value / 100).toFixed(2) + ' m';
const value = (p, jump) => (jump ? p.peak : p.score);
const right = p => p.correct ?? p.score / 10;
const accuracy = p => p.answered ? right(p) / p.answered : 0;
// What separates equal records, in order. The teacher picks one per class:
// 'correct' (default), 'rate' (accuracy first) or 'none' (share the place).
const breakers = { correct: [right, accuracy], rate: [accuracy, right], none: [] };
const tieKeys = tie => breakers[tie] || breakers.correct;

// Players who are still equal share a place and the next record takes the next
// one (1, 1, 2, 3), so a tie never empties a step. Board, ceremony and report
// all use this. Accuracy exists only after submission, so a live climb is split
// by correct answers alone; a quiz score already is the number of them.
export function rank(players, jump, final = false, tie) {
  const live = jump && tieKeys(tie)[0] === right ? [right] : [];
  const keys = [p => value(p, jump), ...(final ? tieKeys(tie) : live)];
  const compare = (a, b) => {
    for (const key of keys) if (key(a) !== key(b)) return key(b) - key(a);
    return 0;
  };
  const ordered = players
    .filter((p) => !final || (p.answered !== undefined && (p.answered > 0 || (jump && p.peak > 0))))
    .sort((a, b) => compare(a, b) || a.num - b.num);
  let place = 0;
  return ordered.map((p, i) => {
    if (!i || compare(p, ordered[i - 1])) place++;
    return { ...p, place };
  });
}
export function standings(room, previous = new Map()) {
  const sorted = rank(room.players, room.jump, false, room.tie);
  const max = value(sorted[0] || { peak: 0, score: 0 }, room.jump);
  const places = new Map();
  const html = sorted.map((p, index) => {
    const mark = value(p, room.jump);
    const tied = sorted[index - 1]?.place === p.place || sorted[index + 1]?.place === p.place;
    const rise = (previous.get(p.num) ?? p.place) - p.place;
    const podium = mark > 0 && p.place <= 3;
    const progress = max ? 100 * mark / max : 0;
    const label = room.jump ? meters(p.peak) : p.score + '점';
    const detail = p.offline ? '연결 확인' : room.jump ? '현재 ' + meters(p.height) + ' · ' + p.score + '점'
      : p.answered !== undefined ? '제출 완료' : p.late ? '중간 합류' : '도전 중';
    places.set(p.num, p.place);
    const moved = rise > 0 && !p.offline && mark > 0;
    return `<div class="runner" data-seat-id="${p.num}" data-place="${p.place}"${podium ? ' data-medal="' + p.place + '"' : ''}${moved ? ' data-rising' : ''}${p.offline ? ' data-offline' : ''}>
      <b class="rank-mark">${tied && max ? '<em>공동</em>' : ''}${max ? p.place + '위' : '–'}</b>
      <div class="runner-top"><span class="runner-name${p.quizName ? ' named' : ''}">${p.quizName ? '<span>'+escapeText(p.quizName)+'</span> ' : ''}${p.num}번</span>
      ${moved ? '<span class="rise" aria-label="' + rise + '계단 상승">▲' + rise + '</span>' : ''}
      <strong>${label}</strong></div>
      <div class="runner-bottom"><div class="track" aria-hidden="true"><i style="width:${progress}%"></i></div>
      <small>${detail}</small></div></div>`;
  }).join('');
  const total = sorted.reduce((sum, p) => sum + value(p, room.jump), 0);
  const team = sorted.length % 3 === 0 ? '' : `<div class="team-total">
    <svg aria-hidden="true" viewBox="0 0 108 76" fill="none">
      <path d="M6 69L34 30L64 69Z" fill="#488ab8"/>
      <path d="M57 36V6" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
      <path d="M58 6q7-5 15 0t16 0l-5 8 5 7q-8 4-16 0t-15 0Z" fill="#ffcf52"/>
      <path d="M23 69L57 23L98 69Z" fill="#5beda9"/>
      <path d="M57 23L98 69H70L51 46Z" fill="#10ae9f"/>
      <path d="M40 46L57 23L77 45L62 41L55 49L49 43Z" fill="white"/>
      <path d="M19 7l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM92 30l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#ffdc69"/>
    </svg>
    <div>${room.jump ? '우리 반 최고 높이 합계' : '우리 반 총점'}<strong>${room.jump ? meters(total) : total + '점'}</strong></div>
  </div>`;
  return { html: html + team, places };
}

// The ceremony uses the same places as the final report and keeps every tied
// group together. A step stays empty only when there are too few records.
export function awardGroups(room) {
  const sorted = rank(room.players, room.jump, true, room.tie);
  return [3, 2, 1].flatMap(place => {
    const group = sorted.filter(p => p.place === place);
    if (!group.length) return [];
    const names = group.map(display);
    const aliases = group.map(p => p.quizName || '');
    const numbers = group.map(p => p.num);
    const label = (names.length > 1 ? '공동 ' : '') + place + '위';
    const mark = room.jump ? meters(group[0].peak) : group[0].score + '점';
    // Equal records on different steps need the reason in plain sight.
    const first = group[0];
    const rivals = sorted.filter(p => p.place !== place && value(p, room.jump) === value(first, room.jump));
    const why = tieKeys(room.tie).filter((key, i, keys) => rivals.some(p =>
      key(p) !== key(first) && keys.slice(0, i).every(k => k(p) === k(first))))
      .map(key => key === right ? '정답 ' + right(first) + '개' : '정답률 ' + Math.round(accuracy(first) * 1000) / 10 + '%');
    const candidates = group.map(({num,awardTag}) => ({num,tag:awardTag,place}));
    const seats = candidates.slice(0,3);
    return [{ place, label, mark, names, why, seats, candidates, aliases, numbers }];
  });
}

const twinkle = '<svg class="glint" viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M20 0Q21 19 40 20Q21 21 20 40Q19 21 0 20Q19 19 20 0"/></svg>';
const sizeClass = n => n > 24 ? 'crowd' : n > 8 ? 'many' : n > 3 ? 'several' : '';
const named = g => g.aliases.some(Boolean);
const listGroup = g => g.names.length > 3 || (named(g) && (g.names.length > 1 || g.aliases.some(a => [...a].length > 5)));
// Reveal long ties in readable batches without restarting the medal animation.
export function revealPages(group) {
  const size = named(group) ? 6 : 15;
  return Array.from({length:Math.ceil(group.names.length/size)}, (_,i) => ({
    start:i*size, end:Math.min(group.names.length,(i+1)*size)
  }));
}
function winners(group, plate = false, start = 0, end = group.names.length) {
  return group.names.slice(start,end).map((name,index) => {
    const i = start+index;
    if (!group.aliases[i]) return `<span>${escapeText(name)}</span>`;
    const alias = escapeText(group.aliases[i]);
    const number = group.numbers[i] + '번';
    return plate ? `<span class="plate-alias">${alias}</span>` :
      `<span class="award-alias"><bdi>${alias}</bdi> <small>${number}</small></span>`;
  }).join('');
}
// The climb of the classroom board, seen from the summit: the same teal peaks
// and flag under a clear sky. Flat shapes, painted once behind the podium.
const ridge = (points, fill) => `<path fill="${fill}" d="M${points.map(p => p.join(' ')).join('L')}V900H${points[0][0]}Z"/>`;
const snow = (x, y, w, h) => `<path fill="#fff" d="M${x} ${y}L${x+w} ${y+h}L${x+w*.52} ${y+h*.8}L${x+w*.2} ${y+h*1.12}L${x-w*.22} ${y+h*.78}L${x-w*.6} ${y+h*1.08}L${x-w} ${y+h}Z"/>`;
const cloud = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" fill="#fff" d="M22 60a22 22 0 0 1 4-43A34 34 0 0 1 90 8a26 26 0 0 1 40 14 20 20 0 0 1 2 38Z"/>`;
const backdrop = `<svg class="backdrop" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <defs><linearGradient id="awardSky" x2="0" y2="1"><stop stop-color="#7cc3f7"/><stop offset=".72" stop-color="#e3f3ff"/></linearGradient></defs>
  <path fill="url(#awardSky)" d="M0 0H1600V900H0Z"/>
  ${cloud(110, 120, 1.05)}${cloud(1392, 150, 1.15)}
  ${ridge([[0,610],[170,470],[330,600],[560,400],[760,590],[1010,430],[1210,590],[1430,410],[1600,540]], '#bcdcf6')}
  ${ridge([[0,700],[250,520],[430,660],[700,560],[930,690],[1220,520],[1600,700]], '#97cbea')}
  ${snow(560, 400, 52, 46)}${snow(1430, 410, 50, 45)}
  ${ridge([[0,640],[130,560],[390,700],[800,668],[1230,700],[1490,570],[1600,630]], '#6fcabf')}
  ${ridge([[0,690],[400,676],[800,670],[1200,676],[1600,690]], '#35aba0')}
</svg>`;

// Everyone receives the medal on the step of their own place and stays there.
// `data-state` on the step (waiting, next, now, done) is all that changes.
function winnerStep(g) {
  const { stand: [x, y], plate: [l, t, r, b] } = podium[g.place];
  const pc = n => +(100 * n).toFixed(2) + '%';
  const shown = Math.min(g.names.length, 3);
  // The medal is always the front layer, and the same one from start to end.
  const medal = extra => `<div class="medal-layer" style="${medalStyle(raisedMedal)}">
      <img class="medallion" width="320" height="320" alt="" src="./medal-${g.place}.webp">${extra}</div>`;
  const athletes = Array.from({ length: shown }, (_, i) => `<div class="athlete" data-winner="${g.seats[i].num}" style="--i:${i - (shown - 1) / 2}">
      <div class="award-pose" style="background-image:url(./award-${heroes[(g.place - 1 + i) % 3]}.png)"></div>
      ${medal(twinkle)}</div>`).join('');
  return `<div class="step tier${g.place}" data-state="waiting" style="--x:${pc(x)};--y:${pc(1 - y)}" data-count="${shown}">
    <i class="beam"></i>${athletes}<div class="athlete prize">${medal('')}</div>
    <div class="plate" style="left:${pc(l)};top:${pc(t)};width:${pc(r - l)};height:${pc(b - t)}">
      <div class="winners${named(g) ? ' named' : ''}">${g.names.length > 3 ? `<span>${g.label.split(' ')[0]} ${g.names.length}명</span>` : winners(g,true)}</div>
      <strong>${named(g) && g.names.length===1 ? g.numbers[0]+'번 · ' : ''}${[...(g.why.length > 1 ? [] : [g.mark]), ...g.why.map(text => text.split(' ')[1])].join(' · ')}</strong></div></div>`;
}

export function ceremony(room, title, groups = awardGroups(room)) {
  // A long tie does not fit on a front panel, so the closing text lists it.
  const listed = groups.reduce((n, g) => n + (listGroup(g) ? g.names.length : 0), 0);
  const rolls = groups.filter(listGroup).reverse().map(g =>
    `<div class="roll tier${g.place}"><b>${g.label}</b><div class="winners ${sizeClass(g.names.length)}${named(g) ? ' named' : ''}">${winners(g)}</div></div>`).join('');
  const brief = groups.filter(g => !listGroup(g)).reverse().map(g => `<li>${g.label} ${g.names.map(escapeText).join(', ')} ${[g.mark, ...g.why].join(', ')}</li>`).join('');
  return `<div class="arena${rolls ? ' listed' : ''}${listed > 24 ? ' packed' : ''}">
    <div class="scenery" aria-hidden="true">${backdrop}</div>
    <div class="show-top"><b>놀퀴즈 시상식</b><span>${title}${room.players.some(p => p.answered === undefined) ? ' · 제출자 기준' : ''}</span></div>
    <div class="award-body">
      <div class="show-copy"></div>
      <div class="finale" hidden>
        <h1>우리 반 <br>명예의 전당</h1>${rolls}
        <ol class="award-status">${brief}</ol>
        <p>함께 도전한 ${room.players.length}명 모두에게 <br>박수를 보내요</p>
      </div>
      <div class="podium" aria-hidden="true"><img class="blocks" width="1920" height="620" alt="" src="./podium.webp">${groups.map(winnerStep).join('')}</div>
    </div>
    <div class="celebrate" aria-hidden="true"></div>
    <div class="show-tools">
      <button id="holdAwards">일시정지</button>
      <button id="nextAward"></button>
      <button id="allAwards">전체 공개</button>
      <button id="again" hidden>다시 보기</button>
      <button id="leaveAwards">결과 보기</button>
    </div>
    <div class="award-status" role="status" aria-atomic="true"></div>
  </div>`;
}

// A little paper in the board's own colours, once per reveal. Compositor transforms only.
function burst(target, grand) {
  target.innerHTML = Array.from({ length: grand ? 36 : 16 }, (_, i) =>
    `<i style="left:${(i * 61.8 + 7) % 100}%;--x:${(i * 37) % 13 - 6}vw;--delay:${(i * 173) % 1500}ms;--t:${3400 + (i * 397) % 2200}ms;--s:${6 + (i * 5) % 7}px;--c:${['#ffcd35', '#155eb0', '#fff', '#10ae9f'][i % 4]}"></i>`).join('');
}

export function presentAwards(modal, room, title, onResults, apiOrigin) {
  const groups = awardGroups(room);
  if (!groups.length || modal.open) return;
  modal.innerHTML = ceremony(room, title, groups);
  const el = selector => modal.querySelector(selector);
  const arena = el('.arena'), copy = el('.show-copy'), finale = el('.finale');
  const hold = el('#holdAwards'), next = el('#nextAward'), all = el('#allAwards'), again = el('#again');
  const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let page = 0, step = 0, timer, paused = false, until, remaining;
  const done = () => step >= groups.length * 2;
  function schedule() {
    clearTimeout(timer);
    if (paused || done() || !modal.open) return;
    until = performance.now() + remaining;
    timer = setTimeout(advance, remaining);
  }
  function advance() {
    if (!modal.open || done()) return;
    if (step % 2 && page + 1 < revealPages(groups[Math.floor(step/2)]).length) page++;
    else { page = 0; step++; }
    paint();
  }
  function paint() {
    clearTimeout(timer);
    const complete = done();
    copy.hidden = complete;
    finale.hidden = !complete;
    hold.hidden = next.hidden = all.hidden = complete;
    again.hidden = !complete;
    hold.textContent = paused ? '계속하기' : '일시정지';
    arena.classList.remove('frozen');
    if (!page || complete) el('.celebrate').replaceChildren();
    copy.replaceChildren();
    el('.award-body').scrollTop = 0;
    const turn = Math.floor(step / 2);
    groups.forEach((g, i) => {
      el('.step.tier' + g.place).dataset.state = complete ? 'cheer' : i < turn ? 'done' : i > turn ? 'waiting' : step % 2 ? 'now' : 'next';
    });
    if (complete) {
      arena.dataset.scene = 'finale';
      arena.dataset.place = '1';
      el('[role=status]').textContent = '전체 순위 공개';
      if (motion) burst(el('.celebrate'), true);
      if (modal.contains(document.activeElement)) again.focus({preventScroll:true});
      return;
    }
    const group = groups[turn];
    const { place, label, mark, names, why } = group;
    const revealing = step % 2 === 1;
    arena.dataset.place = place;
    arena.dataset.scene = revealing ? 'winner' : 'mystery';
    const pages = revealPages(group);
    const {start,end} = pages[page];
    const shown = names.slice(start,end);
    const more = revealing && page + 1 < pages.length;
    const finalGroup = step + 1 === groups.length * 2;
    const measure = room.jump ? '최고 높이' : '점수';
    const message = revealing ? label + ' · ' + shown.join(', ') + ' · ' + [mark, ...why].join(' · ') : label + ' · ' + mark + ' · 주인공은 누구일까요?';
    el('[role=status]').textContent = message;
    const progress = groups.map((g, i) => `<span class="${i < turn ? 'done' : i === turn ? 'now' : ''}">${g.place}위</span>`).join('');
    copy.innerHTML = `<div class="medal-path" aria-hidden="true">${progress}</div>
      ${revealing ? `<div class="revealed${page ? ' continued' : ''}"><b>${label}</b>
        ${pages.length>1 ? `<span class="batch-count">${start+1}–${end} / ${names.length}명</span>` : ''}
        <div class="winners ${sizeClass(shown.length)}${named(group) ? ' named' : ''}${pages.length>1 ? ' batch' : ''}">${winners(group,false,start,end)}</div>
        <p class="record"><span>${measure}</span> <strong>${mark}</strong></p>${why.length ? `<p class="why">동점 비교 · ${why.join(' · ')}</p>` : ''}</div>` :
        `<div class="mystery"><b>${label}</b><strong>${mark}</strong><p>이 기록의 주인공은 <br>누구일까요?</p></div>`}`;
    next.textContent = more ? '다음 수상자' : finalGroup ? '시상대 보기' : revealing ? '다음 순위' : place + '위 공개';
    if (revealing && !page && motion) burst(el('.celebrate'), place === 1);
    remaining = page ? 3800 : revealing ? Math.max(place === 1 ? 6600 : 5200, // the name arrives with the lifted medal
       Math.min(12000, shown.length * 400))
      : place === 1 ? 4000 : 3000;
    schedule();
  }
  hold.onclick = () => {
    if (!paused) remaining = Math.max(0, until - performance.now());
    paused = !paused;
    hold.textContent = paused ? '계속하기' : '일시정지';
    arena.classList.toggle('frozen', paused);
    schedule();
  };
  next.onclick = advance;
  all.onclick = () => { page = 0; step = groups.length * 2; paint(); };
  again.onclick = () => {
    page = 0;
    step = 0;
    paused = false;
    paint();
    next.focus({preventScroll:true});
  };
  el('#leaveAwards').onclick = () => { onResults(); modal.close(); };
  const longTie = groups.some(g => g.candidates.length > 3);
  const seats = groups.flatMap(g => g.candidates).filter(s => s.tag)
    .map(({num,tag,place}) => longTie ? {num,tag,place} : {num,tag});
  const controller = new AbortController();
  if (apiOrigin && seats.length) {
    import('./student-awards.js?v=20261230-names').then(({dressWinners}) =>
      dressWinners(arena, apiOrigin, room.code, seats, controller.signal)
    ).catch(() => {}); // The built-in cast is immediately usable, even offline.
  }
  modal.onclose = () => {
    controller.abort();
    clearTimeout(timer);
    modal.replaceChildren();
    modal.onclose = null;
  };
  modal.showModal();
  paint();
  next.focus({preventScroll:true});
}

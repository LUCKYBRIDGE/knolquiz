import { medalStyle } from './award-art.js';
const meters = (value) => (value / 100).toFixed(2) + ' m';
const value = (p, jump) => (jump ? p.peak : p.score);
export function rank(players, jump, final = false) {
  const ordered = players
    .filter((p) => !final || (p.answered !== undefined && (p.answered > 0 || (jump && p.peak > 0))))
    .sort((a, b) => value(b, jump) - value(a, jump) || a.num - b.num);
  let place = 0;
  return ordered.map((p, i) => {
    if (!i || value(p, jump) !== value(ordered[i - 1], jump)) place = i + 1;
    return { ...p, place };
  });
}
export function standings(room, previous = new Map()) {
  const sorted = rank(room.players, room.jump);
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
      <div class="runner-top"><span class="runner-name">${p.num}번</span>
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

// The ceremony uses the same competition ranks as the final report. Keep the
// entire tied group together and never invent a place that was skipped.
export function awardGroups(room) {
  const sorted = rank(room.players, room.jump, true);
  return [3, 2, 1].flatMap(place => {
    const group = sorted.filter(p => p.place === place);
    if (!group.length) return [];
    const names = group.map(p => p.num + '번');
    const label = (names.length > 1 ? '공동 ' : '') + place + '위';
    const mark = room.jump ? meters(group[0].peak) : group[0].score + '점';
    return [{ place, label, mark, names }];
  });
}

const twinkle = '<svg class="glint" viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M20 0Q21 19 40 20Q21 21 20 40Q19 21 0 20Q19 19 20 0"/></svg>';
const sizeClass = n => n > 24 ? 'crowd' : n > 8 ? 'many' : n > 3 ? 'several' : '';
function winners(group) {
  return group.names.map(name => `<span>${name}</span>`).join('');
}
function cup(place) {
  return `<div class="cup-display"><img class="cup" alt="" width="640" height="640" src="./cup-${place}.webp">${twinkle.repeat(3)}</div>`;
}

// The white host is drawn in the same style as the KnolQuiz mark. The
// jump map heroes represent seats, without loading personal profiles.
const hostArt = `<svg class="host-art" viewBox="0 0 160 190" aria-hidden="true">
  <ellipse cx="75" cy="179" rx="61" ry="8" fill="#090a29" opacity=".35"/>
  <g stroke="#172439" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M47 149l-8 21q-1 10 17 6l10-20m22-2 6 22q24 3 19-7l-9-19" fill="white"/>
    <path d="M35 98Q5 87 8 108q1 10 29 17" fill="white"/>
    <path d="M24 132C17 70 36 36 80 35q54 0 49 102c-1 42-99 39-105-5" fill="white"/>
    <path d="M31 130q21 25 94-1l-2 13q-17 35-87 10Z" fill="#cbdef9" stroke="none"/>
    <path d="M32 53L50 5l16 23L92 7l-1 25 28-13-7 33Q68 39 32 53Z" fill="#ffda56"/>
    <path d="M66 35l6-7 8 6-6 8Z" fill="#ff7960" stroke-width="3"/>
    <path d="M61 80q9-14 17 0M96 80q8-14 16 0" fill="none"/>
    <path d="M78 92h19q-8 23-19 0Z" fill="#f17975" stroke-width="3"/>
    <path d="M49 117l20 9v-5l20-6v24l-21-8-19 9Z" fill="#ff6566"/>
    <path stroke="#ffb2ae" stroke-width="7" d="M54 92h5m50 0h5"/>
    <g class="give"><path d="M110 136q39-1 41-33c-1-17-25-17-24 0l-19 6" fill="#fff"/>
    <path d="M143 74l5-10m3 21 7-5" stroke="#ffda56"/></g>
  </g>
</svg>`;

function medalist(place, count) {
  const players = Array.from({length:Math.min(count,3)}, (_,i) => {
    const row = (place-1+i)%3;
    const poses = [0,1,2].map(frame => `<div class="award-pose pose${frame}" style="background-position:${frame*50}% ${row*50}%">
      <div class="medal-layer" style="${medalStyle(frame)}">
        <img class="medallion" width="320" height="320" alt="" src="./medal-${place}.webp">${twinkle}
      </div>
    </div>`).join('');
    return '<div class="athlete">'+poses+'</div>';
  });
  return `<div class="honor" aria-hidden="true">
    ${hostArt}
    <div class="honorees">${players.join('')}</div>
    <div class="bravo">축하해요!</div>
  </div>`;
}

export function ceremony(room, title, groups = awardGroups(room)) {
  const colors = ['#ffcf47', '#5af3c9', '#ff8ba5', '#b7baff'];
  const crowd = room.players.map((_, i) => `<i style="--delay:${(i%12)*75}ms;--pen:${colors[i%4]}"></i>`).join('');
  const podium = [2, 1, 3].map(place => {
    const g = groups.find(group => group.place === place);
    if (!g) return '';
    return `<div class="step tier${place}">${cup(place)}
      <div class="plinth"><b>${g.label}</b><div class="winners ${sizeClass(g.names.length)}">${winners(g)}</div>
      <strong>${g.mark}</strong></div></div>`;
  }).join('');
  return `<div class="arena">
    <div class="scenery" aria-hidden="true">
      <i class="beam left"></i><i class="beam right"></i><i class="halo"></i>
      <div class="audience"></div><div class="floor"></div>
    </div>
    <div class="show-top"><span class="festival">놀퀴즈 <i>✦</i> 트로피 시상식</span><span>${title} · ${room.jump ? '최고 높이' : '점수'}${room.players.some(p => p.answered === undefined) ? ' · 제출자 기준' : ''}</span></div>
    <div class="award-body">
      <div class="center-stage"></div>
      <div class="finale" hidden>
        <h1>우리 반 명예의 전당</h1>
        <div class="podium">${podium}</div>
        <p>함께 도전한 ${room.players.length}명 모두에게 박수를 보내요!</p>
        <div class="fanlights" aria-hidden="true">${crowd}</div>
      </div>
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

// Every burst is finite. The ribbons and sparks use compositor transforms only.
function burst(target, grand) {
  const colors = ['#ffdb62', '#69f2e9', '#ff8fb0', '#aa91ff', '#fff7ea'];
  target.innerHTML = Array.from({ length: grand ? 72 : 32 }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    const x = side * (7 + (i * 37) % 50);
    return `<i style="--x:${x}vw;--y:-${25 + (i * 23) % 52}vh;--delay:${(i % 11) * 35}ms;--t:${1900 + (i * 137) % 1200}ms;left:${side > 0 ? 0 : 100}%;color:${colors[i % 5]}"><span></span></i>`;
  }).join('');
}

export function presentAwards(modal, room, title, onResults) {
  const groups = awardGroups(room);
  if (!groups.length || modal.open) return;
  modal.innerHTML = ceremony(room, title, groups);
  const el = selector => modal.querySelector(selector);
  const arena = el('.arena'), stage = el('.center-stage'), finale = el('.finale');
  const hold = el('#holdAwards'), next = el('#nextAward'), all = el('#allAwards'), again = el('#again');
  const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let step = 0, timer, paused = false, until, remaining;
  const done = () => step >= groups.length * 2;
  function schedule() {
    clearTimeout(timer);
    if (paused || done() || !modal.open) return;
    until = performance.now() + remaining;
    timer = setTimeout(advance, remaining);
  }
  function advance() {
    if (!modal.open || done()) return;
    step++;
    paint();
  }
  function paint() {
    clearTimeout(timer);
    const complete = done();
    stage.hidden = complete;
    finale.hidden = !complete;
    hold.hidden = next.hidden = all.hidden = complete;
    again.hidden = !complete;
    hold.textContent = paused ? '계속하기' : '일시정지';
    arena.classList.toggle('paused', paused);
    el('.celebrate').replaceChildren();
    stage.replaceChildren();
    el('.award-body').scrollTop = 0;
    if (complete) {
      arena.dataset.scene = 'finale';
      arena.dataset.place = '1';
      el('.award-status').textContent = '전체 순위 공개';
      if (motion) burst(el('.celebrate'), true);
      if (modal.contains(document.activeElement)) again.focus({preventScroll:true});
      return;
    }
    const group = groups[Math.floor(step / 2)];
    const { place, label, mark, names } = group;
    const revealing = step % 2 === 1;
    arena.dataset.place = place;
    arena.dataset.scene = revealing ? 'winner' : 'mystery';
    const finalGroup = step + 1 === groups.length * 2;
    const message = revealing ? label + ' · ' + names.join(', ') + ' · ' + mark : place + '위의 주인공은?';
    el('.award-status').textContent = message;
    const progress = groups.map((g, i) => `<span class="${2*i < step ? 'lit' : ''}">${g.place}위</span>`).join('');
    stage.innerHTML = `<div class="medal-path" aria-hidden="true">${progress}</div>
      ${revealing ? `<div class="solo tier${place}">${medalist(place, names.length)}
        <div class="prize-card"><b>${label}</b>
        <div class="winners ${sizeClass(names.length)}">${winners(group)}</div>
        <strong>${mark}</strong></div></div>` :
        `<div class="mystery"><div class="seal"><span>${place}<small>위</small></span></div>
          <h1>${message}</h1><div class="roll"><i></i><i></i><i></i></div></div>`}
    `;
    next.textContent = finalGroup ? '시상대 보기' : revealing ? '다음 순위' : place + '위 공개';
    if (revealing && motion) burst(el('.celebrate'), place === 1);
    remaining = revealing ? Math.max(place === 1 ? 5200 : 3900, Math.min(12000, names.length * 400))
      : place === 1 ? 3600 : 2400;
    schedule();
  }
  hold.onclick = () => {
    if (!paused) remaining = Math.max(0, until - performance.now());
    paused = !paused;
    hold.textContent = paused ? '계속하기' : '일시정지';
    arena.classList.toggle('paused', paused);
    schedule();
  };
  next.onclick = advance;
  all.onclick = () => { step = groups.length * 2; paint(); };
  again.onclick = () => {
    step = 0;
    paused = false;
    paint();
    next.focus({preventScroll:true});
  };
  el('#leaveAwards').onclick = () => { onResults(); modal.close(); };
  modal.onclose = () => {
    clearTimeout(timer);
    modal.replaceChildren();
    modal.onclose = null;
  };
  modal.showModal();
  paint();
  next.focus({preventScroll:true});
}

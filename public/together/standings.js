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
const trophy = `<svg aria-hidden="true" class="cup" viewBox="0 0 220 184">
<defs><linearGradient id="gold"><stop stop-color="#e1860e"/><stop offset=".25" stop-color="#ffdd58"/><stop offset=".45" stop-color="#fff6ae"/><stop offset=".72" stop-color="#ffcf37"/><stop offset="1" stop-color="#d97909"/></linearGradient></defs>
<g stroke="#b86a14" stroke-width="3" fill="url(#gold)"><path d="M48 33H18Q20 92 74 99L67 84Q38 80 32 46H53M172 33H202Q200 92 146 99L153 84Q182 80 188 46H167"/>
<path d="M100 104Q105 140 78 144V154H142V144Q115 140 120 104Z"/><path d="M49 26Q51 114 110 120Q169 114 171 26Z"/>
<rect x="42" y="17" width="136" height="15" rx="7"/><rect x="66" y="151" width="88" height="22" rx="6" fill="#183356"/>
<rect x="85" y="156" width="50" height="11" rx="2"/>
<path d="M110 40L119 57L139 60L124 74L128 94L110 84L92 94L96 74L81 60L101 57Z" fill="#ffae16" stroke="#fff4bd"/></g>
<path d="M70 42Q73 78 87 92" stroke="white" stroke-width="7" opacity=".65" fill="none" stroke-linecap="round"/></svg>`;
export function ceremony(room, title) {
  const sorted = rank(room.players, room.jump, true);
  const colors = ['#ffcf43', '#4ff6bd', '#ff917f', '#a895ff', '#fff'];
  const podium = [2, 1, 3]
    .map((place) => {
      const group = sorted.filter((p) => p.place === place);
      if (!group.length) return '';
      const leader = group[0];
      return `<div class="step tier${place}"><div>${group.map((p) => p.num + '번').join(' · ')}</div><b>${group.length > 1 ? '공동 ' : ''}${place}위</b><strong>${room.jump ? meters(leader.peak) : leader.score + '점'}</strong></div>`;
    })
    .join('');
  return `<div class="celebrate">${Array.from({ length: 48 }, (_, i) => `<i style="left:${(i * 23) % 100}%;background:${colors[i % 5]};animation-delay:${1.65 + (i % 9) / 9}s;animation-duration:${2.2 + (i % 7) / 5}s"></i>`).join('')}</div>
 <div class="spotlight"><small>놀퀴즈 · ${room.jump ? '최고 높이' : '점수'} 시상식</small><h1>${title}</h1>${trophy}
 <div class="podium">${podium}</div><p>함께 도전한 ${sorted.length}명 모두에게 박수를 보내요!</p>
 <button id="again">다시 보기</button> <button id="leaveAwards">결과로 돌아가기</button></div>`;
}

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
export function standings(room) {
  const sorted = rank(room.players, room.jump);
  const max = Math.max(1, value(sorted[0] || { peak: 0, score: 0 }, room.jump));
  return sorted
    .map(
      (p) => `<div class="runner"${p.place === 1 ? ' data-first' : ''}><b>${p.place}위</b><span>${p.num}번</span>
   <div class="track"><i style="width:${(100 * value(p, room.jump)) / max}%"></i></div>
   <strong>${room.jump ? meters(p.peak) : p.score + '점'}</strong>
   <small>${p.offline ? '연결 확인' : room.jump ? '현재 ' + meters(p.height) + ' · ' + p.score + '점' : p.answered !== undefined ? '제출 완료' : p.late ? '중간 합류' : '도전 중'}</small></div>`,
    )
    .join('');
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

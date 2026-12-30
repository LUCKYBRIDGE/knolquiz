const alphabet = '.0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_';
const palette = [
  null, "0a090a", "fff5e9", "422d30", "835044", "972715", "f99110", "fbb239",
  "ffdf78", "19260f", "365938", "62915b", "78a869", "98ca7d", "d0e992", "8f181c",
  "d83332", "601710", "1d1716", "352526", "543d3b", "72534c", "958383", "7c412b",
  "b9764e", "d89468", "e9a87b", "fac694", "fbd6ba", "ffe5d3", "ac739c", "5a1d2f",
  "300852", "181d42", "2c355d", "39446d", "51618b", "808490", "bbb8a6", "e1e3d5",
  "986732", "ffd560", "5a402f", "875736", "b48150", "c99955", "e0b875", "a0aa91",
  "491075", "394536", "416087", "262b21", "151711", "63543a", "691319", "71170c",
  "b51c1e", "2a132c", "962ac3", "e98cfa", "fffff5", "691494", "50362b", "59664b"
];

// Same packed pixels as the profile editor. Only loaded by the teacher on demand.
const colors = palette.map(hex => hex && parseInt(hex,16));
const cells = 128 * 192;
export function unpackAward(frame) {
  if (typeof frame !== 'string' || frame.length > cells + 1 || frame.length % 2 !== 1) return null;
  if (frame[0] === '!') return frame.length === cells + 1 && /^![.0-9a-zA-Z_]+$/.test(frame) ? frame.slice(1) : null;
  if (frame[0] !== '~') return null;
  let out = '';
  for (let i = 1; i < frame.length; i += 2) {
    const n = alphabet.indexOf(frame[i]) + 1;
    if (!n || !alphabet.includes(frame[i+1]) || out.length + n > cells) return null;
    out += frame[i+1].repeat(n);
  }
  return out.length === cells ? out : null;
}
function draw(frames) {
  if (!Array.isArray(frames) || frames.length !== 3) return;
  const raw = frames.map(unpackAward);
  if (!raw[2] || !/[^.]/.test(raw[2]) || frames.some((f,i) => f !== null && !raw[i])) return;
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(128,192);
  for (let i=0;i<3;i++) {
    const pixels = raw[i] || (i === 0 && raw[1]) || raw[2];
    for (let j=0;j<cells;j++) {
      const c = colors[alphabet.indexOf(pixels[j])];
      image.data[j*4] = c >> 16;
      image.data[j*4+1] = (c >> 8) & 255;
      image.data[j*4+2] = c & 255;
      image.data[j*4+3] = c === null ? 0 : 255;
    }
    ctx.putImageData(image,128*i,0);
  }
  return canvas;
}
export async function dressWinners(arena, origin, code, seats, signal) {
  if (!seats.length || seats.length > 60 || signal.aborted) return;
  const response = await fetch(origin + '/api/v1/character/award-board', {
    method:'POST', credentials:'include', cache:'no-store', redirect:'error',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({code,seats}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(1800)]),
  });
  if (!response.ok) return;
  const {success,data} = await response.json();
  if (!success || !Array.isArray(data) || data.length > Math.min(9,seats.length) || signal.aborted || !arena.isConnected) return;
  const used = new Set();
  for (const row of data) {
    const seat = seats.find(s => s.num === row?.num);
    if (!seat || used.has(row.num)) continue;
    used.add(row.num);
    const large = seat.place && seats.filter(s => s.place === seat.place).length > 3;
    const athlete = large
      ? arena.querySelector('.tier'+seat.place+' [data-winner]:not(.student-art)')
      : arena.querySelector('[data-winner="'+row.num+'"]');
    const canvas = draw(row.frames);
    if (!canvas || !athlete) continue;
    athlete.dataset.winner = row.num;
    const pose = athlete.querySelector('.award-pose');
    pose.style.backgroundImage = 'none';
    pose.replaceChildren(canvas);
    athlete.classList.add('student-art');
    if (!row.frames[1]) athlete.classList.add('skip-lift');
    if (!row.frames[0]) athlete.classList.add(row.frames[1] ? 'start-lift' : 'skip-receive');
  }
}

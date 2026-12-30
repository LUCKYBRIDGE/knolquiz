// Draws one frame of a hero receiving, lifting or waving the medal.
// Face, hat, emblem, belt and hem are the original pixels. Arms, sleeves and
// the cloth that the original arms used to hide are rebuilt around the joints.
const W = 128, H = 192, mid = 63.5;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (t, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, t));
const ramp = (t, a, b) => clamp((t - a) / (b - a));

// cloth: deep shade, shade, base, light. skin: the same order.
const costumes = {
  sejong: {
    cloth: 'geTT', skin: 'pqrs', lining: 'g', wide: [10.5, 10.5, 12.5], hang: 5, open: [.95, .9], mouth: 3.4,
    underVest: false, chin: 88, hem: 162, hip: 118,
  },
  leesunsin: {
    cloth: 'gS44', skin: 'opqr', lining: 'h', wide: [9, 9, 7.5], hang: 1.5, open: [.96, .95], mouth: 1.8,
    underVest: true, chin: 86, hem: 161, hip: 117,
  },
  heonanseolheon: {
    cloth: '89ab', skin: 'oqrs', lining: 'U', wide: [10, 11.5, 8], hang: 4, open: [.96, .94], mouth: 2.2,
    cuff: 'Uuuu', underVest: false, chin: 90, hem: 178, hip: 134,
  },
};

// # outline, d deep, s shade, b base, l light. Drawn for the screen-right hand,
// except the open palm, which is the empty screen-left one.
const hands = {
  cup: [
    '......####....',
    '...###lbb##...',
    '..#llbbbbbb#..',
    '.##ssbbbbbbbb.',
    '#lb##sbbbbbbb.',
    '#bbbb#bbbbbbs.',
    '.####bbbbbsss.',
    '.#lbbbbbbsss..',
    '..##sssss##...',
    '....#####.....'],
  grip: [
    '...##.##.##..',
    '..#ll#ll#lb#.',
    '.##lb#lb#bb#.',
    '#bl#bb#bb#bs#',
    '#bb#bs#bs#bs#',
    '#bbb#s##s#ss#',
    '#sbbbbbbbbs#.',
    '.#sbbbbbbs#..',
    '..#sbbbbs#...',
    '..#sbbbss#...',
    '...#bbbs#....'],
  palm: [
    '....##.##.......',
    '...#lb#lb##.....',
    '.###lb#lb#bb#...',
    '#lb#lb#lb#bb#...',
    '#lb#bb#bb#bs#...',
    '.#bbbs#bs#bs#.#.',
    '.#bbbbbbbbbs##b#',
    '..#bbbbbbbbs#bb#',
    '..#bllbbbbbsbb#.',
    '..#blbbbbsbbs#..',
    '...#bbbbsbbs#...',
    '...#sbbbbbs#....',
    '....#sbbs#......',
    '....#bbbs#......'],
};

const blank = () => Array(W * H).fill('.');
function over(under, layer) {
  layer.forEach((c, i) => { if (c !== '.') under[i] = c; });
}

// A single piece of cloth from shoulder to wrist: circles along a rounded
// elbow, sagging wherever the arm is level.
function sleeve(name, side, { shoulder, elbow, wrist, raise }) {
  const look = costumes[name];
  const path = [];
  const long1 = Math.hypot(elbow[0]-shoulder[0], elbow[1]-shoulder[1]);
  const long2 = Math.hypot(wrist[0]-elbow[0], wrist[1]-elbow[1]);
  const total = long1 + long2, joint = long1 / total;
  const round = .2;
  const straight = u => u < joint
    ? [0,1].map(i => lerp(shoulder[i], elbow[i], u / joint))
    : [0,1].map(i => lerp(elbow[i], wrist[i], (u - joint) / (1 - joint)));
  const open = lerp(...look.open, raise);
  for (let n = 0; n <= 60; n++) {
    const u = open * n / 60;
    let [x, y] = straight(u);
    const [a, b] = [Math.max(0, joint - round), Math.min(1, joint + round)];
    if (u > a && u < b) { // quadratic bend instead of a hinge
      const k = (u - a) / (b - a), p = straight(a), q = straight(b);
      [x, y] = [0,1].map(i => (1-k)**2 * p[i] + 2*k*(1-k) * elbow[i] + k*k * q[i]);
    }
    path.push({ u, x, y });
  }
  path.forEach((p, n) => {
    const a = path[Math.max(0, n-1)], b = path[Math.min(60, n+1)];
    const d = Math.hypot(b.x-a.x, b.y-a.y) || 1;
    p.dx = (b.x-a.x)/d; p.dy = (b.y-a.y)/d;
    const [r0, r1, r2] = look.wide;
    p.r = p.u < joint ? lerp(r0, r1, p.u/joint) : lerp(r1, r2, (p.u-joint)/(open-joint || 1));
    const sag = look.hang * Math.abs(p.dx) * Math.sin(Math.PI * clamp(p.u / open * .85 + .08));
    p.r += sag * .4;
    p.cx = p.x; p.cy = p.y + sag * .6;
  });
  const bend = path[8], late = path[52];
  const cross = bend.dx*late.dy - bend.dy*late.dx;
  const inner = Math.sign(cross) || 1, fold = clamp(Math.abs(cross) + (bend.dx*late.dx + bend.dy*late.dy < 0 ? .6 : 0));
  const colors = blank(), along = new Float32Array(W * H).fill(-1);
  const end = path[60];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let best = 1e9, at;
    for (const p of path) {
      const v = (x-p.cx)**2 + (y-p.cy)**2 - p.r*p.r;
      if (v < best) { best = v; at = p; }
    }
    if (best > 0) continue;
    // Cut the round tip off so the sleeve has a real opening.
    if (at.u > open * .86 && (x-end.cx)*end.dx + (y-end.cy)*end.dy > 0) continue;
    const [px, py] = [x-at.cx, y-at.cy];
    const s = clamp((at.dx*py - at.dy*px) / at.r, -1, 1); // -1 … 1 across the arm
    const facing = (-.45*px - .9*py) / at.r;             // light from the upper left
    let tone = facing < -.84 ? 0 : facing < -.5 ? 1 : facing > .7 ? 3 : 2;
    const l = (at.u - joint) * total, q = inner * s;
    // Creases fan out from the inside of the elbow.
    if (fold > .25) for (const [k, reach] of [[-1.6,.2],[-.5,-.35],[.6,-.15],[1.7,.3]])
      if (q > reach && Math.abs(l - k*(1.4 + 3.1*(1-q))) < (q > .55 ? .85 : .55)) tone = Math.min(tone, q > .8 ? 0 : 1);
    // One long soft fold runs from the elbow towards the opening.
    if (l > 5 && at.u < open - .05 && Math.abs(q + .18 + .012*l) < .07) tone = Math.min(tone, 1);
    let tones = look.cloth;
    if (look.cuff && at.u > open - 9.5/total) tones = look.cuff;
    if (tone === 3 && (x*5 + y*3) % 7 > 1) tone = 2; // a few woven glints, not a stripe
    colors[y*W+x] = tones[tone];
    along[y*W+x] = at.u / joint; // 1 at the elbow
  }
  return { colors, along, end, open, joint };
}

function outlined(layer, under, needed = () => true) {
  const out = layer.slice();
  for (let y = 1; y < H-1; y++) for (let x = 1; x < W-1; x++) {
    const i = y*W+x;
    if (layer[i] !== '.') continue;
    for (const j of [i-1, i+1, i-W, i+W])
      if (layer[j] !== '.' && layer[j] !== 'h' && (under[i] === '.' || needed(j))) { out[i] = 'h'; break; }
  }
  return out;
}

function placeHand(layer, sprite, [cx, cy], side, turn, skin) {
  const rows = hands[sprite], h = rows.length, w = rows[0].length;
  const mirrored = sprite === 'palm' ? side > 0 : side < 0;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
    let u = Math.round(c*x + s*y + (mirrored ? -.01 : .01)), v = Math.round(-s*x + c*y);
    if (mirrored) u = -u;
    const mark = rows[v + (h >> 1)]?.[u + (w >> 1)];
    if (!mark || mark === '.') continue;
    const [X, Y] = [Math.round(cx)+x, Math.round(cy)+y];
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    layer[Y*W+X] = mark === '#' ? 'h' : skin['dsbl'.indexOf(mark)];
  }
}

// The dark mouth of the sleeve and the bare wrist that leaves it.
function opening(name, layer, { end }, hand) {
  const look = costumes[name], r = end.r - .6;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = (x-end.cx)*end.dx + (y-end.cy)*end.dy, b = (x-end.cx)*end.dy - (y-end.cy)*end.dx;
    const inside = (a/look.mouth)**2 + (b/r)**2;
    if (inside <= 1) layer[y*W+x] = inside > .62 && a < 0 ? (look.cuff || look.cloth)[1] : look.lining;
  }
  const [dx, dy] = [hand[0]-end.cx, hand[1]-end.cy], long = Math.hypot(dx, dy) || 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = clamp(((x-end.cx)*dx + (y-end.cy)*dy) / (long*long));
    const px = x-end.cx-t*dx, py = y-end.cy-t*dy, d = Math.hypot(px, py);
    if (d < 4) layer[y*W+x] = look.skin[px*.5+py > 1.4 || px > 2 ? 1 : 2];
    else if (d < 5 && t > 0) layer[y*W+x] = 'h';
  }
}

// ---- Body -----------------------------------------------------------------
const reds = new Set('4SgeRTU');
function robe(name, src) {
  const out = blank();
  const get = (x, y) => src[y*W+x];
  for (let y = 78; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.abs(x - mid);
    let c = '.';
    if (name === 'sejong') {
      const limit = y < 97 ? Math.min(17, 11 + (y-82)*1.1) : y < 118 ? lerp(17, 16.5, (y-97)/21) : lerp(16.5, 23, ramp(y, 118, 157));
      if (y > 163) c = get(x, y);
      else if (y >= 82 && d <= limit) {
        c = get(x, y);
        const hidden = y >= 97 && y < 158 && d > 14.6;
        if (hidden) c = d > limit - 1.2 ? 'R' : d > limit - 3 ? 'e' : 'T';
        if (hidden && y >= 111 && y <= 117) c = y === 111 || y === 117 ? '0' : d > 15.6 ? 'i' : 'e';
        if (y < 97 && d > 12 && !'Te'.includes(c)) c = 'T'; // the dragons live on the sleeve
        } else if (y >= 158 && d < 24.6) c = get(x, y);
    } else if (name === 'leesunsin') {
      const limit = lerp(16.8, 26, ramp(y, 117, 158));
      if (y > 156) { if (d < 28) c = get(x, y); }
      else if (y < 117) {
        c = get(x, y);
        // The sleeves come out from under the vest, so its armhole stays.
        const edge = y < 90 ? 23 : lerp(20, 16.6, ramp(y, 90, 104));
        if (d > edge || (d > 14 && reds.has(c))) c = '.';
      } else if (d <= limit) {
        c = get(x, y);
        if (d > 14.6 && y < 153) c = get(Math.round(mid + d/limit*lerp(16.8, 26, ramp(153, 117, 158))), 153);
      }
    } else {
      const jacket = y < 100 ? Math.min(17.5, 11 + (y-82)*1.1) : lerp(17.5, 21, ramp(y, 100, 130));
      const drop = 137 - .012*d*d - Math.max(0, d-14)*.55; // curved hem of the jeogori
      if (y >= 82 && d <= jacket && y <= drop) {
        c = get(x, y);
        const hidden = y >= 97 && (d > 14 || (y >= 110 && y < 134));
        if (hidden || c === '.') {
          c = d > jacket-1.2 ? '8' : d > jacket-3.4 ? '9' : 'a';
          // Soft pulls towards the armpits.
          if (y < 128 && Math.abs(d - 8 - (126-y)*.3) < .55 && y > 106) c = '9';
          if (y > drop-1.6) c = '9';
        }
        if (y >= 110 && (x === 56 || x === 57)) c = x === 56 ? 'O' : '9';
      } else if (y >= 124) {
        const side = 20 + 9.5*Math.sqrt(ramp(y, 123, 140));
        const from = Math.max(y, 140);
        const wide = lerp(26.5, 34, ramp(y, 138, 176));
        if (d <= (y >= 140 ? wide+3 : side))
          c = y >= 140 ? get(x, y) : get(Math.round(mid + (x-mid)/side*29), from);
        if (y < 140 && y <= drop + 2.2 && c !== '.') c = 'w'; // shade below the jacket
      }
    }
    out[y*W+x] = c;
  }
  return out;
}

function head(name, src) {
  const out = blank(), { chin } = costumes[name];
  for (let y = 0; y < 96; y++) for (let x = 0; x < W; x++) {
    const d = Math.abs(x - mid);
    if (y < 80 || (y < chin && d < 13 - (y-80)*.9)) out[y*W+x] = src[y*W+x];
  }
  return out;
}

function smile(name, layer) {
  const top = name === 'heonanseolheon' ? 71 : 73;
  ['h111111h', '.hRRRRh.', '..hffh..', '...hh...'].forEach((line, i) =>
    [...line].forEach((c, x) => { if (c !== '.') layer[(top+i)*W + 60+x] = c; }));
}

// The shoulder dragons turn with the upper arm instead of staying behind.
function epaulette(layer, src, side, shoulder, elbow) {
  const from = Math.atan2(24, 7*side), to = Math.atan2(elbow[1]-shoulder[1], elbow[0]-shoulder[0]);
  let turn = to - from;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const ride = 12 * clamp(Math.abs(turn) / 2); // and ride up it, off the chest
  const [c, s] = [Math.cos(turn), Math.sin(turn)], base = [mid + side*19.5, 94];
  for (let y = 50; y < 112; y++) for (let x = 0; x < W; x++) {
    const i = y*W+x;
    if (layer.colors[i] === '.' || layer.along[i] > .85) continue;
    const dx = x - shoulder[0] - ride*Math.cos(to), dy = y - shoulder[1] - ride*Math.sin(to);
    const u = Math.round(base[0] + c*dx + s*dy), v = Math.round(base[1] - s*dx + c*dy);
    const d = Math.abs(u - mid);
    if (d < 13.5 || v < 82 || v > 97) continue;
    const seen = src[v*W+u];
    if ('56nIofDE'.includes(seen)) layer.colors[i] = seen;
  }
}

// Ribbon ends of the jeogori hang free and trail the body.
function ribbon(layer, swing) {
  for (const [x0, y0, y1, lag] of [[53, 108, 129, 1], [59, 100, 122, .7]])
    for (let y = y0; y <= y1; y++) {
      const k = (y-y0)/(y1-y0), x = Math.round(x0 + swing*lag*k*k - k);
      ['h', 'S', '4', 'h'].forEach((c, i) => {
        if (y === y1 && (i === 0 || i === 3)) return;
        layer[y*W + x+i] = y === y1 ? 'h' : y > y1-3 && i === 2 ? 'S' : c;
      });
    }
}

// Cloth below the hip arrives late: it flares and swings, the feet do not.
function drape(layer, name, { flare = 0, swing = 0, dip = 0 }) {
  const { hip, hem } = costumes[name], out = blank();
  const planted = name === 'heonanseolheon' ? 170 : 150;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sx = x, sy = y;
    if (y > hip && y <= hem) {
      const k = ((y-hip)/(hem-hip)) ** 1.6;
      sx = Math.round(mid + (x - mid - swing*k) / (1 + flare*k));
    }
    if (dip) sy = y < hip ? y - dip : y < planted ? Math.round(y - dip*(planted-y)/(planted-hip)) : y;
    if (sx >= 0 && sx < W && sy >= 0) out[y*W+x] = layer[sy*W+sx] ?? '.';
  }
  return out;
}

export function drawFigure(name, src, frame) {
  const look = costumes[name];
  const { raise, freeRaise, fist, elbow, freeFist, freeElbow, hand, freeHand, turn = 0, freeTurn = 0, dip = 0 } = frame;
  const rise = t => Math.round(3*t) - dip;
  const arm = (side, raise, elbow, fist) => {
    const shoulder = [mid + side*lerp(18.5, 17.5, raise), 94 - rise(raise)];
    const [dx, dy] = [fist[0]-elbow[0], fist[1]-elbow[1]], long = Math.hypot(dx, dy) || 1;
    const gap = Math.min(long*.6, lerp(6, 8, raise));
    const cloth = sleeve(name, side, { shoulder, elbow, wrist: [fist[0]-dx/long*gap, fist[1]-dy/long*gap], raise });
    if (name === 'sejong') epaulette(cloth, src, side, shoulder, elbow);
    return cloth;
  };
  const right = arm(1, raise, elbow, fist), left = arm(-1, freeRaise, freeElbow, freeFist);
  const pick = (cloth, keep) => cloth.colors.map((c, i) => keep(cloth.along[i]) ? c : '.');

  let torso = robe(name, src);
  if (name === 'heonanseolheon') ribbon(torso, frame.swing || 0);
  torso = drape(torso, name, frame);
  torso = outlined(torso, torso);
  const canvas = blank();
  const upper = [right, left].map(cloth => pick(cloth, u => u >= 0 && u < 1.02));
  if (look.underVest) for (const layer of upper) over(canvas, outlined(layer, canvas));
  over(canvas, torso);
  if (!look.underVest) for (const [n, layer] of upper.entries()) {
    const cloth = [right, left][n];
    over(canvas, outlined(layer, canvas, i => cloth.along[i] > .62));
  }
  // Tension in the cloth under a lifted arm.
  const pull = Math.min(raise, freeRaise);
  if (!look.underVest) for (const side of [-1, 1]) {
    const pit = [mid + side*17, 103 - rise(side > 0 ? raise : freeRaise)];
    for (const [angle, reach] of [[1.95, 9], [2.5, 7], [-2.2, 8]]) for (let r = 0; r < reach*(.45+.55*pull); r += .5) {
      const x = Math.round(pit[0] + side*Math.cos(angle)*r), y = Math.round(pit[1] - Math.sin(angle)*r*-1);
      const i = y*W+x;
      if (look.cloth.slice(1).includes(canvas[i])) canvas[i] = look.cloth[r < 3 ? 0 : 1];
    }
  }
  const face = head(name, src);
  if (raise > .4) smile(name, face);
  over(canvas, drape(face, name, { dip }));

  for (const [cloth, side, at, pose, angle] of [[left, -1, freeFist, freeHand, freeTurn], [right, 1, fist, hand, turn]]) {
    const layer = pick(cloth, u => u >= .98);
    opening(name, layer, cloth, at);
    // Only the outer edge of the forearm needs a line; the elbow is one cloth.
    over(canvas, outlined(layer, canvas, i => cloth.along[i] < 0 || cloth.along[i] > 1.12));
    placeHand(canvas, pose, at, side, angle, look.skin);
  }
  return canvas;
}

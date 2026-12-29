// This game has no timers, storage, network calls, or access to the classroom score.
const names = ['원', '정삼각형', '정사각형'];
const corners = [96, 3, 4];
const count = 96;
const distance = ([x, y], [a, b]) => Math.hypot(x - a, y - b);
const points = path => path.map(p => p.join(',')).join(' ');

function regular(sides) {
  return Array.from({ length: sides }, (_, i) => {
    const angle = i * Math.PI * 2 / sides - Math.PI / 2;
    return [Math.cos(angle), Math.sin(angle)];
  });
}

// Sample uniformly by distance, so slowing down at a corner doesn't cost points.
function sample(path) {
  const closed = [...path, path[0]];
  const lengths = [0];
  for (let i = 1; i < closed.length; i++)
    lengths.push(lengths[i - 1] + distance(closed[i], closed[i - 1]));
  const length = lengths.at(-1);
  let segment = 1;
  const samples = Array.from({ length: count }, (_, i) => {
    const target = length * i / count;
    while (lengths[segment] < target) segment++;
    const t = (target - lengths[segment - 1]) / (lengths[segment] - lengths[segment - 1] || 1);
    return closed[segment - 1].map((v, j) => v + t * (closed[segment][j] - v));
  });
  return { samples, length };
}
const shapes = corners.map(n => sample(regular(n)).samples);

export function evaluateDrawing(path, index) {
  if (path.length < 3) return null;
  const { samples, length } = sample(path);
  const cx = samples.reduce((s, p) => s + p[0], 0) / count;
  const cy = samples.reduce((s, p) => s + p[1], 0) / count;
  const trace = samples.map(([x, y]) => [x - cx, y - cy]);
  const energy = trace.reduce((s, [x, y]) => s + x*x + y*y, 0);
  if (Math.sqrt(energy / count) < 24) return null;
  const ideal = shapes[index];
  const norm = ideal.reduce((s, [x, y]) => s + x*x + y*y, 0);
  // Fit rotation, scale, drawing direction and starting point. A single side
  // covers every distinct phase of a regular polygon.
  let best = -1, a = 0, b = 0;
  for (const direction of [1, -1]) {
    for (let shift = 0; shift < count / corners[index]; shift++) {
      let dot = 0, cross = 0;
      for (let i = 0; i < count; i++) {
        const [x, y] = trace[i];
        const [u, v] = ideal[(count + shift + direction * i) % count];
        dot += x*u + y*v;
        cross += y*u - x*v;
      }
      const fit = dot*dot + cross*cross;
      if (fit > best) {
        best = fit;
        a = dot / norm;
        b = cross / norm;
      }
    }
  }
  const gap = distance(path[0], path.at(-1)) / length;
  const error = Math.sqrt(Math.max(0, 1 - best / (energy * norm)));
  const score = Math.round(1000 * Math.max(0, 1 - 1.35 * error - 1.6 * gap)) / 10;
  const guide = regular(corners[index]).map(([x, y]) => [cx + a*x - b*y, cy + b*x + a*y]);
  return { score, guide, gap };
}

export function mountDrawing(stage) {
  const root = document.createElement('div');
  root.className = 'drawing';
  root.innerHTML = `
    <div class="draw-controls">
      <h2></h2>
      <div class="draw-shapes" role="group" aria-label="도형 고르기">
        ${names.map((name, i) => `<button type="button"><svg viewBox="-1.4 -1.4 2.8 2.8" aria-hidden="true">
          <polygon points="${points(i === 2 ? [[-1,-1],[1,-1],[1,1],[-1,1]] : regular(corners[i]))}"/></svg>${name}</button>`).join('')}
      </div>
      <div class="draw-result" role="status"></div>
      <p class="draw-hint"></p>
      <button type="button" class="draw-again">다시 그리기</button>
    </div>
    <svg class="draw-pad" viewBox="0 0 400 400" aria-label="한 획으로 그리는 연습장">
      <polygon class="draw-guide"/><polyline class="draw-ink"/><circle r="5" visibility="hidden"/>
    </svg>`;
  stage.append(root);
  const find = selector => root.querySelector(selector);
  const pad = find('.draw-pad'), ink = find('.draw-ink'), guide = find('.draw-guide');
  const dot = find('circle'), result = find('.draw-result'), hint = find('.draw-hint');
  const buttons = [...root.querySelectorAll('.draw-shapes button')];
  const best = [null, null, null];
  let shape = 0, stroke = [], pointer = null;

  function clear() {
    pointer = null;
    stroke = [];
    ink.removeAttribute('points');
    guide.removeAttribute('points');
    dot.setAttribute('visibility', 'hidden');
    result.textContent = best[shape] == null ? '한 획으로 도전!' : '내 최고 ' + best[shape].toFixed(1) + '%';
    hint.textContent = '시작한 점까지 한 번에 이어 그려 보세요.';
  }
  function select(index) {
    shape = index;
    find('h2').textContent = '완벽한 ' + names[index] + ' 그리기';
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
    clear();
  }
  buttons.forEach((b, i) => b.onclick = () => select(i));
  find('.draw-again').onclick = clear;
  function append(event) {
    const matrix = pad.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const pair = [p.x, p.y].map(n => Math.max(0, Math.min(400, n)));
    if (stroke.length && distance(pair, stroke.at(-1)) < 1) return;
    if (stroke.length >= 2000) return;
    stroke.push(pair);
    const point = pad.createSVGPoint();
    [point.x, point.y] = pair;
    ink.points.appendItem(point);
  }
  pad.onpointerdown = event => {
    if (pointer !== null || event.button !== 0 || !event.isPrimary) return;
    clear();
    pointer = event.pointerId;
    pad.setPointerCapture(pointer);
    append(event);
    dot.setAttribute('cx', stroke[0][0]);
    dot.setAttribute('cy', stroke[0][1]);
    dot.setAttribute('visibility', 'visible');
  };
  pad.onpointermove = event => {
    if (event.pointerId === pointer) append(event);
  };
  pad.onpointercancel = pad.onlostpointercapture = event => {
    if (event.pointerId === pointer) clear();
  };
  pad.onpointerup = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    append(event);
    const fit = evaluateDrawing(stroke, shape);
    if (!fit) {
      result.textContent = '더 크게 그려 보세요';
      return;
    }
    guide.setAttribute('points', points(fit.guide));
    best[shape] = Math.max(best[shape] ?? 0, fit.score);
    result.textContent = '닮은 정도 ' + fit.score.toFixed(1) + '%';
    hint.textContent = '내 최고 ' + best[shape].toFixed(1) + '% · ' +
      (fit.gap > 0.08 ? '끝을 이어 보세요.' : '주황 점선이 모범 도형이에요.');
  };
  select(0);
}

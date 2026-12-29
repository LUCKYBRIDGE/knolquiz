// A same-origin frame runs the original map and physics. It only receives quiz and game callbacks.
export function startClimb(stage, room, engine, record, persist) {
  let current;
  const climb = (room.climb ??= { height: 0, peak: 0 });
  const native = room.course === 'hansan-v2';
  const bridge = {
    course: room.course,
    seat: room.num,
    correct: room.correct,
    answered: room.answered,
    setup: { players: 1, gameMode: 'jumpmap', playerNames: [room.num + '번'], characterId: 'sejong' },
    engine: {
      nextQuestion() {
        return (current ??= engine.nextQuestion());
      },
      submitAnswer(answer) {
        if (!current) return null;
        const result = engine.submitAnswer(answer);
        if (result) {
          current = null;
          record(result);
        }
        return result;
      },
    },
    restored: climb.position,
    exhausted: () => room.answered >= room.size,
    image: (path) => new URL('../quiz/nets/' + path, location.href).href,
  };
  window.knolQuizClimb = bridge;
  stage.innerHTML =
    '<div class="row"><b id="climbScore"></b><strong id="time"></strong><b id="peak"></b></div><iframe id="climb" title="함께 플레이 점프맵" src="' +
    (native ? '/knol-jump/#live-hansan' : '../jumpmap-runtime/legacy/compat/runtime-owned/index.html?launchMode=play&autoStartTest=1&fromLauncher=1&together=1') + '"></iframe>';
  const frame = stage.querySelector('iframe');
  let expiry;
  bridge.showPeers = (encoded) => {
    clearTimeout(expiry);
    if (native) {
      bridge.points = [];
      if (typeof encoded !== 'string' || encoded.length > 396) return;
      const bytes = atob(encoded);
      for (let i = 0; i + 4 < bytes.length; i += 5) {
        bridge.points.push([bytes.charCodeAt(i+1)*256 + bytes.charCodeAt(i+2),
          bytes.charCodeAt(i+3)*256 + bytes.charCodeAt(i+4)]);
      }
      expiry = setTimeout(() => { bridge.points = []; }, 15000);
      return;
    }
    drawPeers(frame, bridge.sample?.(), encoded);
    if (encoded) expiry = setTimeout(() => frame.contentDocument?.getElementById('climbers')?.remove(), 15000);
  };
  frame.onload = () => {
    frame.contentDocument.body.classList.add('live-climb');
    frame.focus();
  };
  let last = '';
  function sample() {
    const position = bridge.sample?.();
    if (position) {
      climb.position = position;
      climb.height = position.height;
      climb.peak = Math.max(position.peak, climb.peak);
      const key = JSON.stringify(position);
      if (key !== last) {
        last = key;
        persist();
      }
    }
    document.getElementById('climbScore').textContent =
      room.correct * 10 + '점 · ' + room.answered + '/' + room.size;
    document.getElementById('peak').textContent = '최고 ' + (climb.peak / 100).toFixed(2) + ' m';
  }
  sample();
  const timer = setInterval(sample, 1500);
  return () => {
    clearInterval(timer);
    clearTimeout(expiry);
    sample();
    delete window.knolQuizClimb;
  };
}

// Only decorate the map. No remote player enters the engine or the saved checkpoint.
function drawPeers(frame, self, encoded) {
  const doc = frame.contentDocument;
  const player = doc?.querySelector('.player-self');
  if (!player || !self) return;
  let layer = doc.getElementById('climbers');
  if (!encoded) {
    layer?.replaceChildren();
    return;
  }
  if (typeof encoded !== 'string' || encoded.length > 396) return;
  let bytes;
  try {
    bytes = atob(encoded);
  } catch {
    return;
  }
  if (bytes.length % 5) return;
  if (!layer) {
    layer = doc.createElement('div');
    layer.id = 'climbers';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;opacity:.28;z-index:9';
    player.before(layer);
  }
  const dx = parseFloat(player.style.left) - self.x;
  const dy = parseFloat(player.style.top) - self.y;
  const seen = new Set();
  const axis = (i) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1);
  const width = player.offsetWidth, height = player.offsetHeight;
  for (let i = 0; i < bytes.length; i += 5) {
    const slot = String(bytes.charCodeAt(i));
    const x = axis(i + 1), y = axis(i + 3);
    if (Math.abs(x - self.x) > 850 || Math.abs(y - self.y) > 600) continue;
    seen.add(slot);
    let img = layer.querySelector('[data-slot="' + slot + '"]');
    if (!img) {
      img = doc.createElement('img');
      img.alt = '';
      img.src = new URL('../quiz_sejong/sejong_jump.png', doc.location.href).href;
      img.dataset.slot = slot;
      img.style.cssText = 'position:absolute;object-fit:contain;pointer-events:none';
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        img.style.transition = 'transform 1.1s ease-out';
      layer.appendChild(img);
    }
    img.style.width = width + 'px';
    img.style.height = height + 'px';
    img.style.transform = 'translate(' + Math.round(x + dx) + 'px,' + Math.round(y + dy) + 'px)';
  }
  for (const img of [...layer.children]) if (!seen.has(img.dataset.slot)) img.remove();
}

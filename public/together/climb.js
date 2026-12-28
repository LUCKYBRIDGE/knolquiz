// A same-origin frame runs the original map and physics. It only receives quiz and game callbacks.
export function startClimb(stage, room, engine, record, persist) {
  let current;
  const climb = (room.climb ??= { height: 0, peak: 0 });
  const bridge = {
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
    '<div class="row"><b id="climbScore"></b><strong id="time"></strong><b id="peak"></b></div><iframe id="climb" title="함께 플레이 점프맵" src="../jumpmap-runtime/legacy/compat/runtime-owned/index.html?launchMode=play&autoStartTest=1&fromLauncher=1&together=1"></iframe>';
  const frame = stage.querySelector('iframe');
  frame.onload = () => frame.focus();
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
    sample();
    delete window.knolQuizClimb;
  };
}

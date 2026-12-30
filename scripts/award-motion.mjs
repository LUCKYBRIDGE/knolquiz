// Choreography of the medal hand-off, used only while building the artwork.
// Four drawings carry the whole show: receive, lift, cheer and wave. Between
// them only the medal glides, so each pose has to read at a glance.
import { medalSlots } from '../public/together/award-art.js';

export const contactMs = 900;  // the medal lands in both hands
export const liftMs = 1360;    // hands start up with it
export const raisedAt = 1620;  // both arms are up
export const glideMs = 130;    // the medal crosses each change of drawing
export const waveMs = 900, waves = 3;

const spin = ([x, y], [cx, cy], degrees) => {
  const a = degrees * Math.PI / 180, [dx, dy] = [x-cx, y-cy];
  return [cx + dx*Math.cos(a) - dy*Math.sin(a), cy + dx*Math.sin(a) + dy*Math.cos(a)];
};
const dots = p => p.map(Math.round);
const lean = ([ax, ay], [bx, by]) => Math.atan2(bx - ax, ay - by); // 0 when the forearm points up

const receive = {
  id: 'receive', raise: 0, freeRaise: 0, tilt: 0, medal: medalSlots[0].medal,
  fist: [83,121], elbow: [91,116], freeFist: [44,121], freeElbow: [36,116],
  hand: 'cup', freeHand: 'cup',
};
// The medal hand leads and the empty hand follows; the cloth trails both.
const lift = {
  id: 'lift', raise: .6, freeRaise: .45, tilt: -9, medal: medalSlots[1].medal,
  fist: [99,69], elbow: [105,92], freeFist: [27,91], freeElbow: [22,101],
  hand: 'grip', freeHand: 'palm', flare: .05, swing: -2.4,
};
lift.turn = lean(lift.elbow, lift.fist) * .7;
lift.freeTurn = lean(lift.freeElbow, lift.freeFist) * .8;
const cheer = {
  id: 'cheer', raise: 1, freeRaise: 1, tilt: 0, medal: medalSlots[2].medal,
  fist: [103,38], elbow: [101,73], freeFist: [14,39], freeElbow: [26,73],
  hand: 'grip', freeHand: 'palm', turn: 0, freeTurn: lean([26,73], [14,39]) * .8,
};
// Forearm and wrist lean out; body, elbow and empty hand are the same drawing.
const arm = 9, wrist = 8;
const swung = dots(spin(cheer.fist, cheer.elbow, arm));
const wave = {
  ...cheer, id: 'wave', fist: swung, turn: (arm + wrist) * Math.PI / 180, tilt: arm + wrist, swing: 1.3,
  medal: spin([swung[0], swung[1] + cheer.medal[1] - cheer.fist[1]], swung, arm + wrist),
};
export const poses = [receive, lift, cheer, wave];

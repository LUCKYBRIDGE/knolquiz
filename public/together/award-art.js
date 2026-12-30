// Coordinate space shared with the 128 × 192 character editor.
// The medal is always a separate, locked foreground layer.
export const medalSize = 34;
// The only places a character has to meet the medal. The built-in heroes use the
// same three (and lean the last one to wave), so a drawing made against these
// slots fits the same show.
export const medalSlots = [
  { id: 'awardReceive', name: '메달 받기', medal: [64, 114] },
  { id: 'awardLift', name: '들어 올리기', medal: [99, 52] },
  { id: 'awardCheer', name: '메달 만세', medal: [103, 21] },
];
export const raisedMedal = medalSlots[2].medal;
export const heroes = ['sejong', 'leesunsin', 'heonanseolheon'];
// Fractions of podium.webp, printed by scripts/render-podium.py: where the feet
// go, and the free part of each front panel (left, top, right, bottom).
export const podium = {
  1: { stand: [.5, .1853], plate: [.4508, .3218, .6152, .7168] },
  2: { stand: [.2363, .3062], plate: [.1754, .4465, .341, .7054] },
  3: { stand: [.7627, .3937], plate: [.7267, .5376, .8874, .7054] },
};
export function medalStyle([x, y]) {
  return 'left:'+100*(x-medalSize/2)/128+'%;top:'+100*(y-medalSize/2)/192+'%;width:'+100*medalSize/128+'%';
}

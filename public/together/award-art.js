// Coordinate space shared with the 128 × 192 character editor.
// The medal is always a separate, locked foreground layer.
export const medalSize = 34;
export const medalCenters = [[64, 114], [93, 18], [110, 25]];
export function medalStyle(frame) {
  const [x,y] = medalCenters[frame];
  return 'left:'+100*(x-medalSize/2)/128+'%;top:'+100*(y-medalSize/2)/192+'%;width:'+100*medalSize/128+'%';
}

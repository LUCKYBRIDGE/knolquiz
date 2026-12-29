import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateDrawing} from '../public/together/drawing.js';

function shape(n, angle = 0, radius = 100) {
  return Array.from({length:n+1}, (_, i) => {
    const a = angle + 2*Math.PI*i/n;
    return [155 + radius*Math.cos(a), 173 + radius*Math.sin(a)];
  });
}
test('closed shapes score 100 regardless of angle, direction and size', () => {
  [96,3,4].forEach((n, i) => {
    for (const path of [shape(n), shape(n, 0.8, 75).reverse()]) {
      assert.equal(evaluateDrawing(path,i).score,100);
      assert.equal(evaluateDrawing(path,i).guide.length,n);
    }
  });
});
test('dots, incomplete paths, retracing and other shapes cannot get a perfect score', () => {
  assert.equal(evaluateDrawing([[20,20],[22,21]],0),null);
  assert.equal(evaluateDrawing(shape(4,0,5),2),null);
  const circle=shape(96);
  assert.ok(evaluateDrawing(circle.slice(0,60),0).score<65);
  assert.ok(evaluateDrawing([...circle,...circle],0).score<50);
  assert.ok(evaluateDrawing(shape(3),2).score<90);
  assert.ok(evaluateDrawing(shape(4),0).score<90);
});

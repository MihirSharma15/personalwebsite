import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLeaves } from '../src/app/_not-found/leaves.js';

test('leaves drift back and forth while descending gently from the crown', () => {
  const pile = makeLeaves(120);
  pile.release('x', 0, 80);
  const [leaf] = pile.leaves;
  let left = false, right = false;
  for (let i = 0; i < 240; i++) {
    const { x, y } = leaf;
    pile.advance(1 / 60);
    assert.ok(leaf.y < y && y - leaf.y < .4);
    assert.ok(Math.abs(leaf.x) < 20);
    if (leaf.x < x) left = true;
    if (leaf.x > x) right = true;
  }
  assert.ok(left && right);
  assert.ok(!leaf.resting && leaf.y > 0 && leaf.y < 40);
  pile.advance(5);
  assert.ok(leaf.resting && !pile.moving);
});

test('fallen leaves stay in place, including after resizing the scene', () => {
  const pile = makeLeaves(140);
  for (let i = 0; i < 1200; i++) {
    pile.release('*', i % 71 - 35, 18 + i % 64);
  }
  pile.advance(2);
  assert.ok(pile.moving);
  pile.resize(29);
  pile.advance(8);
  assert.equal(pile.leaves.length, 1200);
  assert.ok(pile.leaves.every(l => l.resting && Math.abs(l.x) < 29 && l.y > 0 && l.y < 18));
  assert.ok(pile.leaves.some(l => l.y > 3));
  const settled = structuredClone(pile.leaves);
  pile.advance(30);
  assert.deepEqual(pile.leaves, settled);
});

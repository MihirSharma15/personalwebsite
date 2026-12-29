import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLeaves } from '../src/app/_not-found/leaves.js';

function dropLeaves() {
  const pile = makeLeaves(140);
  for (let i = 0; i < 1200; i++) {
    pile.release('*', i % 35 - 17, 18 + i % 64, 0);
  }
  pile.advance(1.5);
  return pile;
}

test('leaves accelerate down, bounce and come to rest in a pile', () => {
  const pile = makeLeaves(120);
  pile.release('x', 0, 80, 0);
  const leaf = pile.leaves[0];
  pile.advance(.25);
  assert.ok(leaf.y < 80 && leaf.y > 40 && leaf.vy < 0);
  let bounced = false;
  for (let i = 0; i < 120; i++) {
    pile.advance(1 / 90);
    if (leaf.vy > 0) bounced = true;
  }
  assert.ok(bounced);
  assert.ok(!pile.moving && leaf.resting);

  const full = dropLeaves();
  assert.equal(full.leaves.length, 1200);
  assert.ok(full.leaves.every(l => l.resting && l.y > 0));
  assert.ok(full.leaves.some(l => l.y > 3));
});

test('both entering the pile and sweeping through it displace settled leaves', () => {
  const pile = dropLeaves();
  const target = pile.leaves[0];
  const point = { x: target.x, y: target.y };
  pile.scatter(point, point, 8);
  pile.advance(.1);
  assert.ok(target.y > point.y && pile.moving);
  pile.advance(2);
  assert.ok(!pile.moving);

  pile.scatter({ x: -130, y: 1 }, { x: 130, y: 1 }, 8);
  assert.ok(pile.leaves.some(l => !l.resting && Math.abs(l.x) < 100));
  pile.resize(29);
  pile.advance(2);
  assert.ok(!pile.moving);
  assert.ok(pile.leaves.every(l => l.resting && Math.abs(l.x) < 29 && l.y > 0));
  assert.equal(pile.leaves.length, 1200);
});

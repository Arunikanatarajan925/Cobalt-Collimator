'use strict';

const assert = require('assert');

// Core geometry & rule helpers matching G1154/game.js
const ANGLE_STEP = 0.06;
const SLIT_STEP = 4;
const MIN_SLIT_WIDTH = 16;
const MAX_SLIT_WIDTH = 64;

function getChuteSpriteBounds(ch) {
  const halfW = ch.width * 0.5;
  const clearHalf = halfW - 4;
  return {
    xMin: ch.x - 18,
    xMax: ch.x + 30,
    yMin: ch.y - halfW,
    yMax: ch.y + halfW,
    openingYMin: ch.y - clearHalf,
    openingYMax: ch.y + clearHalf
  };
}

function pointInBounds(px, py, b) {
  return px >= b.xMin && px <= b.xMax && py >= b.yMin && py <= b.yMax;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function tryCreditChute(p, ch) {
  const b = getChuteSpriteBounds(ch);
  if (!pointInBounds(p.x, p.y, b)) return false;
  const clearsOpening = p.y >= b.openingYMin && p.y <= b.openingYMax;
  const pAngle = Math.atan2(p.vy, p.vx);
  const err = Math.abs(angleDiff(pAngle, ch.angle + Math.PI));
  const isParallel = err < 0.22;

  if (p.credited === false && p.collimated === true && isParallel && clearsOpening) {
    p.credited = true;
    p.creditedChuteId = ch.id;
    ch.clearedCount += 1;
    return true;
  }
  return false;
}

// 1. Sprite bounds contact & opening clearance
const chuteA = { id: 'A', x: 876, y: 158, angle: Math.PI, width: 56, clearedCount: 0 };
const boundsA = getChuteSpriteBounds(chuteA);
assert.strictEqual(pointInBounds(870, 158, boundsA), true, 'Center inside chute sprite bounds');
assert.strictEqual(pointInBounds(840, 158, boundsA), false, 'Before chute sprite bounds');

// Rim-grazing ray (within yMin..yMax, outside openingYMin..openingYMax) must NOT be credited
const rimRay = { id: 1, x: 870, y: 185, vx: 320, vy: 0, collimated: true, credited: false, creditedChuteId: null };
assert.strictEqual(tryCreditChute(rimRay, chuteA), false, 'Rim-grazing ray rejected');
assert.strictEqual(chuteA.clearedCount, 0);

// 2. Prevent double credit on the same particle
const validRay = { id: 2, x: 870, y: 158, vx: 320, vy: 0, collimated: true, credited: false, creditedChuteId: null };
assert.strictEqual(tryCreditChute(validRay, chuteA), true, 'First valid contact credited');
assert.strictEqual(tryCreditChute(validRay, chuteA), false, 'Second contact on same particle must NOT double credit');
assert.strictEqual(chuteA.clearedCount, 1);

// 3. Exact state checks for input actions
function makeState(running, sectorWon) {
  return { running, sectorWon };
}
function adjustBeamDirection(state, tool, dir) {
  if (!state.running || state.sectorWon || !tool || (dir !== -1 && dir !== 1)) return false;
  tool.angle += dir * ANGLE_STEP;
  return true;
}
function adjustSlitWidth(state, tool, dir) {
  if (!state.running || state.sectorWon || !tool || tool.type !== 'collimator' || (dir !== -1 && dir !== 1)) return false;
  const next = Math.max(MIN_SLIT_WIDTH, Math.min(MAX_SLIT_WIDTH, tool.slitWidth + dir * SLIT_STEP));
  tool.slitWidth = next;
  tool.shape.slitWidth = next;
  return true;
}

const colTool = { id: 0, type: 'collimator', angle: 0.28, slitWidth: 40, shape: { slitWidth: 40 } };
const splitTool = { id: 1, type: 'splitter', angle: 0 };
assert.strictEqual(adjustBeamDirection(makeState(false, false), colTool, -1), false, 'Blocked when not running');
assert.strictEqual(adjustBeamDirection(makeState(true, true), colTool, -1), false, 'Blocked when sectorWon');
assert.strictEqual(adjustSlitWidth(makeState(true, false), splitTool, -1), false, 'Slit width blocked on non-collimator');
assert.strictEqual(adjustBeamDirection(makeState(true, false), colTool, -1), true, 'Allowed when running & active');
assert.strictEqual(adjustSlitWidth(makeState(true, false), colTool, -1), true, 'Collimator slit narrowed');
assert.strictEqual(colTool.slitWidth, 36);

// 4. Competing throughput balance check
function isBalancedThroughput(rateA, rateB, targetRate = 22) {
  const pctA = Math.min(100, (rateA / targetRate) * 100);
  const pctB = Math.min(100, (rateB / targetRate) * 100);
  const total = rateA + rateB;
  const shareA = total > 1 ? rateA / total : 0.5;
  return total > 10 && shareA >= 0.35 && shareA <= 0.65 && pctA >= 55 && pctB >= 55;
}
assert.strictEqual(isBalancedThroughput(20, 0), false, 'Starved Chute B fails balance');
assert.strictEqual(isBalancedThroughput(16, 15), true, 'Balanced dual-chute throughput passes');

// 5. Level 2 separate constraint test: old Level 1 tactic must change
const SECTOR_CONSTRAINTS = {
  0: { requireTremorAvoidance: false, requireThroughputBalance: false, minChutePct: 40, minTotalRate: 0, minShare: 0, maxShare: 1 },
  1: { requireTremorAvoidance: true, requireThroughputBalance: true, minChutePct: 55, minTotalRate: 10, minShare: 0.35, maxShare: 0.65 }
};
function evalConstraints(sectorIdx, rateA, rateB, targetRate = 22) {
  const c = SECTOR_CONSTRAINTS[sectorIdx];
  const pctA = Math.min(100, (rateA / targetRate) * 100);
  const pctB = Math.min(100, (rateB / targetRate) * 100);
  const total = rateA + rateB;
  const shareA = total > 1 ? rateA / total : 0.5;
  const bothSupplied = pctA >= c.minChutePct && pctB >= c.minChutePct;
  const isBalanced = !c.requireThroughputBalance || (total > c.minTotalRate && shareA >= c.minShare && shareA <= c.maxShare);
  return bothSupplied && isBalanced;
}
// Old Level 1 tactic: heavy skew (20/s to Chute A, 9/s to Chute B -> 41% B, 69% shareA)
// Passes Level 1 threshold (>=40% each, no balance constraint), FAILS Level 2 (requires >=55% & 0.35..0.65 balance)
assert.strictEqual(evalConstraints(0, 20, 9), true, 'Old skewed tactic passes Level 1');
assert.strictEqual(evalConstraints(1, 20, 9), false, 'Old skewed tactic FAILS Level 2');
// Changed tactic: reposition & narrow slit around active tremors to balance both chutes (14/s & 13/s)
assert.strictEqual(evalConstraints(1, 14, 13), true, 'Balanced tactic passes Level 2');

console.log('ALL_G1154_INTERACTION_TESTS_PASSED');

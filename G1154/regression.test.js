'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const els = {};
const drawnTexts = [];
let rafCalls = 0;
let rafCb = null;
let oscCount = 0;
let resultOpenCount = 0;

function mkEl(id) {
  return {
    id,
    textContent: '',
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    style: {},
    classList: {
      _s: new Set(id === 'win-overlay' ? ['hidden'] : []),
      add(c) { this._s.add(c); },
      remove(c) {
        if (id === 'win-overlay' && c === 'hidden') resultOpenCount++;
        this._s.delete(c);
      },
      contains(c) { return this._s.has(c); }
    },
    listeners: {},
    addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); },
    dispatch(t, e = {}) { (this.listeners[t] || []).forEach((fn) => fn({ preventDefault() {}, ...e })); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 960, height: 540, right: 960, bottom: 540 }; },
    getContext() {
      return new Proxy({}, {
        get(_, prop) {
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
            return () => ({ addColorStop() {} });
          }
          if (prop === 'fillText') {
            return (txt) => drawnTexts.push(String(txt));
          }
          return () => {};
        }
      });
    }
  };
}

for (const id of [
  'game-canvas', 'stage-wrap', 'start-overlay', 'win-overlay',
  'start-btn', 'mute-btn', 'reset-btn', 'prev-btn', 'next-btn',
  'replay-btn', 'next-sector-btn', 'level-label', 'chute-a-pct',
  'chute-b-pct', 'chute-a-bar', 'chute-b-bar', 'balance-needle',
  'balance-status', 'lock-pct', 'lock-bar', 'hud-stats', 'score-val',
  'elapsed-val', 'hint-text', 'particle-stats', 'win-eyebrow',
  'win-title', 'win-desc', 'win-reason'
]) {
  els[id] = mkEl(id);
}
els['stage-wrap'].clientWidth = 980;
els['stage-wrap'].clientHeight = 560;

const winListeners = {};
const docListeners = {};
function MockAudioContext() {
  this.state = 'running';
  this.currentTime = 0;
  this.destination = {};
  this.createOscillator = () => {
    oscCount++;
    return {
      type: 'sine',
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} },
      connect() {}, start() {}, stop() {}
    };
  };
  this.createGain = () => ({
    gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {}
  });
}

const sandbox = {
  document: {
    getElementById: (id) => els[id],
    hidden: false,
    addEventListener: (t, fn) => (docListeners[t] || (docListeners[t] = [])).push(fn)
  },
  window: {
    addEventListener: (t, fn) => (winListeners[t] || (winListeners[t] = [])).push(fn),
    AudioContext: MockAudioContext,
    matchMedia: () => ({ matches: false, addEventListener() {} })
  },
  requestAnimationFrame: (cb) => { rafCalls++; rafCb = cb; return rafCalls; },
  Math, Set, Array, Number, Boolean, String, console
};
sandbox.window.dispatch = (t, e = {}) => (winListeners[t] || []).forEach((fn) => fn({ preventDefault() {}, ...e }));

const gameSrc = fs.readFileSync(path.join(__dirname, 'game.js'), 'utf8');
vm.runInNewContext(gameSrc, sandbox);

let ts = 100;
let totalFrames = 0;
function stepFrames(n) {
  for (let i = 0; i < n; i++) {
    totalFrames++;
    rafCb(ts += 40);
  }
}
function keyPress(key) {
  sandbox.window.dispatch('keydown', { key });
  sandbox.window.dispatch('keyup', { key });
}
function drag(x1, y1, x2, y2) {
  els['game-canvas'].dispatch('mousedown', { clientX: x1, clientY: y1 });
  sandbox.window.dispatch('mousemove', { clientX: x2, clientY: y2 });
  sandbox.window.dispatch('mouseup', {});
}

// 1. Fresh load & Start
assert.strictEqual(els['start-overlay'].classList.contains('hidden'), false, 'Start overlay visible');
assert.strictEqual(els['level-label'].textContent, 'SECTOR 01 / 02 — CRUSTAL ENTRY');
els['start-btn'].dispatch('click');
assert.strictEqual(els['start-overlay'].classList.contains('hidden'), true, 'Start overlay hidden');

// 2. Boundary cases on L1:
// 2a. Slit width clamp at MIN_SLIT_WIDTH (16) -> 'MIN SLIT' cue
els['game-canvas'].dispatch('mousedown', { clientX: 196, clientY: 270 });
sandbox.window.dispatch('mouseup', {});
for (let i = 0; i < 8; i++) keyPress('s');
drawnTexts.length = 0;
stepFrames(1);
assert.ok(drawnTexts.includes('MIN SLIT'), 'Boundary MIN SLIT cue rendered');

// 2b. Slit width clamp at MAX_SLIT_WIDTH (64) -> 'MAX SLIT' cue
for (let i = 0; i < 14; i++) keyPress('w');
drawnTexts.length = 0;
stepFrames(1);
assert.ok(drawnTexts.includes('MAX SLIT'), 'Boundary MAX SLIT cue rendered');

// 2c. Pointer wheel slit adjust on non-collimator (splitter at 432, 270) -> 'NO SLIT' cue
els['game-canvas'].dispatch('mousedown', { clientX: 432, clientY: 270 });
sandbox.window.dispatch('mouseup', {});
els['game-canvas'].dispatch('wheel', { deltaY: -100, shiftKey: true });
drawnTexts.length = 0;
stepFrames(1);
assert.ok(drawnTexts.includes('NO SLIT'), 'Boundary NO SLIT cue rendered on splitter');

// 2d. Drag tool outside bounds -> clamped cleanly without crashing; blur clears held input
drag(196, 270, -50, -50);
sandbox.window.dispatch('keydown', { key: 'a' });
sandbox.window.dispatch('blur', {});
keyPress('a'); // Works cleanly after blur cleared heldKeys

// 3. Restart #1 (R key on L1) -> restores opening arrangement
keyPress('r');
stepFrames(1);
assert.strictEqual(els['score-val'].textContent, '0', 'Restart 1 resets score');
assert.strictEqual(els['elapsed-val'].textContent, '0.0s', 'Restart 1 resets elapsed time');

// 4. L1 Win (keyboard A x5 on NODE 1)
for (let i = 0; i < 5; i++) keyPress('a');
stepFrames(150);
assert.strictEqual(els['win-overlay'].classList.contains('hidden'), false, 'L1 win overlay shown');
assert.strictEqual(els['win-title'].textContent, 'CORE LOCK ACHIEVED');
assert.strictEqual(els['next-sector-btn'].textContent, 'Next');

// 5. Transition to L2 -> Failure case
resultOpenCount = 0;
els['next-sector-btn'].dispatch('click');
assert.strictEqual(els['level-label'].textContent, 'SECTOR 02 / 02 — BASALT FAULT');
stepFrames(900); // Run past 35s timeLimit without solving
assert.strictEqual(els['win-title'].textContent, 'CORE LOCK LOST', 'L2 failure triggered');
assert.strictEqual(resultOpenCount, 1, 'Only one result shown on L2 failure');
assert.ok(els['win-reason'].textContent.startsWith('Failure:'), 'Exact failure reason shown');

// 6. Restart #2 (Retry button after L2 failure)
els['replay-btn'].dispatch('click');
assert.strictEqual(els['win-overlay'].classList.contains('hidden'), true, 'Restart 2 hides overlay');
assert.strictEqual(els['elapsed-val'].textContent, '0.0s', 'Restart 2 resets timer');
assert.strictEqual(els['level-label'].textContent, 'SECTOR 02 / 02 — BASALT FAULT');

// 7. L2 Valid Win (pointer drag + keyboard + wheel)
els['game-canvas'].dispatch('mousedown', { clientX: 324, clientY: 210 });
sandbox.window.dispatch('mouseup', {});
els['game-canvas'].dispatch('wheel', { deltaY: 100, shiftKey: false }); // +0.06 via pointer wheel
els['game-canvas'].dispatch('mousedown', { clientX: 620, clientY: 132 });
sandbox.window.dispatch('mouseup', {});
keyPress('w'); keyPress('w');
drag(500, 382, 600, 392);
keyPress('d'); keyPress('d');
els['game-canvas'].dispatch('mousedown', { clientX: 704, clientY: 408 });
sandbox.window.dispatch('mouseup', {});
keyPress('a'); keyPress('w'); keyPress('w');
resultOpenCount = 0;
stepFrames(220);
assert.strictEqual(els['win-title'].textContent, 'ALL SECTORS STABILIZED', 'L2 win achieved');
assert.strictEqual(els['next-sector-btn'].textContent, 'Play Again');
assert.strictEqual(resultOpenCount, 1, 'Only one result shown on L2 win');

// 8. Restart #3 (Play Again restores L1 tutorial) + single rAF loop check
els['next-sector-btn'].dispatch('click');
assert.strictEqual(els['level-label'].textContent, 'SECTOR 01 / 02 — CRUSTAL ENTRY', 'Restart 3 restores L1');
assert.strictEqual(els['win-overlay'].classList.contains('hidden'), true);
assert.strictEqual(els['score-val'].textContent, '0');
assert.strictEqual(els['elapsed-val'].textContent, '0.0s');
assert.strictEqual(rafCalls, 1 + totalFrames, 'Single requestAnimationFrame loop maintained');

console.log(JSON.stringify({
  status: 'ALL_G1154_REGRESSION_TESTS_PASSED',
  totalFrames,
  rafCalls,
  oscCount
}));

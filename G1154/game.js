(() => {
  'use strict';

  const canvas = document.getElementById('game-canvas');
  const stageWrap = document.getElementById('stage-wrap');
  const ctx = canvas.getContext('2d');

  const W = 960;
  const H = 540;
  canvas.width = W;
  canvas.height = H;

  // UI elements
  const startOverlay = document.getElementById('start-overlay');
  const winOverlay = document.getElementById('win-overlay');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const resetBtn = document.getElementById('reset-btn');
  const prevBtn = document.getElementById('prev-btn');
  const nextBtn = document.getElementById('next-btn');
  const replayBtn = document.getElementById('replay-btn');
  const nextSectorBtn = document.getElementById('next-sector-btn');

  const levelLabel = document.getElementById('level-label');
  const chuteAPctEl = document.getElementById('chute-a-pct');
  const chuteBPctEl = document.getElementById('chute-b-pct');
  const chuteABar = document.getElementById('chute-a-bar');
  const chuteBBar = document.getElementById('chute-b-bar');
  const balanceNeedle = document.getElementById('balance-needle');
  const balanceStatusEl = document.getElementById('balance-status');
  const lockPctEl = document.getElementById('lock-pct');
  const lockBar = document.getElementById('lock-bar');
  const hudStatsEl = document.getElementById('hud-stats');
  const scoreValEl = document.getElementById('score-val');
  const elapsedValEl = document.getElementById('elapsed-val');
  const hintText = document.getElementById('hint-text');
  const particleStats = document.getElementById('particle-stats');
  const winEyebrow = document.getElementById('win-eyebrow');
  const winTitle = document.getElementById('win-title');
  const winDesc = document.getElementById('win-desc');
  const winReason = document.getElementById('win-reason');

  // Physics constants
  const PARTICLE_SPEED = 320;
  const EMIT_RATE = 140; // particles per second
  const MAX_PARTICLES = 420;
  const CHUTE_TARGET_RATE = 22; // smoothed particles/sec needed for 100%

  // Magnetic ore tremor cycle durations (warning -> active surge -> recovery)
  const TREMOR_WARNING_DUR = 1.5;
  const TREMOR_ACTIVE_DUR = 2.5;
  const TREMOR_RECOVERY_DUR = 2.0;
  const TREMOR_CYCLE_DUR = TREMOR_WARNING_DUR + TREMOR_ACTIVE_DUR + TREMOR_RECOVERY_DUR;

  function getTremorPhase(tr, t, limits) {
    if (tr.active === false) {
      return { state: 'dormant', progress: 0, effectiveRadius: tr.radius * 0.85, deflecting: false };
    }
    const warnDur = (limits && limits.tremorWarningDur) || TREMOR_WARNING_DUR;
    const actDur = (limits && limits.tremorActiveDur) || TREMOR_ACTIVE_DUR;
    const recDur = (limits && limits.tremorRecoveryDur) || TREMOR_RECOVERY_DUR;
    const cycleDur = warnDur + actDur + recDur;
    const cycleTime = (t + (tr.phase || 0)) % cycleDur;
    if (cycleTime < warnDur) {
      const progress = cycleTime / warnDur;
      return {
        state: 'warning',
        progress,
        effectiveRadius: tr.radius * (0.72 + 0.28 * progress),
        deflecting: false
      };
    }
    if (cycleTime < warnDur + actDur) {
      const progress = (cycleTime - warnDur) / actDur;
      return {
        state: 'active',
        progress,
        effectiveRadius: tr.radius,
        deflecting: true
      };
    }
    const progress = (cycleTime - warnDur - actDur) / recDur;
    return {
      state: 'recovery',
      progress,
      effectiveRadius: tr.radius * (1 - 0.28 * progress),
      deflecting: false
    };
  }

  // Separate per-sector constraints table (Level 1 tutorial vs. Level 2+ advanced rules)
  const SECTOR_CONSTRAINTS = {
    0: {
      requireTremorAvoidance: false,
      requireThroughputBalance: false,
      minChutePct: 40,
      minTotalRate: 0,
      minShare: 0,
      maxShare: 1
    },
    1: {
      requireTremorAvoidance: true,
      requireThroughputBalance: true,
      minChutePct: 55,
      minTotalRate: 10,
      minShare: 0.35,
      maxShare: 0.65
    },
    2: {
      requireTremorAvoidance: true,
      requireThroughputBalance: true,
      minChutePct: 55,
      minTotalRate: 10,
      minShare: 0.35,
      maxShare: 0.65
    },
    3: {
      requireTremorAvoidance: true,
      requireThroughputBalance: true,
      minChutePct: 55,
      minTotalRate: 10,
      minShare: 0.35,
      maxShare: 0.65
    }
  };

  function evaluateSectorConstraints(sectorIdx, pctA, pctB, totalRate, shareA) {
    const secLimits = (SECTORS[sectorIdx] && SECTORS[sectorIdx].limits) || {};
    const base = SECTOR_CONSTRAINTS[sectorIdx] || SECTOR_CONSTRAINTS[1];
    const c = { ...base, ...secLimits };
    const bothSupplied = pctA >= c.minChutePct && pctB >= c.minChutePct;
    const isBalanced = !c.requireThroughputBalance || (
      totalRate > c.minTotalRate && shareA >= c.minShare && shareA <= c.maxShare
    );
    return {
      constraints: c,
      bothSupplied,
      isBalanced,
      meetsSectorRules: bothSupplied && isBalanced
    };
  }

  // Sectors (Levels) — laid out in 960x540 logical space
  const SECTORS = [
    {
      name: 'SECTOR 01 / 04 — CRUSTAL ENTRY',
      hint: 'Intro: Align the two-node collimator array to narrow the beam into Chute α and Chute β. Magnetic tremors are dormant.',
      limits: {
        minChutePct: 40,
        lockGainRate: 32,
        lockDecayRate: 18
      },
      emitter: { x: 76, y: 270, angle: 0, spread: 0.42 },
      chutes: [
        { id: 'A', label: 'CHUTE α', x: 876, y: 158, angle: Math.PI, width: 56, color: '#38bdf8' },
        { id: 'B', label: 'CHUTE β', x: 876, y: 382, angle: Math.PI, width: 56, color: '#34d399' }
      ],
      tremors: [
        { x: 512, y: 270, radius: 84, strength: 250, pulseSpeed: 1.6, phase: 0, active: false }
      ],
      obstacles: [
        { x: 376, y: 64, w: 28, h: 86 },
        { x: 376, y: 390, w: 28, h: 86 }
      ],
      tools: [
        { type: 'collimator', label: 'NODE 1', x: 196, y: 270, angle: 0.28, slitWidth: 40, length: 78 },
        { type: 'collimator', label: 'NODE 2', x: 312, y: 270, angle: 0, slitWidth: 32, length: 78 },
        { type: 'splitter', x: 432, y: 270, angle: 0, length: 84 },
        { type: 'collimator', x: 700, y: 158, angle: 0, slitWidth: 36, length: 74 },
        { type: 'collimator', x: 700, y: 382, angle: 0, slitWidth: 36, length: 74 }
      ]
    },
    {
      name: 'SECTOR 02 / 04 — BASALT FAULT',
      hint: 'Active magnetic ore tremors bend stray beams! Reposition nodes and balance throughput between Chute α and Chute β.',
      limits: {
        minChutePct: 48,
        minTotalRate: 10,
        minShare: 0.35,
        maxShare: 0.65,
        lockGainRate: 28,
        lockDecayRate: 14,
        timeLimit: 35,
        tremorWarningDur: 1.5,
        tremorActiveDur: 2.2,
        tremorRecoveryDur: 2.3
      },
      emitter: { x: 76, y: 176, angle: 0.14, spread: 0.46 },
      chutes: [
        { id: 'A', label: 'CHUTE α', x: 876, y: 132, angle: Math.PI, width: 48, color: '#38bdf8' },
        { id: 'B', label: 'CHUTE β', x: 876, y: 408, angle: Math.PI, width: 48, color: '#34d399' }
      ],
      tremors: [
        { x: 448, y: 168, radius: 76, strength: 295, pulseSpeed: 2.1, phase: 0.4, active: true },
        { x: 560, y: 330, radius: 70, strength: 315, pulseSpeed: 1.8, phase: 2.1, active: true }
      ],
      obstacles: [
        { x: 696, y: 238, w: 32, h: 74 }
      ],
      tools: [
        { type: 'collimator', label: 'NODE 1', x: 196, y: 196, angle: 0.12, slitWidth: 36, length: 78 },
        { type: 'splitter', x: 324, y: 210, angle: 0.08, length: 82 },
        { type: 'collimator', label: 'NODE 2', x: 620, y: 132, angle: 0, slitWidth: 30, length: 74 },
        { type: 'collimator', label: 'NODE 3', x: 704, y: 408, angle: 0.04, slitWidth: 30, length: 74 },
        { type: 'deflector', label: 'DEFLECTOR', x: 500, y: 382, angle: 0.18, length: 88 }
      ]
    },
    {
      name: 'SECTOR 03 / 04 — SEISMIC VEIN',
      hint: 'Pulsing magnetic tremors surge rhythmically. Route around the central ore core.',
      emitter: { x: 76, y: 270, angle: 0, spread: 0.5 },
      chutes: [
        { id: 'A', label: 'CHUTE α', x: 876, y: 120, angle: Math.PI, width: 44, color: '#38bdf8' },
        { id: 'B', label: 'CHUTE β', x: 876, y: 420, angle: Math.PI, width: 44, color: '#34d399' }
      ],
      tremors: [
        { x: 464, y: 270, radius: 104, strength: 370, pulseSpeed: 2.6, phase: 0 },
        { x: 680, y: 234, radius: 68, strength: 275, pulseSpeed: 3.1, phase: 1.5 },
        { x: 680, y: 326, radius: 68, strength: 275, pulseSpeed: 2.4, phase: 3.0 }
      ],
      obstacles: [
        { x: 336, y: 88, w: 28, h: 80 },
        { x: 336, y: 372, w: 28, h: 80 }
      ],
      tools: [
        { type: 'collimator', x: 184, y: 270, angle: 0, slitWidth: 34, length: 78 },
        { type: 'splitter', x: 292, y: 270, angle: 0, length: 82 },
        { type: 'deflector', x: 432, y: 124, angle: 0.05, length: 88 },
        { type: 'deflector', x: 432, y: 416, angle: -0.05, length: 88 },
        { type: 'collimator', x: 744, y: 120, angle: 0, slitWidth: 28, length: 72 },
        { type: 'collimator', x: 744, y: 420, angle: 0, slitWidth: 28, length: 72 }
      ]
    },
    {
      name: 'SECTOR 04 / 04 — DEEP-CRUST CORE',
      hint: 'High-precision parallel alignment required! Balance both output chutes through narrow apertures.',
      emitter: { x: 76, y: 396, angle: -0.22, spread: 0.5 },
      chutes: [
        { id: 'A', label: 'CHUTE α', x: 876, y: 128, angle: Math.PI, width: 42, color: '#38bdf8' },
        { id: 'B', label: 'CHUTE β', x: 876, y: 404, angle: Math.PI, width: 42, color: '#34d399' }
      ],
      tremors: [
        { x: 392, y: 286, radius: 92, strength: 340, pulseSpeed: 2.5, phase: 0 },
        { x: 608, y: 192, radius: 80, strength: 320, pulseSpeed: 2.9, phase: 1.4 },
        { x: 664, y: 366, radius: 76, strength: 300, pulseSpeed: 2.2, phase: 2.8 }
      ],
      obstacles: [
        { x: 512, y: 254, w: 34, h: 96 },
        { x: 280, y: 72, w: 28, h: 88 }
      ],
      tools: [
        { type: 'collimator', x: 188, y: 370, angle: -0.22, slitWidth: 32, length: 76 },
        { type: 'splitter', x: 300, y: 342, angle: -0.15, length: 82 },
        { type: 'deflector', x: 448, y: 136, angle: 0.08, length: 90 },
        { type: 'deflector', x: 504, y: 424, angle: -0.05, length: 90 },
        { type: 'collimator', x: 748, y: 128, angle: 0, slitWidth: 26, length: 70 },
        { type: 'collimator', x: 748, y: 404, angle: 0, slitWidth: 26, length: 70 }
      ]
    }
  ];

  // Game state
  let currentSectorIdx = 0;
  let running = false;
  let sectorWon = false;
  let sectorFailed = false;
  let resultShown = false;
  let simTime = 0;
  let emitAccumulator = 0;
  let lastTimestamp = 0;

  let particles = [];
  let nextParticleId = 1;
  let sparks = [];
  let tracedRays = [];
  let tools = [];
  let obstacles = [];
  let tremors = [];
  let chutes = [];
  let emitter = null;

  // Throughput & balance tracking
  let rateA = 0;
  let rateB = 0;
  let alignedCount = 0;
  let totalDelivered = 0;
  let lockProgress = 0;
  let elapsedTime = 0;
  let score = 0;

  // Control step constants (shared by keyboard & pointer actions)
  const ANGLE_STEP = 0.06;
  const SLIT_STEP = 4;
  const MIN_SLIT_WIDTH = 16;
  const MAX_SLIT_WIDTH = 64;

  // Reduced motion preference
  const motionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = Boolean(motionQuery && motionQuery.matches);
  if (motionQuery && typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', (e) => {
      prefersReducedMotion = Boolean(e.matches);
    });
  }

  // Web Audio cue synthesizer (unlocked after user input, muteable, with visual equivalents)
  let audioCtx = null;
  let audioUnlocked = false;
  let muted = false;
  let lastValidCueAt = -1;
  let lastWarningCueAt = -1;
  let visualCueTimer = 0;
  let visualCueType = '';

  function unlockAudio() {
    audioUnlocked = true;
    if (muted) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) {
      audioCtx = new AudioCtor();
    }
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume();
    }
  }

  function triggerVisualCue(type) {
    visualCueType = type;
    visualCueTimer = 0.28;
    hudStatsEl.classList.remove('cue-valid', 'cue-warning');
    if (type === 'valid') hudStatsEl.classList.add('cue-valid');
    else if (type === 'warning') hudStatsEl.classList.add('cue-warning');
  }

  function playCue(type) {
    triggerVisualCue(type);
    if (muted || !audioUnlocked || !audioCtx) return;

    const now = audioCtx.currentTime;
    if (type === 'valid') {
      if (simTime - lastValidCueAt < 0.08) return;
      lastValidCueAt = simTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.075);
    } else if (type === 'warning') {
      if (simTime - lastWarningCueAt < 0.45) return;
      lastWarningCueAt = simTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.linearRampToValueAtTime(145, now + 0.16);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.19);
    } else if (type === 'complete') {
      const notes = [440, 554.37, 659.25];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const t0 = now + idx * 0.075;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.09, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.23);
      });
    }
  }

  function toggleMute() {
    muted = !muted;
    if (muteBtn) {
      muteBtn.textContent = muted ? 'Audio: OFF' : 'Audio: ON';
      muteBtn.setAttribute('aria-pressed', String(muted));
    }
    if (!muted) unlockAudio();
  }

  // Interaction state
  let dragTarget = null; // { tool, mode: 'move' | 'rotate' | 'slit', offsetX, offsetY }
  let hoveredTool = null;
  let selectedToolId = null;
  const heldKeys = new Set();
  let firstInteractionDone = false;
  let firstHintDismissed = false;

  // Low-contrast background mine strata & girders
  const topStrata = [
    [0, 0], [0, 38], [95, 24], [190, 44], [310, 22], [440, 36],
    [570, 18], [710, 40], [835, 26], [960, 42], [960, 0]
  ];
  const bottomStrata = [
    [0, 540], [0, 498], [115, 514], [240, 492], [380, 516], [510, 496],
    [650, 518], [785, 494], [880, 512], [960, 496], [960, 540]
  ];
  const oreVeins = [
    { x1: 120, y1: 18, x2: 175, y2: 38 },
    { x1: 600, y1: 14, x2: 665, y2: 34 },
    { x1: 270, y1: 504, x2: 335, y2: 525 },
    { x1: 740, y1: 502, x2: 810, y2: 528 }
  ];

  // Pre-rendered static mine background pattern
  const bgNodes = Array.from({ length: 42 }, (_, i) => ({
    x: ((i * 197) % (W - 80)) + 40,
    y: ((i * 113) % (H - 80)) + 40,
    r: 1.5 + (i % 4) * 1.1,
    alpha: 0.12 + (i % 5) * 0.06
  }));

  function createInteractiveTool(t, id) {
    const shape =
      t.type === 'collimator'
        ? { kind: 'slit-plates', length: t.length, slitWidth: t.slitWidth, thickness: 14 }
        : t.type === 'splitter'
          ? { kind: 'wedge', length: t.length, thickness: 22 }
          : { kind: 'plate', length: t.length, thickness: 12 };
    return {
      ...t,
      id,
      shape,
      state: 'idle', // 'idle' | 'selected' | 'completed'
      hitCooldown: 0,
      invalidCueTimer: 0,
      invalidReason: '',
      renderAngle: t.angle,
      renderSlitWidth: t.slitWidth || 0,
      reset: { x: t.x, y: t.y, angle: t.angle, slitWidth: t.slitWidth, state: 'idle' }
    };
  }

  function resetSector() {
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i];
      tool.x = tool.reset.x;
      tool.y = tool.reset.y;
      tool.angle = tool.reset.angle;
      tool.renderAngle = tool.reset.angle;
      if (tool.type === 'collimator') {
        tool.slitWidth = tool.reset.slitWidth;
        tool.shape.slitWidth = tool.reset.slitWidth;
        tool.renderSlitWidth = tool.reset.slitWidth;
      }
      tool.state = tool.reset.state;
      tool.hitCooldown = 0;
      tool.invalidCueTimer = 0;
      tool.invalidReason = '';
    }
    chutes.forEach((c) => {
      c.hits = 0;
      c.clearedCount = 0;
      c.glow = 0;
    });
    particles = [];
    sparks = [];
    tracedRays = [];
    emitAccumulator = 0;
    rateA = 0;
    rateB = 0;
    alignedCount = 0;
    totalDelivered = 0;
    lockProgress = 0;
    elapsedTime = 0;
    score = 0;
    sectorWon = false;
    sectorFailed = false;
    resultShown = false;
    hudStatsEl.classList.remove('frozen');
    canvas.classList.remove('dragging');
    dragTarget = null;
    hoveredTool = null;
    selectedToolId = null;
    heldKeys.clear();
    firstInteractionDone = false;
    firstHintDismissed = currentSectorIdx !== 0;
    winOverlay.classList.add('hidden');
    updateHUD();
  }

  function loadSector(idx) {
    currentSectorIdx = (idx + SECTORS.length) % SECTORS.length;
    const sec = SECTORS[currentSectorIdx];

    emitter = { ...sec.emitter };
    chutes = sec.chutes.map((c) => ({ ...c, hits: 0, clearedCount: 0, glow: 0 }));
    tremors = sec.tremors.map((t) => ({ ...t }));
    obstacles = sec.obstacles.map((o) => ({ ...o }));
    tools = sec.tools.map((t, i) => createInteractiveTool(t, i));

    levelLabel.textContent = sec.name;
    hintText.textContent = sec.hint;
    resetSector();
  }

  function spawnSpark(x, y, color, count = 4) {
    for (let i = 0; i < count; i++) {
      if (sparks.length > 180) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 110;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0.22 + Math.random() * 0.22,
        maxLife: 0.44,
        color
      });
    }
  }

  // Sprite-bounds helpers for exact contact checks
  function getObstacleSpriteBounds(ob) {
    return { xMin: ob.x, xMax: ob.x + ob.w, yMin: ob.y, yMax: ob.y + ob.h };
  }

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

  function getCollimatorLocalBounds(tool) {
    const halfLen = tool.shape.length * 0.5;
    const halfSlit = tool.shape.slitWidth * 0.5;
    const thick = tool.shape.thickness;
    return {
      xMin: -halfLen,
      xMax: halfLen,
      slitYMin: -halfSlit,
      slitYMax: halfSlit,
      outerYMin: -halfSlit - thick,
      outerYMax: halfSlit + thick
    };
  }

  function pointInBounds(px, py, b) {
    return px >= b.xMin && px <= b.xMax && py >= b.yMin && py <= b.yMax;
  }

  function emitParticle() {
    if (particles.length >= MAX_PARTICLES) return;
    const spreadOffset = (Math.random() - 0.5) * emitter.spread;
    const angle = emitter.angle + spreadOffset;
    const yJitter = (Math.random() - 0.5) * 18;
    particles.push({
      id: nextParticleId++,
      x: emitter.x + 20,
      y: emitter.y + yJitter,
      vx: Math.cos(angle) * PARTICLE_SPEED,
      vy: Math.sin(angle) * PARTICLE_SPEED,
      collimated: false,
      credited: false,
      creditedChuteId: null,
      age: 0,
      visitedTools: new Set(),
      trail: []
    });
  }

  function traceParallelRays() {
    const rays = [];
    const offsets = [-12, 0, 12];
    for (let o = 0; o < offsets.length; o++) {
      let rx = emitter.x + 20;
      let ry = emitter.y + offsets[o];
      let rAngle = emitter.angle;
      let collimated = false;
      let cleared = false;
      let lastId = -1;
      const pts = [{ x: rx, y: ry }];

      for (let step = 0; step < 95; step++) {
        const prevX = rx;
        const prevY = ry;
        rx += Math.cos(rAngle) * 10;
        ry += Math.sin(rAngle) * 10;
        if (rx < 10 || rx > W - 10 || ry < 10 || ry > H - 10) {
          pts.push({ x: rx, y: ry });
          break;
        }

        let stopped = false;
        for (let k = 0; k < tools.length; k++) {
          const tool = tools[k];
          if (lastId === tool.id) continue;
          const cos = Math.cos(-tool.angle);
          const sin = Math.sin(-tool.angle);
          const lx = (rx - tool.x) * cos - (ry - tool.y) * sin;
          const ly = (rx - tool.x) * sin + (ry - tool.y) * cos;
          const plx = (prevX - tool.x) * cos - (prevY - tool.y) * sin;

          if (tool.type === 'collimator') {
            const halfLen = tool.length * 0.5;
            const halfSlit = tool.slitWidth * 0.5;
            if (Math.abs(lx) <= halfLen && Math.abs(ly) <= halfSlit + 14) {
              if (Math.abs(ly) > halfSlit) {
                pts.push({ x: rx, y: ry });
                stopped = true;
                break;
              } else if ((plx <= 0 && lx >= 0) || Math.abs(lx) < 8) {
                rAngle = tool.angle;
                collimated = true;
                lastId = tool.id;
                pts.push({ x: rx, y: ry });
              }
            }
          } else if (tool.type === 'splitter') {
            if (Math.abs(ly) <= tool.length * 0.5 && ((plx <= 0 && lx >= 0) || (plx >= 0 && lx <= 0))) {
              rAngle = tool.angle + (ly < 0 ? -0.42 : 0.42);
              lastId = tool.id;
              pts.push({ x: rx, y: ry });
            }
          } else if (tool.type === 'deflector') {
            const ply = (prevY - tool.y) * cos + (prevX - tool.x) * sin;
            if (Math.abs(lx) <= tool.length * 0.5 && ((ply <= 0 && ly >= 0) || (ply >= 0 && ly <= 0))) {
              rAngle = 2 * tool.angle - rAngle;
              lastId = tool.id;
              pts.push({ x: rx, y: ry });
            }
          }
        }
        if (stopped) break;

        for (let cIdx = 0; cIdx < chutes.length; cIdx++) {
          const ch = chutes[cIdx];
          if (Math.abs(rx - ch.x) < 18 && Math.abs(ry - ch.y) <= ch.width * 0.5 - 4) {
            const err = Math.abs(angleDiff(rAngle, ch.angle + Math.PI));
            if (collimated && err < 0.22) cleared = true;
            pts.push({ x: ch.x, y: ry });
            stopped = true;
            break;
          }
        }
        if (stopped) break;
      }
      if (pts.length === 1) pts.push({ x: rx, y: ry });
      rays.push({ pts, collimated, cleared });
    }
    return rays;
  }
  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function stepPhysics(dt) {
    simTime += dt;
    if (sectorWon || sectorFailed) return; // Freeze simulation & HUD readout on completion/failure
    elapsedTime += dt;

    if (visualCueTimer > 0) {
      visualCueTimer = Math.max(0, visualCueTimer - dt);
      if (visualCueTimer === 0) hudStatsEl.classList.remove('cue-valid', 'cue-warning');
    }

    // Emit warning cue once when an active tremor enters its warning phase
    const tremorLimits = SECTORS[currentSectorIdx].limits;
    for (let tIdx = 0; tIdx < tremors.length; tIdx++) {
      const tr = tremors[tIdx];
      const nextState = getTremorPhase(tr, elapsedTime, tremorLimits).state;
      if (nextState === 'warning' && tr.prevPhaseState !== 'warning') {
        playCue('warning');
      }
      tr.prevPhaseState = nextState;
    }

    // Emit particles
    emitAccumulator += EMIT_RATE * dt;
    while (emitAccumulator >= 1) {
      emitParticle();
      emitAccumulator -= 1;
    }

    let frameHitsA = 0;
    let frameHitsB = 0;
    let frameAligned = 0;

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age > 5.0) {
        particles.splice(i, 1);
        continue;
      }

      // Record short trail
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 6) p.trail.shift();

      // Magnetic ore tremor deflection (only during 'active' interval)
      const secLimits = SECTORS[currentSectorIdx].limits;
      for (let tIdx = 0; tIdx < tremors.length; tIdx++) {
        const tr = tremors[tIdx];
        const phaseInfo = getTremorPhase(tr, elapsedTime, secLimits);
        tr.phaseState = phaseInfo.state;
        if (!phaseInfo.deflecting) continue;
        const pulse = 0.7 + 0.3 * Math.sin(elapsedTime * tr.pulseSpeed * 2.2);
        const effRadius = phaseInfo.effectiveRadius;
        const dx = p.x - tr.x;
        const dy = p.y - tr.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < effRadius * effRadius && distSq > 4) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / effRadius;
          const force = tr.strength * pulse * falloff * dt;
          // Tangential + outward magnetic push
          const nx = dx / dist;
          const ny = dy / dist;
          p.vx += (-ny * 0.85 + nx * 0.35) * force;
          p.vy += (nx * 0.85 + ny * 0.35) * force;
          p.collimated = false;

          // Renormalize speed
          const spd = Math.hypot(p.vx, p.vy) || 1;
          p.vx = (p.vx / spd) * PARTICLE_SPEED;
          p.vy = (p.vy / spd) * PARTICLE_SPEED;
        }
      }

      const prevX = p.x;
      const prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Boundary check
      if (p.x < 10 || p.x > W - 10 || p.y < 10 || p.y > H - 10) {
        particles.splice(i, 1);
        continue;
      }

      // Basalt pillar obstacles (sprite bounds contact)
      let hitObstacle = false;
      for (let oIdx = 0; oIdx < obstacles.length; oIdx++) {
        const obBounds = getObstacleSpriteBounds(obstacles[oIdx]);
        if (pointInBounds(p.x, p.y, obBounds)) {
          spawnSpark(p.x, p.y, '#64748b', 2);
          particles.splice(i, 1);
          hitObstacle = true;
          break;
        }
      }
      if (hitObstacle) continue;

      // Tool interactions (sprite bounds + visitedTools guard to prevent double credit)
      let absorbed = false;
      for (let k = 0; k < tools.length; k++) {
        const tool = tools[k];
        if (p.visitedTools.has(tool.id)) continue;

        // Transform particle into tool's local coordinates
        const cos = Math.cos(-tool.angle);
        const sin = Math.sin(-tool.angle);
        const lx = (p.x - tool.x) * cos - (p.y - tool.y) * sin;
        const ly = (p.x - tool.x) * sin + (p.y - tool.y) * cos;
        const plx = (prevX - tool.x) * cos - (prevY - tool.y) * sin;

        if (tool.type === 'collimator') {
          const cb = getCollimatorLocalBounds(tool);
          if (lx >= cb.xMin && lx <= cb.xMax && ly >= cb.outerYMin && ly <= cb.outerYMax) {
            if (ly < cb.slitYMin || ly > cb.slitYMax) {
              // Hit cobalt-alloy collimator plates
              spawnSpark(p.x, p.y, '#38bdf8', 3);
              particles.splice(i, 1);
              absorbed = true;
              break;
            } else if ((plx <= 0 && lx >= 0) || Math.abs(lx) < 10) {
              // Passed through slit: narrow and align parallel to collimator axis!
              p.vx = Math.cos(tool.angle) * PARTICLE_SPEED;
              p.vy = Math.sin(tool.angle) * PARTICLE_SPEED;
              const pull = -ly * 0.45;
              p.x += -Math.sin(tool.angle) * pull * 0.35;
              p.y += Math.cos(tool.angle) * pull * 0.35;
              p.collimated = true;
              p.visitedTools.add(tool.id);
              tool.hitCooldown = 0.25;
            }
          }
        } else if (tool.type === 'splitter') {
          const halfSpan = tool.shape.length * 0.5;
          if (Math.abs(ly) <= halfSpan && ((plx <= 0 && lx >= 0) || (plx >= 0 && lx <= 0))) {
            const splitAngle = 0.42;
            const branch = ly < 0 ? -splitAngle : splitAngle;
            const outAngle = tool.angle + branch;
            p.vx = Math.cos(outAngle) * PARTICLE_SPEED;
            p.vy = Math.sin(outAngle) * PARTICLE_SPEED;
            p.visitedTools.add(tool.id);
            tool.hitCooldown = 0.25;
            spawnSpark(p.x, p.y, '#7dd3fc', 1);
          }
        } else if (tool.type === 'deflector') {
          const halfLen = tool.shape.length * 0.5;
          const ply = (prevY - tool.y) * cos + (prevX - tool.x) * sin;
          if (Math.abs(lx) <= halfLen && ((ply <= 0 && ly >= 0) || (ply >= 0 && ly <= 0))) {
            const pAngle = Math.atan2(p.vy, p.vx);
            const reflected = 2 * tool.angle - pAngle;
            p.vx = Math.cos(reflected) * PARTICLE_SPEED;
            p.vy = Math.sin(reflected) * PARTICLE_SPEED;
            p.visitedTools.add(tool.id);
            tool.hitCooldown = 0.25;
            spawnSpark(p.x, p.y, '#a5f3fc', 2);
          }
        }
      }
      if (absorbed) continue;

      // Target chute apertures: sprite bounds contact, exact state checks, and double-credit guard
      for (let cIdx = 0; cIdx < chutes.length; cIdx++) {
        const ch = chutes[cIdx];
        const chBounds = getChuteSpriteBounds(ch);
        if (pointInBounds(p.x, p.y, chBounds)) {
          const clearsOpening = p.y >= chBounds.openingYMin && p.y <= chBounds.openingYMax;
          const pAngle = Math.atan2(p.vy, p.vx);
          const targetInAngle = ch.angle + Math.PI;
          const err = Math.abs(angleDiff(pAngle, targetInAngle));
          const isParallel = err < 0.22;

          if (p.credited === false && p.collimated === true && isParallel && clearsOpening) {
            p.credited = true;
            p.creditedChuteId = ch.id;
            if (ch.id === 'A') frameHitsA += 1;
            else frameHitsB += 1;
            ch.clearedCount += 1;
            score += 10;
            frameAligned += 1;
            ch.glow = Math.min(1, ch.glow + 0.14);
            spawnSpark(ch.x - 6, p.y, ch.color, 2);
          } else if (p.credited === false) {
            spawnSpark(ch.x - 10, p.y, '#f59e0b', 2);
          }
          particles.splice(i, 1);
          break;
        }
      }
    }

    // Update sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    // Decay chute glow and update interactive tool states
    chutes.forEach((c) => {
      c.glow = Math.max(0, c.glow - dt * 1.4);
    });
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i];
      tool.hitCooldown = Math.max(0, tool.hitCooldown - dt);
      tool.invalidCueTimer = Math.max(0, tool.invalidCueTimer - dt);

      // Animate visual angle & slitWidth toward logical collision state (instant under reduced motion)
      if (prefersReducedMotion) {
        tool.renderAngle = tool.angle;
        if (tool.type === 'collimator') tool.renderSlitWidth = tool.slitWidth;
      } else {
        const ease = 1 - Math.exp(-dt * 22);
        tool.renderAngle += angleDiff(tool.angle, tool.renderAngle) * ease;
        if (tool.type === 'collimator') {
          tool.renderSlitWidth += (tool.slitWidth - tool.renderSlitWidth) * ease;
        }
      }

      if (selectedToolId === tool.id || (dragTarget && dragTarget.tool.id === tool.id)) {
        tool.state = 'selected';
      } else if (sectorWon || tool.hitCooldown > 0) {
        tool.state = 'completed';
      } else {
        tool.state = 'idle';
      }
    }

    // Smooth throughput rates (exponential moving average)
    const instantA = frameHitsA / Math.max(dt, 0.001);
    const instantB = frameHitsB / Math.max(dt, 0.001);
    const alpha = 1 - Math.exp(-dt * 2.2);
    rateA = rateA * (1 - alpha) + instantA * alpha;
    rateB = rateB * (1 - alpha) + instantB * alpha;
    alignedCount = frameAligned;
    totalDelivered = Math.round(rateA + rateB);

    const pctA = Math.min(100, (rateA / CHUTE_TARGET_RATE) * 100);
    const pctB = Math.min(100, (rateB / CHUTE_TARGET_RATE) * 100);
    const totalRate = rateA + rateB;
    const shareA = totalRate > 1 ? rateA / totalRate : 0.5;
    const { constraints, isBalanced, bothSupplied, meetsSectorRules } = evaluateSectorConstraints(
      currentSectorIdx,
      pctA,
      pctB,
      totalRate,
      shareA
    );

    tracedRays = traceParallelRays();

    if (!sectorWon && !sectorFailed) {
      const gainRate = constraints.lockGainRate || 32;
      const decayRate = constraints.lockDecayRate || 18;
      if (meetsSectorRules) {
        lockProgress = Math.min(100, lockProgress + dt * gainRate);
      } else {
        lockProgress = Math.max(0, lockProgress - dt * decayRate);
      }

      if (lockProgress >= 100 && meetsSectorRules) {
        sectorWon = true;
        hudStatsEl.classList.add('frozen');
        updateHUD(pctA, pctB, shareA, isBalanced, bothSupplied);
        showResultOverlay('win');
        return;
      }

      if (constraints.timeLimit && elapsedTime >= constraints.timeLimit) {
        sectorFailed = true;
        hudStatsEl.classList.add('frozen');
        updateHUD(pctA, pctB, shareA, isBalanced, bothSupplied);
        const reason = getFailureReason(pctA, pctB, totalRate, shareA, constraints);
        showResultOverlay('fail', reason);
        return;
      }
    }

    updateHUD(pctA, pctB, shareA, isBalanced, bothSupplied);
  }

  function updateHUD(pctA = 0, pctB = 0, shareA = 0.5, isBalanced = false, bothSupplied = false) {
    chuteAPctEl.textContent = `${Math.round(pctA)}%`;
    chuteBPctEl.textContent = `${Math.round(pctB)}%`;
    chuteABar.style.width = `${Math.min(100, pctA)}%`;
    chuteBBar.style.width = `${Math.min(100, pctB)}%`;

    balanceNeedle.style.left = `${(shareA * 100).toFixed(1)}%`;
    if (rateA + rateB < 6) {
      balanceStatusEl.textContent = 'NO SIGNAL';
      balanceStatusEl.style.color = '#8fa3bf';
    } else if (isBalanced && bothSupplied) {
      balanceStatusEl.textContent = 'BALANCED';
      balanceStatusEl.style.color = '#34d399';
    } else if (!isBalanced) {
      balanceStatusEl.textContent = shareA > 0.65 ? 'CHUTE α HEAVY' : 'CHUTE β HEAVY';
      balanceStatusEl.style.color = '#f59e0b';
    } else {
      balanceStatusEl.textContent = 'LOW SUPPLY';
      balanceStatusEl.style.color = '#f59e0b';
    }

    lockPctEl.textContent = `${Math.round(lockProgress)}%`;
    lockBar.style.width = `${Math.min(100, lockProgress)}%`;
    scoreValEl.textContent = `${score}`;
    elapsedValEl.textContent = `${elapsedTime.toFixed(1)}s`;

    const collimatedNow = particles.filter((p) => p.collimated).length;
    if (firstInteractionDone && !firstHintDismissed && (chutes[0].clearedCount > 0 || chutes[1].clearedCount > 0)) {
      firstHintDismissed = true;
    }
    const alignPct = particles.length ? Math.round((collimatedNow / particles.length) * 100) : 0;
    particleStats.textContent = `Rays: ${particles.length} | Collimated: ${alignPct}% | Throughput: ${totalDelivered}/s`;
  }

  function getFailureReason(pctA, pctB, totalRate, shareA, constraints) {
    const minPct = constraints.minChutePct;
    if (pctA < minPct && pctB < minPct) {
      return `Failure: Both chutes under-supplied (Chute α: ${Math.round(pctA)}%, Chute β: ${Math.round(pctB)}% < ${minPct}% required)`;
    }
    if (pctA < minPct) {
      return `Failure: Chute α under-supplied (${Math.round(pctA)}% < ${minPct}% required)`;
    }
    if (pctB < minPct) {
      return `Failure: Chute β under-supplied (${Math.round(pctB)}% < ${minPct}% required)`;
    }
    if (constraints.requireThroughputBalance && (totalRate <= constraints.minTotalRate || shareA < constraints.minShare || shareA > constraints.maxShare)) {
      const heavy = shareA > constraints.maxShare ? `Chute α heavy (${Math.round(shareA * 100)}%)` : `Chute β heavy (${Math.round((1 - shareA) * 100)}%)`;
      return `Failure: Throughput unbalanced — ${heavy}`;
    }
    return `Failure: Core Lock incomplete (${Math.round(lockProgress)}% / 100%) before ${constraints.timeLimit.toFixed(0)}s tremor limit`;
  }

  function showResultOverlay(outcome, reasonText = '') {
    if (resultShown) return; // Ensure only one result appears per run
    resultShown = true;

    if (outcome === 'fail') {
      playCue('warning');
      if (winEyebrow) winEyebrow.textContent = 'EXTRACTION FAILED';
      winTitle.textContent = 'CORE LOCK LOST';
      winDesc.textContent = 'Mandatory alignment or dual-chute balance conditions were not met before the tremor surge limit.';
      winReason.textContent = `${reasonText} · Score: ${score} · Time: ${elapsedTime.toFixed(1)}s`;
      winReason.style.color = '#fca5a5';
      nextSectorBtn.style.display = 'none';
      winOverlay.classList.remove('hidden');
      return;
    }

    const isLast = currentSectorIdx === SECTORS.length - 1;
    if (winEyebrow) winEyebrow.textContent = 'SECTOR STABILIZED';
    winTitle.textContent = isLast ? 'ALL SECTORS STABILIZED' : 'CORE LOCK ACHIEVED';
    winDesc.textContent = isLast
      ? 'Deep-crust cobalt extraction array is fully collimated and balanced across all 4 sectors.'
      : currentSectorIdx === 0
        ? 'Two-node collimator narrowed the beam and aligned parallel rays into both target apertures.'
        : `Sector 0${currentSectorIdx + 1} parallel rays aligned and dual-chute throughput balanced.`;
    winReason.textContent = `Reason: Core Lock reached 100% (Chute α: ${chutes[0].clearedCount} cleared, Chute β: ${chutes[1].clearedCount} cleared) · Score: ${score} · Time: ${elapsedTime.toFixed(1)}s`;
    winReason.style.color = '#93c5fd';
    nextSectorBtn.style.display = '';
    nextSectorBtn.textContent = isLast ? 'Restart Campaign' : 'Next Sector';
    playCue('complete');
    winOverlay.classList.remove('hidden');
  }

  // Rendering
  function render() {
    ctx.clearRect(0, 0, W, H);

    // Deep-crust cavern background (low contrast)
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.5, 80, W * 0.5, H * 0.5, W * 0.72);
    bgGrad.addColorStop(0, '#0a1321');
    bgGrad.addColorStop(1, '#04070d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Distant mine support girders (low contrast)
    ctx.strokeStyle = 'rgba(30, 48, 74, 0.28)';
    ctx.lineWidth = 6;
    for (let gx = 160; gx < W; gx += 220) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx - 24, 30);
      ctx.lineTo(gx, 72);
      ctx.lineTo(gx + 24, 30);
      ctx.stroke();
      ctx.lineWidth = 6;
    }

    // Subtle mine strata grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.03)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Top & bottom deep-crust basalt rock strata
    ctx.fillStyle = '#070d16';
    ctx.strokeStyle = '#122033';
    ctx.lineWidth = 1.5;
    for (const poly of [topStrata, bottomStrata]) {
      ctx.beginPath();
      ctx.moveTo(poly[0][0], poly[0][1]);
      for (let i = 1; i < poly.length; i++) {
        ctx.lineTo(poly[i][0], poly[i][1]);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Recessed cobalt-ore veins in background rock
    ctx.strokeStyle = 'rgba(30, 96, 145, 0.25)';
    ctx.lineWidth = 2;
    for (const v of oreVeins) {
      ctx.beginPath();
      ctx.moveTo(v.x1, v.y1);
      ctx.lineTo(v.x2, v.y2);
      ctx.stroke();
    }

    // Corner alignment brackets for 960x540 playfield
    const bLen = 18;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Top-left (0, 0)
    ctx.moveTo(2, bLen); ctx.lineTo(2, 2); ctx.lineTo(bLen, 2);
    // Top-right (960, 0)
    ctx.moveTo(W - bLen, 2); ctx.lineTo(W - 2, 2); ctx.lineTo(W - 2, bLen);
    // Bottom-left (0, 540)
    ctx.moveTo(2, H - bLen); ctx.lineTo(2, H - 2); ctx.lineTo(bLen, H - 2);
    // Bottom-right (960, 540)
    ctx.moveTo(W - bLen, H - 2); ctx.lineTo(W - 2, H - 2); ctx.lineTo(W - 2, H - bLen);
    ctx.stroke();

    // Cobalt crystal flecks in rock
    for (let i = 0; i < bgNodes.length; i++) {
      const n = bgNodes[i];
      ctx.fillStyle = `rgba(56, 189, 248, ${n.alpha})`;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Magnetic ore tremors (dormant, warning, active surge, recovery)
    const renderLimits = SECTORS[currentSectorIdx].limits;
    for (let i = 0; i < tremors.length; i++) {
      const tr = tremors[i];
      const phaseInfo = getTremorPhase(tr, elapsedTime, renderLimits);
      tr.phaseState = phaseInfo.state;

      if (phaseInfo.state === 'dormant') {
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, phaseInfo.effectiveRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#181c24';
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 8px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DORMANT ORE', tr.x, tr.y + 26);
        continue;
      }

      const effRadius = phaseInfo.effectiveRadius;
      if (phaseInfo.state === 'warning') {
        // Visible warning phase: pulsing yellow-amber ring + countdown arc
        const blink = 0.5 + 0.5 * Math.sin(simTime * 10);
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.45 + 0.45 * blink})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, effRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 22, -Math.PI / 2, -Math.PI / 2 + phaseInfo.progress * Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#422006';
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = 'bold 8.5px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WARNING', tr.x, tr.y + 3);
      } else if (phaseInfo.state === 'active') {
        // Active surge interval: crimson/amber magnetic field
        const pulse = 0.7 + 0.3 * Math.sin(simTime * 8 + tr.phase);
        const grad = ctx.createRadialGradient(tr.x, tr.y, 10, tr.x, tr.y, effRadius);
        grad.addColorStop(0, `rgba(239, 68, 68, ${0.42 * pulse})`);
        grad.addColorStop(0.55, `rgba(245, 158, 11, ${0.18 * pulse})`);
        grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, effRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(239, 68, 68, ${0.6 + 0.35 * pulse})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, effRadius * 0.94, simTime * 0.8, simTime * 0.8 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#450a0a';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fecaca';
        ctx.font = 'bold 8px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TREMOR', tr.x, tr.y + 3);
      } else {
        // Recovery window: cooling cyan/slate ring
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 7]);
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, effRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#7dd3fc';
        ctx.font = 'bold 8px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('RECOVERY', tr.x, tr.y + 3);
      }
    }

    // Basalt pillars / obstacles
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      ctx.fillStyle = '#141e2e';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
    }

    // Emitter
    ctx.save();
    ctx.translate(emitter.x, emitter.y);
    ctx.rotate(emitter.angle);
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.fillRect(-34, -26, 56, 52);
    ctx.strokeRect(-34, -26, 56, 52);
    // Nozzle glow
    const nozGrad = ctx.createLinearGradient(16, 0, 42, 0);
    nozGrad.addColorStop(0, 'rgba(56, 189, 248, 0.85)');
    nozGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = nozGrad;
    ctx.fillRect(22, -16, 20, 32);
    ctx.restore();

    ctx.fillStyle = '#93c5fd';
    ctx.font = 'bold 10px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BEAM SOURCE', emitter.x, emitter.y + 42);

    // Output chutes
    for (let i = 0; i < chutes.length; i++) {
      const ch = chutes[i];
      ctx.save();
      ctx.translate(ch.x, ch.y);

      // Aperture funnel
      ctx.fillStyle = `rgba(15, 23, 42, 0.9)`;
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 2.5 + ch.glow * 2;
      ctx.beginPath();
      ctx.rect(-18, -ch.width * 0.5, 48, ch.width);
      ctx.fill();
      ctx.stroke();

      // Inner alignment guide
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.25 + ch.glow * 0.55})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-45, 0);
      ctx.lineTo(-18, 0);
      ctx.stroke();

      ctx.fillStyle = ch.color;
      ctx.font = 'bold 11px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(ch.label, 6, -ch.width * 0.5 - 10);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '9px ui-monospace, Consolas, monospace';
      ctx.fillText(`Cleared: ${ch.clearedCount}`, 6, ch.width * 0.5 + 14);
      ctx.restore();
    }

    // Parallel ray traces
    for (let i = 0; i < tracedRays.length; i++) {
      const r = tracedRays[i];
      if (r.pts.length < 2) continue;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(r.pts[0].x, r.pts[0].y);
      for (let j = 1; j < r.pts.length; j++) {
        ctx.lineTo(r.pts[j].x, r.pts[j].y);
      }
      ctx.strokeStyle = r.cleared
        ? 'rgba(52, 211, 153, 0.42)'
        : r.collimated
          ? 'rgba(125, 211, 252, 0.25)'
          : 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = r.cleared ? 1.8 : 1.1;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      // Trail
      if (p.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (let j = 1; j < p.trail.length; j++) {
          ctx.lineTo(p.trail[j].x, p.trail[j].y);
        }
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = p.collimated
          ? 'rgba(125, 211, 252, 0.55)'
          : 'rgba(56, 189, 248, 0.25)';
        ctx.lineWidth = p.collimated ? 2.2 : 1.4;
        ctx.stroke();
      }

      ctx.fillStyle = p.collimated ? '#e0f2fe' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.collimated ? 2.6 : 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sparks
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;

    // Player tools (collimators, splitters, deflectors) with idle / selected / completed / invalid states
    for (let i = 0; i < tools.length; i++) {
      const tool = tools[i];
      const isHovered = hoveredTool && hoveredTool.id === tool.id;
      const state = tool.state; // 'idle' | 'selected' | 'completed'
      const hasInvalidCue = tool.invalidCueTimer > 0;
      const shakeX = hasInvalidCue && !prefersReducedMotion
        ? Math.sin(simTime * 55) * 3.5 * (tool.invalidCueTimer / 0.38)
        : 0;

      const palette = hasInvalidCue
        ? { fill: '#450a0a', stroke: '#ef4444', handle: '#ef4444', lw: 3.0 }
        : state === 'selected'
          ? { fill: '#283c5f', stroke: '#fde047', handle: '#fde047', lw: 2.8 }
          : state === 'completed'
            ? { fill: '#0f3d3e', stroke: '#34d399', handle: '#34d399', lw: 2.4 }
            : { fill: '#1b3456', stroke: isHovered ? '#7dd3fc' : '#38bdf8', handle: '#7dd3fc', lw: isHovered ? 2.3 : 1.8 };

      const drawAngle = prefersReducedMotion ? tool.angle : tool.renderAngle;
      const drawSlit = tool.type === 'collimator'
        ? (prefersReducedMotion ? tool.slitWidth : tool.renderSlitWidth)
        : 0;

      ctx.save();
      ctx.translate(tool.x + shakeX, tool.y);
      ctx.rotate(drawAngle);

      // Clear success outline on stabilized / aligned tools
      if (state === 'completed' && !hasInvalidCue) {
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
        ctx.lineWidth = 2;
        const haloR = tool.type === 'collimator'
          ? Math.max(tool.shape.length * 0.55, drawSlit * 0.5 + tool.shape.thickness + 6)
          : tool.shape.length * 0.6;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.stroke();
      } else if (state === 'selected' && !hasInvalidCue) {
        // Selected aura ring
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, tool.length * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (tool.type === 'collimator') {
        const halfLen = tool.shape.length * 0.5;
        const halfSlit = drawSlit * 0.5;
        const thick = tool.shape.thickness;
        ctx.fillStyle = palette.fill;
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = palette.lw;

        ctx.fillRect(-halfLen, -halfSlit - thick, tool.shape.length, thick);
        ctx.strokeRect(-halfLen, -halfSlit - thick, tool.shape.length, thick);

        ctx.fillRect(-halfLen, halfSlit, tool.shape.length, thick);
        ctx.strokeRect(-halfLen, halfSlit, tool.shape.length, thick);

        // Collimator axis arrow (animated dash offset when active & motion allowed)
        ctx.strokeStyle = state === 'completed' ? 'rgba(52, 211, 153, 0.7)' : 'rgba(125, 211, 252, 0.4)';
        ctx.setLineDash([4, 4]);
        if (state === 'completed' && !prefersReducedMotion) {
          ctx.lineDashOffset = -simTime * 28;
        }
        ctx.beginPath();
        ctx.moveTo(-halfLen - 10, 0);
        ctx.lineTo(halfLen + 14, 0);
        ctx.stroke();
        ctx.lineDashOffset = 0;
        ctx.setLineDash([]);

        // Slit-width jaw pip (draggable to adjust slitWidth)
        ctx.fillStyle = hasInvalidCue ? '#ef4444' : state === 'selected' ? '#fde047' : '#bae6fd';
        ctx.fillRect(-7, -halfSlit - thick - 4, 14, 5);
        ctx.fillRect(-7, halfSlit + thick - 1, 14, 5);
      } else if (tool.type === 'splitter') {
        const halfSpan = tool.shape.length * 0.5;
        ctx.fillStyle = palette.fill;
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = palette.lw;
        ctx.beginPath();
        ctx.moveTo(-10, -halfSpan);
        ctx.lineTo(12, 0);
        ctx.lineTo(-10, halfSpan);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (tool.type === 'deflector') {
        const halfLen = tool.shape.length * 0.5;
        const thick = tool.shape.thickness;
        ctx.fillStyle = palette.fill;
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = palette.lw;
        ctx.fillRect(-halfLen, -thick * 0.5, tool.shape.length, thick);
        ctx.strokeRect(-halfLen, -thick * 0.5, tool.shape.length, thick);
      }

      // Completed status pip
      if (state === 'completed') {
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rotation handle
      const handleDist = tool.type === 'splitter' ? 42 : tool.length * 0.5 + 22;
      ctx.strokeStyle = state === 'selected' ? 'rgba(253, 224, 71, 0.8)' : 'rgba(125, 211, 252, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(handleDist, 0);
      ctx.stroke();

      ctx.fillStyle = palette.handle;
      ctx.beginPath();
      ctx.arc(handleDist, 0, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      if (tool.label) {
        ctx.fillStyle = hasInvalidCue
          ? '#fca5a5'
          : state === 'selected' ? '#fde047' : state === 'completed' ? '#6ee7b7' : '#bae6fd';
        ctx.font = 'bold 9px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(hasInvalidCue ? tool.invalidReason : tool.label, tool.x + shakeX, tool.y - 42);
      } else if (hasInvalidCue) {
        ctx.fillStyle = '#fca5a5';
        ctx.font = 'bold 9px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(tool.invalidReason, tool.x + shakeX, tool.y - 42);
      }
    }

    // First-interaction hint (removed after success)
    if (!firstHintDismissed && running && tools.length > 0) {
      const target = tools[0];
      const ringPulse = 0.5 + 0.5 * Math.sin(simTime * 4.5);
      ctx.save();
      ctx.strokeStyle = `rgba(253, 224, 71, ${0.45 + 0.45 * ringPulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(target.x, target.y, 44 + ringPulse * 6, 0, Math.PI * 2);
      ctx.stroke();

      const bx = target.x + 12;
      const by = target.y - 72;
      ctx.fillStyle = 'rgba(13, 22, 36, 0.94)';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx - 110, by - 14, 220, 26, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 11px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Rotate or drag Node 1 to align beam', bx, by + 3);
      ctx.restore();
    }
  }

  // Fit 960x540 logical canvas inside #stage-wrap while preserving 16:9 aspect ratio
  function fitCanvasToStage() {
    const pad = 14;
    const availW = Math.max(320, stageWrap.clientWidth - pad);
    const availH = Math.max(180, stageWrap.clientHeight - pad);
    const scale = Math.min(availW / W, availH / H);
    canvas.style.width = `${Math.floor(W * scale)}px`;
    canvas.style.height = `${Math.floor(H * scale)}px`;
  }

  // Map client pointer coordinates through canvas bounding rectangle to 960x540 logical space
  function mapClientToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H
    };
  }

  function getCanvasPos(evt) {
    return mapClientToCanvas(evt.clientX, evt.clientY);
  }

  // Shared collimator control actions (exact state checks, invalid-action cue, used by keyboard & pointer)
  function triggerInvalidCue(tool, reason) {
    if (tool) {
      tool.invalidCueTimer = 0.38;
      tool.invalidReason = reason;
    }
    playCue('warning');
  }

  function adjustBeamDirection(tool, dir) {
    if (!running || sectorWon || sectorFailed || !tool || (dir !== -1 && dir !== 1)) {
      triggerInvalidCue(tool, 'LOCKED');
      return false;
    }
    tool.angle += dir * ANGLE_STEP;
    firstInteractionDone = true;
    playCue('valid');
    return true;
  }

  function adjustSlitWidth(tool, dir) {
    if (!running || sectorWon || sectorFailed || !tool || (dir !== -1 && dir !== 1)) {
      triggerInvalidCue(tool, 'LOCKED');
      return false;
    }
    if (tool.type !== 'collimator') {
      triggerInvalidCue(tool, 'NO SLIT');
      return false;
    }
    const next = Math.max(MIN_SLIT_WIDTH, Math.min(MAX_SLIT_WIDTH, tool.slitWidth + dir * SLIT_STEP));
    if (next === tool.slitWidth) {
      triggerInvalidCue(tool, dir < 0 ? 'MIN SLIT' : 'MAX SLIT');
      return false;
    }
    tool.slitWidth = next;
    tool.shape.slitWidth = next;
    firstInteractionDone = true;
    playCue('valid');
    return true;
  }

  function getActiveControlTool() {
    if (selectedToolId !== null) {
      const found = tools.find((t) => t.id === selectedToolId);
      if (found) return found;
    }
    return hoveredTool || tools[0] || null;
  }

  function clearHeldInputs() {
    heldKeys.clear();
    dragTarget = null;
    canvas.classList.remove('dragging');
  }

  function findHitTool(pos) {
    for (let i = tools.length - 1; i >= 0; i--) {
      const tool = tools[i];
      const handleDist = tool.type === 'splitter' ? 42 : tool.length * 0.5 + 22;
      const hx = tool.x + Math.cos(tool.angle) * handleDist;
      const hy = tool.y + Math.sin(tool.angle) * handleDist;
      if (Math.hypot(pos.x - hx, pos.y - hy) <= 15) {
        return { tool, mode: 'rotate' };
      }
      if (tool.type === 'collimator') {
        const jawDist = tool.slitWidth * 0.5 + tool.shape.thickness + 1;
        const nx = -Math.sin(tool.angle);
        const ny = Math.cos(tool.angle);
        const topJawDist = Math.hypot(pos.x - (tool.x - nx * jawDist), pos.y - (tool.y - ny * jawDist));
        const botJawDist = Math.hypot(pos.x - (tool.x + nx * jawDist), pos.y - (tool.y + ny * jawDist));
        if (topJawDist <= 11 || botJawDist <= 11) {
          return { tool, mode: 'slit' };
        }
      }
      if (Math.hypot(pos.x - tool.x, pos.y - tool.y) <= 44) {
        return { tool, mode: 'move' };
      }
    }
    return null;
  }

  canvas.addEventListener('mousedown', (evt) => {
    unlockAudio();
    if (!running) return;
    const pos = getCanvasPos(evt);
    const hit = findHitTool(pos);
    selectedToolId = hit ? hit.tool.id : null;
    if (hit) {
      hit.tool.state = 'selected';
      dragTarget = {
        tool: hit.tool,
        mode: hit.mode,
        offsetX: pos.x - hit.tool.x,
        offsetY: pos.y - hit.tool.y
      };
      canvas.classList.add('dragging');
    }
  });

  window.addEventListener('mousemove', (evt) => {
    const pos = getCanvasPos(evt);
    if (dragTarget) {
      firstInteractionDone = true;
      if (dragTarget.mode === 'move') {
        dragTarget.tool.x = Math.max(115, Math.min(W - 115, pos.x - dragTarget.offsetX));
        dragTarget.tool.y = Math.max(46, Math.min(H - 46, pos.y - dragTarget.offsetY));
      } else if (dragTarget.mode === 'slit') {
        const nx = -Math.sin(dragTarget.tool.angle);
        const ny = Math.cos(dragTarget.tool.angle);
        const perpDist = Math.abs((pos.x - dragTarget.tool.x) * nx + (pos.y - dragTarget.tool.y) * ny);
        const nextSlit = Math.max(
          MIN_SLIT_WIDTH,
          Math.min(MAX_SLIT_WIDTH, Math.round(((perpDist - dragTarget.tool.shape.thickness) * 2) / SLIT_STEP) * SLIT_STEP)
        );
        dragTarget.tool.slitWidth = nextSlit;
        dragTarget.tool.shape.slitWidth = nextSlit;
      } else {
        dragTarget.tool.angle = Math.atan2(pos.y - dragTarget.tool.y, pos.x - dragTarget.tool.x);
      }
    } else if (running) {
      const hit = findHitTool(pos);
      hoveredTool = hit ? hit.tool : null;
    }
  });

  window.addEventListener('mouseup', () => {
    dragTarget = null;
    canvas.classList.remove('dragging');
  });

  canvas.addEventListener('wheel', (evt) => {
    unlockAudio();
    if (!running) return;
    const target = hoveredTool || getActiveControlTool();
    if (!target) return;
    evt.preventDefault();
    if (evt.shiftKey) {
      adjustSlitWidth(target, evt.deltaY < 0 ? 1 : -1);
    } else {
      adjustBeamDirection(target, evt.deltaY > 0 ? 1 : -1);
    }
  }, { passive: false });

  window.addEventListener('keydown', (evt) => {
    unlockAudio();
    const key = evt.key;
    if (key.toLowerCase() === 'm') {
      evt.preventDefault();
      toggleMute();
      return;
    }
    if (!running) return;
    if (key === 'Tab') {
      evt.preventDefault();
      if (tools.length === 0) return;
      const curIdx = tools.findIndex((t) => t.id === selectedToolId);
      const nextIdx = (curIdx + 1) % tools.length;
      selectedToolId = tools[nextIdx].id;
      return;
    }

    const lower = key.toLowerCase();
    if (lower === 'r') {
      evt.preventDefault();
      resetSector();
      return;
    }
    if (!['a', 'd', 'w', 's', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(lower)) {
      return;
    }
    evt.preventDefault();
    if (heldKeys.has(lower)) return; // 1 press = 1 discrete action step
    heldKeys.add(lower);

    const target = getActiveControlTool();
    if (!target) return;
    if (selectedToolId === null) selectedToolId = target.id;

    if (lower === 'a' || lower === 'arrowleft') {
      adjustBeamDirection(target, -1);
    } else if (lower === 'd' || lower === 'arrowright') {
      adjustBeamDirection(target, 1);
    } else if (lower === 'w' || lower === 'arrowup') {
      adjustSlitWidth(target, 1);
    } else if (lower === 's' || lower === 'arrowdown') {
      adjustSlitWidth(target, -1);
    }
  });

  window.addEventListener('keyup', (evt) => {
    heldKeys.delete(evt.key.toLowerCase());
  });

  window.addEventListener('blur', clearHeldInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHeldInputs();
  });

  // Button handlers
  startBtn.addEventListener('click', () => {
    unlockAudio();
    running = true;
    startOverlay.classList.add('hidden');
  });

  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      toggleMute();
    });
  }

  resetBtn.addEventListener('click', () => {
    resetSector();
  });

  prevBtn.addEventListener('click', () => {
    loadSector(currentSectorIdx - 1);
  });

  nextBtn.addEventListener('click', () => {
    loadSector(currentSectorIdx + 1);
  });

  replayBtn.addEventListener('click', () => {
    resetSector();
  });

  nextSectorBtn.addEventListener('click', () => {
    loadSector(currentSectorIdx + 1);
  });

  // Single requestAnimationFrame loop
  function frame(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;

    if (running) {
      stepPhysics(dt);
    }
    render();
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', fitCanvasToStage);

  fitCanvasToStage();
  loadSector(0);
  requestAnimationFrame(frame);
})();

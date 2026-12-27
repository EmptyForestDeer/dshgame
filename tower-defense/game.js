/* 星野守卫 · 界面、渲染与交互 */
(function () {
  'use strict';

  const TD = window.TD;
  if (!TD) {
    console.error('logic.js 未加载：无法启动星野守卫');
    return;
  }

  const { WORLD, TOWERS, TOWER_ORDER, TAU } = TD;
  const query = (() => {
    try { return new URLSearchParams(window.location.search); } catch (err) { return null; }
  })();
  const LEVEL = TD.getLevelContext((query && query.get('level')) || TD.DEFAULT_LEVEL_ID);
  const LEVEL_ID = LEVEL.id;
  const MODE = query && query.get('mode') === 'endless' ? 'endless' : 'campaign';
  const ENEMIES = LEVEL.enemies;
  const WAVES = LEVEL.waves;
  const BUILDABLE = LEVEL.buildable;
  const PATH_POINTS = LEVEL.pathPoints;
  const PATH_LENGTH = LEVEL.pathLength;
  const THEME = LEVEL.theme;
  const W = WORLD.width;
  const H = WORLD.height;
  const TILE = WORLD.tile;
  const MAX_LEVEL = TD.MAX_LEVEL;
  const STORAGE_BEST = 'starwatch.best.v2.' + LEVEL_ID;
  const LEGACY_STORAGE_BEST = 'starwatch.best.v1';
  const STORAGE_CLEARED = 'starwatch.cleared.v2.' + LEVEL_ID;
  const STORAGE_ENDLESS_WAVE = 'starwatch.endless.wave.v1.' + LEVEL_ID;
  const STORAGE_ENDLESS_SCORE = 'starwatch.endless.score.v1.' + LEVEL_ID;
  const STORAGE_RUN = 'starwatch.run.v1.' + LEVEL_ID + '.' + MODE;
  const STORAGE_FORMATION = 'starwatch.formation.v1.' + LEVEL_ID + '.' + MODE;
  const RESUME_REQUESTED = !!(query && query.get('resume') === '1');
  const STORAGE_SOUND = 'starwatch.sound.v1';

  const $ = (id) => document.getElementById(id);

  const els = {
    canvas: $('gameCanvas'),
    stageFrame: $('stageFrame'),
    coach: $('coach'),
    coachText: $('coachText'),
    waveBanner: $('waveBanner'),
    toast: $('toast'),
    pauseOverlay: $('pauseOverlay'),
    confirmOverlay: $('confirmOverlay'),
    resultOverlay: $('resultOverlay'),
    resultCard: document.querySelector('#resultOverlay .result-card'),
    resultEmblem: $('resultEmblem'),
    resultEyebrow: $('resultEyebrow'),
    resultTitle: $('resultTitle'),
    resultSub: $('resultSub'),
    resultStats: $('resultStats'),
    pauseBtn: $('pauseBtn'),
    speedBtn: $('speedBtn'),
    soundBtn: $('soundBtn'),
    restartBtn: $('restartBtn'),
    resumeBtn: $('resumeBtn'),
    confirmRestartBtn: $('confirmRestartBtn'),
    cancelRestartBtn: $('cancelRestartBtn'),
    playAgainBtn: $('playAgainBtn'),
    dismissResultBtn: $('dismissResultBtn'),
    towerCards: $('towerCards'),
    inspector: $('inspector'),
    waveName: $('waveName'),
    wavePreview: $('wavePreview'),
    blessingOverlay: $('blessingOverlay'),
    blessingSub: $('blessingSub'),
    blessingChoices: $('blessingChoices'),
    blessingPanel: $('blessingPanel'),
    blessingList: $('blessingList'),
    blessingCount: $('blessingCount'),
    waveProgressFill: $('waveProgressFill'),
    waveProgress: document.querySelector('.wave-progress'),
    waveStatusText: $('waveStatusText'),
    waveCount: $('waveCount'),
    waveBtn: $('waveBtn'),
    statLives: $('statLives'),
    statGold: $('statGold'),
    statWave: $('statWave'),
    statScore: $('statScore'),
    statBest: $('statBest'),
    statWaveTotal: $('statWaveTotal'),
    levelPill: $('levelPill'),
    levelLabel: $('levelLabel'),
    levelDifficulty: $('levelDifficulty'),
    stageTip: $('stageTip'),
    levelsLink: $('levelsLink'),
    resultLevelsLink: $('resultLevelsLink'),
    replayFormationBtn: $('replayFormationBtn'),
    livesHud: document.querySelector('.hud-lives'),
    announcer: $('announcer')
  };

  const canvas = els.canvas;
  const ctx = canvas.getContext('2d');

  /* ------------------------------------------------------------------ */
  /* 状态                                                                */
  /* ------------------------------------------------------------------ */

  const app = {
    engine: new TD.Engine(LEVEL, { mode: MODE }),
    level: LEVEL,
    levelId: LEVEL_ID,
    mode: MODE,
    paused: false,
    speed: 1,
    soundOn: true,
    confirmOpen: false,
    resultShown: false,
    resultDismissed: false,
    newBest: false,
    best: 0,
    endlessRunRecord: false,
    endlessBestWave: 0,
    endlessBestScore: 0,
    autoQueue: null,
    blessingOpen: false,
    lastFrame: performance.now(),
    ui: {
      selectedType: null,
      selectedTowerId: null,
      hover: null
    }
  };

  const view = {
    dpr: 1,
    bg: null,
    time: 0,
    particles: [],
    floaters: [],
    shockwaves: [],
    flash: 0,
    shake: 0,
    toastTimer: 0,
    bannerTimer: 0,
    inspectorSig: null,
    previewKey: null,
    blessingSig: null,
    coachText: null,
    cursor: ''
  };

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------ */
  /* 本机存储                                                            */
  /* ------------------------------------------------------------------ */

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, String(value)); } catch (err) { /* 隐私模式忽略 */ }
  }
  function storageRemove(key) {
    try { window.localStorage.removeItem(key); } catch (err) { /* 隐私模式忽略 */ }
  }

  function loadPreferences() {
    let savedBest = parseInt(storageGet(STORAGE_BEST), 10);
    if ((!Number.isFinite(savedBest) || savedBest <= 0) && LEVEL_ID === TD.DEFAULT_LEVEL_ID) {
      const legacy = parseInt(storageGet(LEGACY_STORAGE_BEST), 10);
      if (Number.isFinite(legacy) && legacy > 0) {
        savedBest = legacy;
        storageSet(STORAGE_BEST, savedBest);
      }
    }
    app.best = Number.isFinite(savedBest) && savedBest > 0 ? savedBest : 0;
    const endlessWave = parseInt(storageGet(STORAGE_ENDLESS_WAVE), 10);
    const endlessScore = parseInt(storageGet(STORAGE_ENDLESS_SCORE), 10);
    app.endlessBestWave = Number.isFinite(endlessWave) && endlessWave > 0 ? endlessWave : 0;
    app.endlessBestScore = Number.isFinite(endlessScore) && endlessScore > 0 ? endlessScore : 0;
    const savedSound = storageGet(STORAGE_SOUND);
    app.soundOn = savedSound !== 'off';
  }

  function updateEndlessRecords(wavesCleared, score) {
    let changedWave = false;
    let changedScore = false;
    if (wavesCleared > app.endlessBestWave) {
      app.endlessBestWave = wavesCleared;
      storageSet(STORAGE_ENDLESS_WAVE, wavesCleared);
      changedWave = true;
    }
    if (score > app.endlessBestScore) {
      app.endlessBestScore = score;
      storageSet(STORAGE_ENDLESS_SCORE, score);
      changedScore = true;
    }
    return { changedWave, changedScore, changed: changedWave || changedScore };
  }

  /* ------------------------------------------------------------------ */
  /* 自动存档与上局布防                                                  */
  /* ------------------------------------------------------------------ */

  function readSavedFormation() {
    const raw = storageGet(STORAGE_FORMATION);
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      const actions = [];
      for (const a of data) {
        if (!a || !Number.isInteger(a.tile) || !LEVEL.isBuildable(a.tile)) continue;
        if (a.kind === 'build') {
          if (!TOWERS[a.type]) continue;
          actions.push({ kind: 'build', type: a.type, tile: a.tile });
        } else if (a.kind === 'upgrade' || a.kind === 'sell') {
          actions.push({ kind: a.kind, tile: a.tile });
        }
      }
      return actions;
    } catch (err) {
      return [];
    }
  }

  function saveFormation() {
    const actions = app.engine.actions;
    if (!actions || actions.length === 0) return;
    storageSet(STORAGE_FORMATION, JSON.stringify(actions));
  }

  function hasSavedFormation() {
    return readSavedFormation().length > 0;
  }

  function saveRun() {
    const e = app.engine;
    if (!e || (e.phase !== 'prep' && e.phase !== 'intermission')) return;
    if (e.wavesCleared === 0 && e.towers.length === 0) {
      storageRemove(STORAGE_RUN);
      return;
    }
    const state = e.exportState();
    if (!state) return;
    storageSet(STORAGE_RUN, JSON.stringify({
      version: 1,
      levelId: LEVEL_ID,
      mode: MODE,
      savedAt: Date.now(),
      state
    }));
  }

  function clearRun() {
    storageRemove(STORAGE_RUN);
  }

  function restoreSavedRun() {
    const raw = storageGet(STORAGE_RUN);
    if (!raw) return false;
    try {
      const payload = JSON.parse(raw);
      if (!payload || payload.levelId !== LEVEL_ID || payload.mode !== MODE || !payload.state) {
        clearRun();
        return false;
      }
      if (!app.engine.importState(payload.state)) {
        clearRun();
        return false;
      }
    } catch (err) {
      clearRun();
      return false;
    }
    app.ui.selectedType = null;
    app.ui.selectedTowerId = null;
    app.ui.hover = null;
    view.inspectorSig = null;
    view.previewKey = null;
    view.blessingSig = null;
    view.coachText = null;
    updateUI(true);
    if (app.engine.pendingBlessing) openBlessingChoice();
    return true;
  }

  function tryAutoActions() {
    const e = app.engine;
    const queue = app.autoQueue;
    if (!queue || queue.length === 0) return false;
    if (e.phase !== 'prep' && e.phase !== 'intermission') return false;
    let acted = false;

    while (queue.length > 0) {
      const a = queue[0];
      let res = null;
      if (a.kind === 'build') {
        const def = TOWERS[a.type];
        if (!def || !LEVEL.isBuildable(a.tile)) { queue.shift(); continue; }
        if (e.towerAtTile(a.tile)) { queue.shift(); continue; }
        if (e.gold < def.cost) break;
        res = e.buildTower(a.type, a.tile);
      } else if (a.kind === 'upgrade') {
        const tower = e.towerAtTile(a.tile);
        if (!tower) { queue.shift(); continue; }
        if (tower.level >= MAX_LEVEL) { queue.shift(); continue; }
        const cost = TD.getUpgradeCost(tower.type, tower.level);
        if (cost == null) { queue.shift(); continue; }
        if (e.gold < cost) break;
        res = e.upgradeTower(tower.id);
      } else if (a.kind === 'sell') {
        const tower = e.towerAtTile(a.tile);
        if (!tower) { queue.shift(); continue; }
        res = e.sellTower(tower.id);
      } else {
        queue.shift();
        continue;
      }
      if (res && res.ok) {
        queue.shift();
        acted = true;
      } else {
        queue.shift();
      }
    }

    if (queue.length === 0) app.autoQueue = null;
    if (acted) {
      processEvents();
      saveFormation();
      saveRun();
      updateUI(true);
    }
    return acted;
  }

  /* ------------------------------------------------------------------ */
  /* 音效：WebAudio 合成，不需要任何音频文件                              */
  /* ------------------------------------------------------------------ */

  const audio = {
    ctx: null,
    enabled: app.soundOn,
    unlocked: false,
    last: Object.create(null),

    unlock() {
      if (!this.ctx) {
        try {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (AC) this.ctx = new AC();
        } catch (err) { this.ctx = null; }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        try { this.ctx.resume(); } catch (err) { /* ignore */ }
      }
      this.unlocked = true;
    },

    tone(freq, duration, opts) {
      if (!this.enabled || !this.unlocked || !this.ctx) return;
      const o = opts || {};
      try {
        const ctx2 = this.ctx;
        const t0 = ctx2.currentTime + (o.delay || 0);
        const osc = ctx2.createOscillator();
        const gain = ctx2.createGain();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(Math.max(20, freq), t0);
        if (o.slideTo) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t0 + duration);
        }
        const vol = o.vol == null ? 0.02 : o.vol;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
        osc.connect(gain);
        gain.connect(ctx2.destination);
        osc.start(t0);
        osc.stop(t0 + duration + 0.04);
      } catch (err) { /* 某些环境禁止音频，忽略 */ }
    },

    play(name) {
      if (!this.enabled || !this.unlocked) return;
      const now = performance.now();
      const gaps = {
        shoot_arrow: 55, shoot_frost: 70, shoot_cannon: 110, shoot_tesla: 90,
        kill: 50, bossKill: 200, leak: 120, deny: 120, click: 45
      };
      const gap = gaps[name] || 0;
      if (gap && now - (this.last[name] || 0) < gap) return;
      this.last[name] = now;

      switch (name) {
        case 'shoot_arrow':
          this.tone(820, 0.045, { type: 'triangle', vol: 0.011, slideTo: 1120 });
          break;
        case 'shoot_frost':
          this.tone(1320, 0.075, { type: 'sine', vol: 0.014, slideTo: 880 });
          break;
        case 'shoot_cannon':
          this.tone(150, 0.15, { type: 'sawtooth', vol: 0.022, slideTo: 50 });
          break;
        case 'shoot_tesla':
          this.tone(980, 0.09, { type: 'square', vol: 0.01, slideTo: 240 });
          this.tone(1600, 0.04, { type: 'triangle', vol: 0.008, delay: 0.02 });
          break;
        case 'kill':
          this.tone(420, 0.075, { type: 'triangle', vol: 0.014, slideTo: 640 });
          break;
        case 'bossKill':
          this.tone(150, 0.45, { type: 'sawtooth', vol: 0.04, slideTo: 40 });
          this.tone(420, 0.3, { type: 'triangle', vol: 0.03, slideTo: 90, delay: 0.06 });
          break;
        case 'leak':
          this.tone(220, 0.26, { type: 'sawtooth', vol: 0.04, slideTo: 72 });
          break;
        case 'build':
          this.tone(330, 0.09, { type: 'triangle', vol: 0.03 });
          this.tone(520, 0.12, { type: 'triangle', vol: 0.025, delay: 0.06 });
          break;
        case 'upgrade':
          this.tone(520, 0.09, { type: 'triangle', vol: 0.025 });
          this.tone(660, 0.09, { type: 'triangle', vol: 0.025, delay: 0.07 });
          this.tone(880, 0.16, { type: 'triangle', vol: 0.028, delay: 0.14 });
          break;
        case 'sell':
          this.tone(560, 0.09, { type: 'triangle', vol: 0.022, slideTo: 320 });
          break;
        case 'waveStart':
          this.tone(280, 0.14, { type: 'triangle', vol: 0.03 });
          this.tone(420, 0.14, { type: 'triangle', vol: 0.03, delay: 0.11 });
          this.tone(560, 0.22, { type: 'triangle', vol: 0.032, delay: 0.22 });
          break;
        case 'waveClear':
          this.tone(480, 0.11, { type: 'triangle', vol: 0.028 });
          this.tone(640, 0.11, { type: 'triangle', vol: 0.028, delay: 0.09 });
          this.tone(820, 0.2, { type: 'triangle', vol: 0.028, delay: 0.18 });
          break;
        case 'victory':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
            this.tone(f, 0.34, { type: 'triangle', vol: 0.032, delay: i * 0.11 });
          });
          break;
        case 'defeat':
          this.tone(300, 0.28, { type: 'sawtooth', vol: 0.03, slideTo: 180 });
          this.tone(220, 0.3, { type: 'sawtooth', vol: 0.028, slideTo: 100, delay: 0.22 });
          this.tone(120, 0.45, { type: 'triangle', vol: 0.03, slideTo: 60, delay: 0.45 });
          break;
        case 'deny':
          this.tone(170, 0.1, { type: 'square', vol: 0.014, slideTo: 130 });
          break;
        case 'click':
          this.tone(620, 0.03, { type: 'triangle', vol: 0.01 });
          break;
        default:
          break;
      }
    }
  };

  /* ------------------------------------------------------------------ */
  /* 画布与背景                                                          */
  /* ------------------------------------------------------------------ */

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function withAlpha(hex, alpha) {
    const c = hexToRgb(hex);
    return `rgba(${c.r},${c.g},${c.b},${alpha})`;
  }

  function radialGlow(c, cx, cy, r, color) {
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.fill();
  }

  function tracePath(c) {
    c.beginPath();
    c.moveTo(PATH_POINTS[0].x, PATH_POINTS[0].y);
    for (let i = 1; i < PATH_POINTS.length; i++) c.lineTo(PATH_POINTS[i].x, PATH_POINTS[i].y);
  }

  function buildBackground(dpr) {
    const theme = THEME;
    const bg = document.createElement('canvas');
    bg.width = Math.round(W * dpr);
    bg.height = Math.round(H * dpr);
    const g = bg.getContext('2d');
    g.scale(dpr, dpr);

    // 底色
    const base = g.createLinearGradient(0, 0, W, H);
    base.addColorStop(0, theme.bg[0]);
    base.addColorStop(0.46, theme.bg[1]);
    base.addColorStop(1, theme.bg[2]);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);

    for (const glow of theme.glows) radialGlow(g, glow[0], glow[1], glow[2], glow[3]);

    let seed = 0x57a7f13d;
    for (let i = 0; i < LEVEL_ID.length; i++) seed = (Math.imul(seed, 31) + LEVEL_ID.charCodeAt(i)) >>> 0;
    const rng = mulberry32(seed);

    // 细碎的微光颗粒
    for (let i = 0; i < 560; i++) {
      const x = rng() * W;
      const y = rng() * H;
      const r = 0.4 + rng() * 1.25;
      g.fillStyle = `${theme.speckle}${(0.015 + rng() * 0.035).toFixed(3)})`;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }

    // 地面苔藓色斑
    for (let i = 0; i < 16; i++) {
      const x = rng() * W;
      const y = rng() * H;
      g.save();
      g.translate(x, y);
      g.rotate(rng() * TAU);
      g.fillStyle = `${theme.moss}${(0.02 + rng() * 0.028).toFixed(3)})`;
      g.beginPath();
      g.ellipse(0, 0, 40 + rng() * 95, 16 + rng() * 40, 0, 0, TAU);
      g.fill();
      g.restore();
    }

    // 不同地图的地表细节
    if (theme.key === 'volcano') {
      for (let i = 0; i < 30; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 44) continue;
        g.save();
        g.strokeStyle = `rgba(255,138,74,${(0.07 + rng() * 0.13).toFixed(3)})`;
        g.shadowColor = 'rgba(255,90,40,0.5)';
        g.shadowBlur = 7;
        g.lineWidth = 1 + rng() * 1.4;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x, y);
        let cx = x, cy = y;
        for (let j = 0; j < 3; j++) {
          cx += (rng() - 0.5) * 24;
          cy += (rng() - 0.3) * 14;
          g.lineTo(cx, cy);
        }
        g.stroke();
        g.restore();
      }
    } else if (theme.key === 'glacier') {
      for (let i = 0; i < 34; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 42) continue;
        g.save();
        g.translate(x, y);
        g.rotate(rng() * Math.PI);
        g.fillStyle = `rgba(175,228,255,${(0.07 + rng() * 0.1).toFixed(3)})`;
        const s = 2 + rng() * 4;
        g.beginPath();
        g.moveTo(0, -s);
        g.lineTo(s * 0.55, 0);
        g.lineTo(0, s);
        g.lineTo(-s * 0.55, 0);
        g.closePath();
        g.fill();
        g.restore();
      }
    } else if (theme.key === 'tide') {
      for (let i = 0; i < 34; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 42) continue;
        g.save();
        g.strokeStyle = `rgba(150,240,255,${(0.05 + rng() * 0.1).toFixed(3)})`;
        g.lineWidth = 1 + rng() * 0.8;
        g.beginPath();
        g.arc(x, y, 2 + rng() * 5, 0, TAU);
        g.stroke();
        g.restore();
      }
      for (let i = 0; i < 14; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 44) continue;
        g.save();
        g.strokeStyle = `rgba(255,222,160,${(0.05 + rng() * 0.07).toFixed(3)})`;
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x - 22, y);
        g.quadraticCurveTo(x - 11, y - 6, x, y);
        g.quadraticCurveTo(x + 11, y + 6, x + 22, y);
        g.stroke();
        g.restore();
      }
    } else if (theme.key === 'moon') {
      for (let i = 0; i < 32; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 42) continue;
        const size = 2 + rng() * 4;
        g.save();
        g.strokeStyle = `rgba(220,195,255,${(0.07 + rng() * 0.11).toFixed(3)})`;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x - size, y);
        g.lineTo(x + size, y);
        g.moveTo(x, y - size);
        g.lineTo(x, y + size);
        g.stroke();
        g.restore();
      }
    } else if (theme.key === 'sky') {
      for (let i = 0; i < 36; i++) {
        const x = rng() * W;
        const y = rng() * H;
        if (LEVEL.distanceToPath(x, y) < 42) continue;
        g.save();
        g.translate(x, y);
        g.rotate(rng() * Math.PI);
        g.fillStyle = `rgba(255,235,180,${(0.07 + rng() * 0.1).toFixed(3)})`;
        const size = 1.5 + rng() * 3;
        g.beginPath();
        g.moveTo(0, -size * 1.8);
        g.lineTo(size * 0.55, 0);
        g.lineTo(0, size * 1.8);
        g.lineTo(-size * 0.55, 0);
        g.closePath();
        g.fill();
        g.restore();
      }
    }

    // 草叶与细枝
    for (let i = 0; i < 170; i++) {
      const x = rng() * W;
      const y = rng() * H;
      if (LEVEL.distanceToPath(x, y) < 38) continue;
      g.strokeStyle = `${theme.grass}${(0.055 + rng() * 0.055).toFixed(3)})`;
      g.lineWidth = 1;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (rng() - 0.5) * 6, y - 4 - rng() * 3, x + (rng() - 0.5) * 9, y - 8 - rng() * 6);
      g.stroke();
    }

    // 道路阴影、边缘与路面
    g.save();
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.shadowColor = 'rgba(0,0,0,0.5)';
    g.shadowBlur = 18;
    g.shadowOffsetY = 8;
    g.lineWidth = 78;
    g.strokeStyle = theme.roadShadow;
    tracePath(g);
    g.stroke();
    g.restore();

    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.lineWidth = 78;
    g.strokeStyle = theme.roadEdge;
    tracePath(g);
    g.stroke();

    g.lineWidth = 70;
    g.strokeStyle = theme.roadOuter;
    tracePath(g);
    g.stroke();

    const roadGrad = g.createLinearGradient(0, 0, W, H);
    roadGrad.addColorStop(0, theme.roadA);
    roadGrad.addColorStop(0.5, theme.roadB);
    roadGrad.addColorStop(1, theme.roadC);
    g.lineWidth = 62;
    g.strokeStyle = roadGrad;
    tracePath(g);
    g.stroke();

    // 路面的小石子
    for (let i = 0; i < 190; i++) {
      const d = rng() * PATH_LENGTH;
      const p = LEVEL.pointAtDistance(d);
      const off = (rng() - 0.5) * 50;
      const nx = Math.cos(p.angle + Math.PI / 2);
      const ny = Math.sin(p.angle + Math.PI / 2);
      const size = 1.1 + rng() * 3;
      g.save();
      g.translate(p.x + nx * off, p.y + ny * off);
      g.rotate(p.angle + rng() * 1.2);
      g.fillStyle = `${theme.stone}${(0.025 + rng() * 0.06).toFixed(3)})`;
      g.beginPath();
      g.ellipse(0, 0, size * 1.6, size, 0, 0, TAU);
      g.fill();
      g.restore();
    }

    // 道路中线与前进箭头
    g.save();
    g.lineCap = 'round';
    g.setLineDash([1.5, 17]);
    g.lineWidth = 2.2;
    g.strokeStyle = theme.dash;
    tracePath(g);
    g.stroke();
    g.restore();

    for (let d = 70; d < PATH_LENGTH - 20; d += 118) {
      const p = LEVEL.pointAtDistance(d);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.angle);
      g.strokeStyle = theme.chevron;
      g.lineWidth = 2.5;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(-5, -7);
      g.lineTo(4, 0);
      g.lineTo(-5, 7);
      g.stroke();
      g.restore();
    }

    // 四周压暗
    const vignette = g.createRadialGradient(W / 2, H / 2, H * 0.38, W / 2, H / 2, H * 0.86);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.36)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, W, H);

    view.bg = bg;
  }

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!view.bg || canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr) || view.dpr !== dpr) {
      view.dpr = dpr;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      buildBackground(dpr);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 塔卡、检查器、波次面板的 HTML 生成                                   */
  /* ------------------------------------------------------------------ */

  const TOWER_ICON = {
    arrow: '#i-arrow', frost: '#i-frost', cannon: '#i-cannon', tesla: '#i-tesla'
  };

  function buildTowerCards() {
    els.towerCards.innerHTML = TOWER_ORDER.map((id) => {
      const def = TOWERS[id];
      return `
        <button class="tower-card" type="button" data-tower="${id}" aria-pressed="false"
          style="--tc:${def.color};--tca:${def.accent}"
          title="${def.name}：${def.description}（快捷键 ${def.hotkey}）"
          aria-label="${def.name}，${def.cost} 星币，${def.title}">
          <span class="tower-card-top">
            <span class="tower-icon" aria-hidden="true"><svg viewBox="0 0 48 48"><use href="${TOWER_ICON[id]}"></use></svg></span>
            <span class="tower-title">
              <span class="tower-name">${def.name}</span>
              <span class="tower-role">${def.title}</span>
            </span>
            <span class="tower-cost"><svg class="icon coin-mini" aria-hidden="true"><use href="#i-coin"></use></svg>${def.cost}</span>
          </span>
          <span class="tower-desc">${def.description}</span>
          <span class="keycap" aria-hidden="true">${def.hotkey}</span>
        </button>`;
    }).join('');
  }

  function statCells(typeId, stats) {
    const rate = (1 / stats.cooldown).toFixed(2) + '/s';
    const fmt = v => String(Math.round(v * 10) / 10);
    const fmtInt = v => String(Math.round(v));
    let label = '特性';
    let value = '单体';
    let tip = '';
    if (typeId === 'frost') {
      label = '减速';
      value = Math.round(stats.slow * 100) + '%';
      tip = `减速 ${Math.round(stats.slow * 100)}%，持续 ${fmt(stats.slowDuration)} 秒`;
    } else if (typeId === 'cannon') {
      label = '溅射';
      value = fmtInt(stats.splash);
      tip = `爆炸半径 ${fmtInt(stats.splash)} 像素`;
    } else if (typeId === 'tesla') {
      label = '连锁';
      value = `${stats.chains} 目标`;
      tip = `最多连锁 ${stats.chains} 个目标`;
    } else {
      label = '特性';
      value = '单体';
      tip = '优先攻击跑在最前面的敌人';
    }
    return [
      { label: '伤害', value: fmt(stats.damage), title: '每次攻击的基础伤害' },
      { label: '射程', value: fmt(stats.range), title: '可攻击范围（像素）' },
      { label: '攻速', value: rate, title: `每 ${fmt(stats.cooldown)} 秒攻击一次` },
      { label, value, title: tip, special: true }
    ];
  }

  function statGridHtml(typeId, stats) {
    return `<div class="stat-grid">${statCells(typeId, stats).map((s) =>
      `<div class="stat${s.special ? ' special' : ''}" title="${s.title}"><span>${s.label}</span><strong>${s.value}</strong></div>`
    ).join('')}</div>`;
  }

  function upgradeDiffText(typeId, cur, next) {
    const parts = [];
    const fmt = v => String(Math.round(v * 10) / 10);
    if (next.damage !== cur.damage) parts.push(`伤害 +${fmt(next.damage - cur.damage)}`);
    if (next.range !== cur.range) parts.push(`射程 +${fmt(next.range - cur.range)}`);
    const rateDelta = 1 / next.cooldown - 1 / cur.cooldown;
    parts.push(`攻速 +${rateDelta.toFixed(2)}/s`);
    if (typeId === 'frost' && next.slow !== cur.slow) {
      parts.push(`减速 ${Math.round(cur.slow * 100)}%→${Math.round(next.slow * 100)}%`);
      if (next.slowDuration !== cur.slowDuration) parts.push(`持续 ${fmt(next.slowDuration)}s`);
      if ((next.splash || 0) !== (cur.splash || 0)) parts.push(`冰爆 ${fmt(cur.splash || 0)}→${fmt(next.splash)}`);
    }
    if (typeId === 'cannon' && next.splash !== cur.splash) parts.push(`溅射 ${fmt(cur.splash)}→${fmt(next.splash)}`);
    if (typeId === 'tesla' && next.chains !== cur.chains) parts.push(`连锁 ${cur.chains}→${next.chains}`);
    return parts.join(' · ');
  }

  function renderInspector(force) {
    const e = app.engine;
    const ui = app.ui;
    const tower = ui.selectedTowerId ? e.towerById(ui.selectedTowerId) : null;
    if (ui.selectedTowerId && !tower) ui.selectedTowerId = null;

    let mode = 'idle';
    let sig = 'idle';
    const blessSig = Object.keys(e.blessings || {}).sort().map(id => id + ':' + e.blessings[id]).join(',');
    if (ui.selectedType) {
      mode = 'build';
      const def = TOWERS[ui.selectedType];
      sig = `build:${ui.selectedType}:${e.gold >= def.cost}:${e.phase === 'victory' || e.phase === 'defeat'}:${blessSig}`;
    } else if (tower) {
      mode = 'tower';
      const nextCost = TD.getUpgradeCost(tower.type, tower.level);
      const afford = nextCost != null && e.gold >= nextCost;
      sig = `tower:${tower.id}:${tower.level}:${afford}:${e.phase === 'victory' || e.phase === 'defeat'}:${blessSig}`;
    }
    if (!force && sig === view.inspectorSig) return;
    view.inspectorSig = sig;

    if (mode === 'build') {
      const id = ui.selectedType;
      const def = TOWERS[id];
      const stats = e.getTowerRuntimeStats(id, 1);
      const afford = e.gold >= def.cost;
      const hint = afford
        ? `<div class="place-hint"><span class="pulse-dot"></span>点击地图上发光的草地格位放置<kbd>Esc</kbd>取消</div>`
        : `<div class="place-hint is-short">星币不足 · 还差 ${def.cost - e.gold} 星币，先击退敌人吧</div>`;
      els.inspector.innerHTML = `
        <div class="panel-head"><h2>建造预览</h2><span>点击草地放置</span></div>
        <div class="detail-title">
          <span class="detail-icon" style="--tc:${def.color}" aria-hidden="true"><svg viewBox="0 0 48 48"><use href="${TOWER_ICON[id]}"></use></svg></span>
          <div><h3>${def.name} <small>Lv.1</small></h3><p class="detail-role">${def.title}</p></div>
          <span class="detail-cost${afford ? '' : ' is-short'}"><svg class="icon coin-mini" aria-hidden="true"><use href="#i-coin"></use></svg>${def.cost}</span>
        </div>
        ${statGridHtml(id, stats)}
        <p class="detail-desc">${def.description}</p>
        ${hint}`;
      return;
    }

    if (mode === 'tower') {
      const def = TOWERS[tower.type];
      const stats = e.getTowerRuntimeStats(tower.type, tower.level);
      const nextCost = TD.getUpgradeCost(tower.type, tower.level);
      const refund = TD.getSellValue(tower.type, tower.level);
      const pips = Array.from({ length: MAX_LEVEL }, (_, i) =>
        `<i class="${i < tower.level ? 'on' : ''}"></i>`).join('');
      const ended = e.phase === 'victory' || e.phase === 'defeat';
      let upgradeHtml = '';
      let note = '';
      if (nextCost == null) {
        note = `<div class="upgrade-note maxed">已升至最高等级 · 守卫之星完全觉醒</div>`;
      } else {
        const next = e.getTowerRuntimeStats(tower.type, tower.level + 1);
        const afford = e.gold >= nextCost;
        note = `<div class="upgrade-note"><b>下一级</b> · ${upgradeDiffText(tower.type, stats, next)}</div>`;
        upgradeHtml = `<button class="btn btn-upgrade${afford && !ended ? '' : ' is-short'}" data-action="upgrade" type="button"
          aria-label="升级至 ${tower.level + 1} 级，需要 ${nextCost} 星币">
          <span class="btn-main">升级至 Lv.${tower.level + 1}</span>
          <span class="btn-cost">${ended ? '对局已结束' : afford ? nextCost + ' 星币' : '星币不足 · ' + nextCost}</span>
        </button>`;
      }
      const sellBtn = `<button class="btn btn-sell" data-action="sell" type="button"
        aria-label="出售${def.name}，返还 ${refund} 星币">
        <span>出售</span><span class="btn-cost">+${refund}</span>
      </button>`;
      els.inspector.innerHTML = `
        <div class="panel-head"><h2>已选防御塔</h2><span>点击可升级 / 出售</span></div>
        <div class="detail-title">
          <span class="detail-icon" style="--tc:${def.color}" aria-hidden="true"><svg viewBox="0 0 48 48"><use href="${TOWER_ICON[tower.type]}"></use></svg></span>
          <div><h3>${def.name} <small>Lv.${tower.level}</small></h3><p class="detail-role">${def.title}</p></div>
          <span class="level-pips" aria-label="等级 ${tower.level} / ${MAX_LEVEL}">${pips}</span>
        </div>
        ${statGridHtml(tower.type, stats)}
        <p class="detail-desc">${def.description}</p>
        ${note}
        <div class="inspector-actions"${nextCost == null ? ' style="grid-template-columns:1fr"' : ''}>
          ${upgradeHtml}${sellBtn}
        </div>`;
      return;
    }

    els.inspector.innerHTML = `
      <div class="panel-head"><h2>作战指南</h2><span>指挥官</span></div>
      <ol class="tip-list">
        <li><span class="tip-num">1</span><div><strong>选择防御塔</strong><p>点击工坊里的塔卡，或按数字键 1–4。</p></div></li>
        <li><span class="tip-num">2</span><div><strong>部署到草地</strong><p>点击地图上发光的草地格位建造；按 Esc 取消。</p></div></li>
        <li><span class="tip-num">3</span><div><strong>升级与出售</strong><p>点击已建成的塔可查看详情，再升级或出售。</p></div></li>
      </ol>
      <div class="combo-note"><b>推荐组合</b>　霜晶塔减速 → 烈焰炮轰炸 → 雷链塔收割</div>`;
  }

  function previewKey() {
    return `${app.engine.waveIndex}:${app.engine.phase === 'victory' ? 'v' : 'n'}`;
  }

  function renderWavePreview(force) {
    const key = previewKey();
    if (!force && key === view.previewKey) return;
    view.previewKey = key;
    const e = app.engine;
    const preview = e.getWavePreview(e.waveIndex);
    const affix = TD.getAffix(e.getWaveAffix(e.waveIndex) || '');
    const affixChip = affix
      ? `<span class="affix-chip" style="--ac:${affix.color}" title="${affix.description}"><i aria-hidden="true">${affix.glyph}</i><b>${affix.name}</b></span>`
      : '';
    els.wavePreview.innerHTML = affixChip + preview.map((item) => {
      const def = ENEMIES[item.type];
      return `<span class="enemy-chip${item.type === 'boss' ? ' is-boss' : ''}" style="--ec:${def.color}" title="${def.name}：${def.description}">
        <i></i>${def.name}<b>×${item.count}</b></span>`;
    }).join('');
  }

  function renderBlessings(force) {
    const e = app.engine;
    const entries = Object.keys(e.blessings || {}).filter(id => e.blessings[id] > 0);
    const sig = entries.map(id => id + ':' + e.blessings[id]).join('|');
    if (!force && sig === view.blessingSig) return;
    view.blessingSig = sig;
    if (els.blessingPanel) els.blessingPanel.hidden = entries.length === 0;
    if (els.blessingCount) els.blessingCount.textContent = entries.length ? `${entries.length} 项` : '';
    if (els.blessingList) {
      els.blessingList.innerHTML = entries.map(id => {
        const b = TD.getBlessing(id);
        if (!b) return '';
        const n = e.blessings[id];
        return `<span class="blessing-chip" style="--bc:${b.color}" title="${b.description}"><i>${b.glyph}</i><span>${b.name}</span>${n > 1 ? `<em>×${n}</em>` : ''}</span>`;
      }).join('');
    }
  }

  function openBlessingChoice() {
    const e = app.engine;
    if (!e.pendingBlessing || e.pendingBlessing.length === 0) return;
    app.blessingOpen = true;
    app.ui.selectedType = null;
    app.ui.selectedTowerId = null;
    app.ui.hover = null;
    const cleared = Math.max(0, e.wavesCleared - WAVES.length);
    if (els.blessingSub) els.blessingSub.textContent = `已通过第 ${cleared} 轮无尽试炼 · 选择一项祝福，继续守住星核`;
    if (els.blessingChoices) {
      els.blessingChoices.innerHTML = e.pendingBlessing.map(id => {
        const b = TD.getBlessing(id);
        if (!b) return '';
        const stacks = e.blessings[id] || 0;
        const levelText = stacks > 0 ? `已选 ${stacks} 层 → ${stacks + 1}` : '新祝福';
        return `<button class="blessing-choice" type="button" data-blessing="${id}" style="--bc:${b.color}" aria-label="${b.name}，${b.description}">
          <span class="blessing-choice-glyph" aria-hidden="true">${b.glyph}</span>
          <span class="blessing-choice-copy">
            <span class="blessing-choice-name">${b.name}<em>${levelText}</em></span>
            <span class="blessing-choice-desc">${b.description}</span>
          </span>
          <span class="blessing-choice-mark" aria-hidden="true">选择</span>
        </button>`;
      }).join('');
    }
    if (els.blessingOverlay) els.blessingOverlay.classList.remove('hidden');
    view.inspectorSig = null;
    updateUI(true);
    setTimeout(() => {
      if (app.blessingOpen && els.blessingChoices) {
        const first = els.blessingChoices.querySelector('button');
        if (first) { try { first.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
      }
    }, 50);
  }

  function pickBlessing(id) {
    const e = app.engine;
    const res = e.chooseBlessing(id);
    if (!res.ok) return false;
    app.blessingOpen = false;
    if (els.blessingOverlay) els.blessingOverlay.classList.add('hidden');
    processEvents();
    view.inspectorSig = null;
    saveRun();
    updateUI(true);
    setTimeout(() => {
      if (!app.blessingOpen && els.waveBtn && !els.waveBtn.disabled) {
        try { els.waveBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    }, 50);
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 界面刷新                                                            */
  /* ------------------------------------------------------------------ */

  function setText(el, value) {
    const v = String(value);
    if (el.textContent !== v) el.textContent = v;
  }

  function updateUI(force) {
    const e = app.engine;
    const ui = app.ui;
    const ended = e.phase === 'victory' || e.phase === 'defeat';

    setText(els.statLives, e.lives);
    setText(els.statGold, e.gold);
    setText(els.statScore, e.score);
    setText(els.statBest, app.mode === 'endless' ? app.endlessBestScore : app.best);
    const maxWaves = e.getMaxWaves();
    const displayWave = app.mode === 'endless'
      ? e.wavesCleared + (e.phase === 'wave' ? 1 : 0)
      : Math.min(maxWaves, e.wavesCleared + (e.phase === 'wave' ? 1 : 0));
    setText(els.statWave, displayWave);
    els.livesHud.classList.toggle('is-low', e.lives <= 5);

    // 塔卡
    for (const btn of els.towerCards.children) {
      const id = btn.dataset.tower;
      if (!id) continue;
      const def = TOWERS[id];
      btn.classList.toggle('selected', ui.selectedType === id);
      btn.classList.toggle('unaffordable', e.gold < def.cost);
      btn.setAttribute('aria-pressed', ui.selectedType === id ? 'true' : 'false');
    }

    // 引导条
    const showCoach = e.towers.length === 0 && e.phase === 'prep' && !app.paused && !app.confirmOpen && !app.resultShown && !app.blessingOpen;
    els.coach.classList.toggle('is-hidden', !showCoach);
    let coachText = '选择右侧的防御塔，再点击发光的草地空位建造';
    if (ui.selectedType) coachText = `已选择 ${TOWERS[ui.selectedType].name} · 点击发光的草地格位放置`;
    if (coachText !== view.coachText) {
      view.coachText = coachText;
      els.coachText.textContent = coachText;
    }

    renderInspector(force);
    renderWavePreview(force);
    renderBlessings(force);

    // 波次面板
    setText(els.waveName, e.phase === 'victory' ? '已击退' : (e.getWaveName(e.waveIndex) || ''));
    const total = e.getWaveTotal(e.waveIndex);
    const events = e.spawnEvents.length || total;
    let pct = 0;
    let waiting = false;
    let status = '';
    let count = '';
    if (e.phase === 'prep') {
      pct = 0;
      status = '准备迎战';
      count = `第 ${e.waveIndex + 1} 波 · ${total} 只`;
    } else if (e.phase === 'wave') {
      const remaining = Math.max(0, (events - e.spawnCursor) + e.enemies.length);
      pct = events ? (1 - remaining / events) * 100 : 0;
      status = '敌潮来袭中';
      count = `剩余 ${remaining} 只`;
    } else if (e.phase === 'intermission') {
      pct = (1 - e.intermissionLeft / e.intermissionTotal) * 100;
      waiting = true;
      status = `下一波 ${Math.max(0, Math.ceil(e.intermissionLeft))} 秒后抵达`;
      count = `第 ${e.waveIndex + 1} 波 · ${total} 只`;
    } else if (e.phase === 'victory') {
      pct = 100;
      status = '星域已守卫';
      count = `全部 ${maxWaves} 波已击退`;
    } else {
      pct = 0;
      status = app.mode === 'endless' ? '试炼结束' : '星核已失守';
      count = app.mode === 'endless'
        ? `共击退 ${e.wavesCleared} 波 · 最佳 ${app.endlessBestWave} 波`
        : `坚守 ${e.wavesCleared} / ${maxWaves} 波`;
    }
    els.waveProgressFill.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
    els.waveProgress.classList.toggle('is-wait', waiting);
    setText(els.waveStatusText, status);
    setText(els.waveCount, count);

    let waveLabel = '';
    let waveDisabled = false;
    let waveActive = false;
    if (e.phase === 'prep') {
      waveLabel = `开始第 ${e.waveIndex + 1} 波`;
    } else if (e.phase === 'wave') {
      waveLabel = `第 ${e.waveIndex + 1} 波进行中…`;
      waveDisabled = true;
      waveActive = true;
    } else if (e.phase === 'intermission') {
      if (e.pendingBlessing) {
        waveLabel = '请先选择一项祝福';
        waveDisabled = true;
      } else {
        waveLabel = `提前召唤 · +${e.getEarlyBonus()} 星币`;
      }
    } else if (e.phase === 'victory') {
      waveLabel = '星域已守卫';
      waveDisabled = true;
    } else {
      waveLabel = app.mode === 'endless' ? '试炼结束' : '星核已失守';
      waveDisabled = true;
    }
    if (els.waveBtn.disabled !== waveDisabled) els.waveBtn.disabled = waveDisabled;
    if (els.waveBtn.textContent !== waveLabel) els.waveBtn.textContent = waveLabel;
    els.waveBtn.classList.toggle('is-active', waveActive);

    // 暂停按钮与覆盖层
    const pauseVisible = app.paused && !app.confirmOpen && !app.resultShown && !ended;
    els.pauseOverlay.classList.toggle('hidden', !pauseVisible);
    els.confirmOverlay.classList.toggle('hidden', !app.confirmOpen);
    els.pauseBtn.classList.toggle('is-paused', app.paused);
    els.pauseBtn.classList.toggle('is-active', app.paused);
    els.pauseBtn.disabled = ended || app.confirmOpen || app.blessingOpen;
    els.pauseBtn.setAttribute('aria-pressed', app.paused ? 'true' : 'false');
    els.pauseBtn.setAttribute('aria-label', app.paused ? '继续游戏' : '暂停游戏');
    els.pauseBtn.title = app.paused ? '继续游戏（空格）' : '暂停（空格）';

    // 倍速与声音按钮
    const speedLabel = app.speed + '×';
    if (els.speedBtn.textContent !== speedLabel) els.speedBtn.textContent = speedLabel;
    els.speedBtn.setAttribute('aria-label', `切换游戏速度，当前 ${app.speed} 倍`);
    els.soundBtn.classList.toggle('is-muted', !app.soundOn);
    els.soundBtn.setAttribute('aria-pressed', app.soundOn ? 'true' : 'false');
    els.soundBtn.setAttribute('aria-label', app.soundOn ? '关闭音效' : '开启音效');

    updateCursor();
  }

  function updateCursor() {
    let cursor = 'default';
    const ui = app.ui;
    const e = app.engine;
    const ended = e.phase === 'victory' || e.phase === 'defeat';
    if (!ended && ui.hover) {
      const hoverTower = e.towerAtPoint(ui.hover.x, ui.hover.y, 30);
      if (hoverTower) {
        cursor = 'pointer';
      } else if (ui.selectedType) {
        const tile = TD.tileIndexFromPoint(ui.hover.x, ui.hover.y);
        if (LEVEL.isBuildable(tile) && !e.towerAtTile(tile)) cursor = 'crosshair';
      }
    }
    if (cursor !== view.cursor) {
      view.cursor = cursor;
      canvas.style.cursor = cursor;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 提示与横幅                                                          */
  /* ------------------------------------------------------------------ */

  function showToast(text, tone, duration) {
    clearTimeout(view.toastTimer);
    els.toast.textContent = text;
    els.toast.dataset.tone = tone || 'info';
    els.toast.classList.add('show');
    view.toastTimer = setTimeout(() => els.toast.classList.remove('show'), duration || 1700);
  }

  function showWaveBanner(title, sub) {
    els.waveBanner.innerHTML = `<strong>${title}</strong><span>${sub}</span>`;
    els.waveBanner.classList.remove('show');
    // 强制重排，确保连续两次横幅也能重新播放动画
    void els.waveBanner.offsetWidth;
    els.waveBanner.classList.add('show');
    clearTimeout(view.bannerTimer);
    view.bannerTimer = setTimeout(() => els.waveBanner.classList.remove('show'), 2400);
  }

  function announce(text) {
    els.announcer.textContent = '';
    setTimeout(() => { els.announcer.textContent = text; }, 30);
  }

  function previewSummary(waveIndex) {
    return app.engine.getWavePreview(waveIndex).map((item) =>
      `${ENEMIES[item.type].name} ×${item.count}`).join(' · ');
  }

  /* ------------------------------------------------------------------ */
  /* 视觉特效                                                            */
  /* ------------------------------------------------------------------ */

  function spawnBurst(x, y, colors, count, speed, life, opts) {
    const palette = Array.isArray(colors) ? colors : [colors];
    const o = opts || {};
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.25 + Math.random() * 0.75);
      const l = life * (0.5 + Math.random() * 0.5);
      view.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (o.up || 0),
        life: l, maxLife: l,
        size: (o.size || 2.4) * (0.5 + Math.random() * 0.8),
        color: palette[Math.floor(Math.random() * palette.length)],
        drag: 2.2,
        gravity: o.gravity || 0,
        shape: Math.random() < 0.25 ? 'diamond' : 'circle'
      });
    }
    if (view.particles.length > 540) view.particles.splice(0, view.particles.length - 540);
  }

  function addShockwave(x, y, opts) {
    const o = opts || {};
    view.shockwaves.push({
      x, y,
      r0: o.r0 || 8,
      maxR: o.maxR || 40,
      life: o.life || 0.4,
      maxLife: o.life || 0.4,
      color: o.color || '#ffffff',
      width: o.width || 2
    });
    if (view.shockwaves.length > 48) view.shockwaves.shift();
  }

  function addFloater(x, y, text, color, size, life) {
    view.floaters.push({
      x, y, text, color,
      size: size || 12,
      life: life || 0.75,
      maxLife: life || 0.75,
      vx: (Math.random() - 0.5) * 14,
      vy: -28 - Math.random() * 12
    });
    if (view.floaters.length > 100) view.floaters.shift();
  }

  const HIT_COLORS = {
    arrow: '#c9fff0', frost: '#bdeeff', cannon: '#ffd08c', tesla: '#e0d2ff', unknown: '#ffffff'
  };

  const DENY_MESSAGES = {
    gold: '星币不足，先击退敌人赚取星币吧',
    occupied: '这里已经有防御塔了',
    invalid: '只能建在发光的草地格位上',
    maxLevel: '这座塔已经升到最高等级了',
    ended: '这一局已经结束，点击右上角重新开始',
    missing: '没有找到这座防御塔',
    phase: '现在还不能开始下一波'
  };

  function handleEvents(events) {
    for (const ev of events) {
      switch (ev.type) {
        case 'build': {
          const def = TOWERS[ev.towerType];
          audio.play('build');
          addShockwave(ev.x, ev.y, { maxR: 44, color: def.color, life: 0.45, width: 2.2 });
          spawnBurst(ev.x, ev.y, [def.color, '#ffffff', def.accent], 12, 95, 0.55, { size: 2.2 });
          addFloater(ev.x, ev.y - 28, `-${ev.cost}`, '#ffd166', 12, 0.75);
          break;
        }
        case 'upgrade': {
          const def = TOWERS[ev.towerType];
          audio.play('upgrade');
          addShockwave(ev.x, ev.y, { maxR: 60, color: '#ffd166', life: 0.55, width: 2.4 });
          addShockwave(ev.x, ev.y, { maxR: 44, color: def.color, life: 0.45, width: 1.8 });
          spawnBurst(ev.x, ev.y, ['#ffd166', def.color, '#ffffff'], 18, 125, 0.7, { size: 2.4 });
          addFloater(ev.x, ev.y - 34, `Lv.${ev.level} 升级！`, '#ffe6a3', 14, 0.95);
          break;
        }
        case 'sell': {
          audio.play('sell');
          addShockwave(ev.x, ev.y, { maxR: 42, color: '#ffd166', life: 0.4, width: 1.8 });
          spawnBurst(ev.x, ev.y, ['#ffd166', '#ffffff', '#ffe6a3'], 12, 100, 0.6, { size: 2.2 });
          addFloater(ev.x, ev.y - 26, `+${ev.refund} 星币`, '#ffd166', 13, 0.9);
          break;
        }
        case 'shoot':
          audio.play('shoot_' + ev.towerType);
          break;
        case 'explosion': {
          const isFrost = ev.source === 'frost';
          const color = isFrost ? '#9fe9ff' : '#ffb15c';
          addShockwave(ev.x, ev.y, { maxR: ev.radius, color, life: 0.36, width: 2.4 });
          spawnBurst(ev.x, ev.y, [color, '#fff2d5', isFrost ? '#ffffff' : '#ff6d3d'],
            isFrost ? 8 : 12, isFrost ? 90 : 150, 0.45, { size: 2.5 });
          if (ev.source === 'cannon') view.shake = Math.max(view.shake, 2.4);
          break;
        }
        case 'hit': {
          const col = HIT_COLORS[ev.source] || '#ffffff';
          addFloater(
            ev.x + (Math.random() - 0.5) * 14,
            ev.y - ev.radius * 0.7 + (Math.random() - 0.5) * 6,
            String(ev.damage), col, ev.source === 'cannon' ? 14 : 12, 0.6
          );
          if (Math.random() < 0.3) spawnBurst(ev.x, ev.y, [col], 1, 55, 0.25, { size: 1.8 });
          break;
        }
        case 'kill': {
          const def = ENEMIES[ev.enemyType];
          audio.play(ev.boss ? 'bossKill' : 'kill');
          spawnBurst(ev.x, ev.y, [def.color, '#ffffff', '#ffd166'], ev.boss ? 36 : 10,
            ev.boss ? 240 : 130, ev.boss ? 0.9 : 0.55, { size: ev.boss ? 3.2 : 2.4 });
          addShockwave(ev.x, ev.y, {
            maxR: ev.boss ? 110 : 30, color: def.color, life: ev.boss ? 0.6 : 0.35, width: ev.boss ? 3 : 1.8
          });
          addFloater(ev.x, ev.y - ev.radius - 8, `+${ev.reward}`, '#ffd166', ev.boss ? 20 : 12, 0.85);
          view.shake = Math.max(view.shake, ev.boss ? 16 : 1.1);
          break;
        }
        case 'leak': {
          const x = Math.min(ev.x, W - 42);
          const y = ev.y;
          audio.play('leak');
          addShockwave(x, y, { maxR: 82, color: '#ff6b7a', life: 0.5, width: 2.8 });
          spawnBurst(x, y, ['#ff6b7a', '#ffb3ba', '#ffffff'], 10, 130, 0.6, { size: 2.4 });
          addFloater(x - 24, y - 26, `-${ev.livesLost} 星核`, '#ff8b98', 16, 1.05);
          view.flash = Math.max(view.flash, ev.livesLost > 1 ? 0.55 : 0.38);
          view.shake = Math.max(view.shake, ev.livesLost > 1 ? 9 : 5);
          break;
        }
        case 'waveStart': {
          audio.play('waveStart');
          const extra = ev.bonus ? ` · 提前召唤 +${ev.bonus} 星币` : '';
          const waveName = app.engine.getWaveName(ev.index) || '';
          const affix = TD.getAffix(app.engine.getWaveAffix(ev.index) || '');
          const affixNote = affix ? `词缀「${affix.name}」· ${affix.description} · ` : '';
          showWaveBanner(`第 ${ev.index + 1} 波 · ${waveName}${affix ? ' · ' + affix.name : ''}`,
            affixNote + previewSummary(ev.index) + extra);
          announce(`第 ${ev.index + 1} 波，${waveName}${affix ? '，词缀 ' + affix.name : ''} 来袭`);
          break;
        }
        case 'waveClear': {
          audio.play('waveClear');
          const endlessNext = app.mode === 'endless' && ev.index === WAVES.length - 1;
          showWaveBanner(`第 ${ev.index + 1} 波已击退`,
            endlessNext ? `战役前哨已清 · 无尽试炼继续 · +${ev.bonus} 星币` : `波次奖励 +${ev.bonus} 星币`);
          announce(`第 ${ev.index + 1} 波已击退，奖励 ${ev.bonus} 星币`);
          if (app.mode === 'endless') {
            const record = updateEndlessRecords(app.engine.wavesCleared, app.engine.score);
            if (record.changed) app.endlessRunRecord = true;
            if (record.changedScore) app.newBest = true;
          }
          saveRun();
          if (app.engine.pendingBlessing) openBlessingChoice();
          break;
        }
        case 'blessingChosen': {
          const blessing = TD.getBlessing(ev.id);
          if (blessing) {
            audio.play('upgrade');
            announce(`获得祝福：${blessing.name}`);
            showToast(`获得祝福：${blessing.name} · ${blessing.description}`, 'info', 2400);
          }
          break;
        }
        case 'victory':
          finishRun('victory', ev);
          break;
        case 'defeat':
          finishRun('defeat', ev);
          break;
        case 'deny':
          audio.play('deny');
          showToast(DENY_MESSAGES[ev.reason] || '无法执行', 'warn');
          break;
        default:
          break;
      }
    }
  }

  function processEvents() {
    handleEvents(app.engine.drainEvents());
  }

  /* ------------------------------------------------------------------ */
  /* 结算                                                                */
  /* ------------------------------------------------------------------ */

  function finishRun(kind, ev) {
    saveFormation();
    clearRun();
    if (app.mode === 'endless') {
      const record = updateEndlessRecords(ev.wavesCleared + 1, ev.score);
      if (record.changed) app.endlessRunRecord = true;
      if (record.changedScore) app.newBest = true;
      audio.play(kind === 'victory' ? 'victory' : 'defeat');
      showResult(kind, ev);
      return;
    }
    const isNewBest = ev.score > app.best;
    if (isNewBest) {
      app.best = ev.score;
      storageSet(STORAGE_BEST, app.best);
    }
    app.newBest = isNewBest;
    if (kind === 'victory') storageSet(STORAGE_CLEARED, '1');
    audio.play(kind === 'victory' ? 'victory' : 'defeat');
    showResult(kind, ev);
  }

  function showResult(kind, ev) {
    app.resultShown = true;
    app.resultDismissed = false;
    app.paused = false;
    const e = app.engine;
    const victory = kind === 'victory';
    els.resultCard.classList.toggle('is-defeat', !victory);
    const canReplay = hasSavedFormation();
    if (els.replayFormationBtn) {
      els.replayFormationBtn.hidden = !canReplay;
      els.replayFormationBtn.disabled = !canReplay;
    }
    if (app.mode === 'endless') {
      els.resultCard.classList.add('is-defeat');
      els.resultEyebrow.textContent = '无尽试炼结束';
      els.resultTitle.textContent = `止步第 ${ev.wavesCleared + 1} 波`;
      els.resultSub.textContent = `你已击退 ${ev.wavesCleared} 波敌潮，击杀 ${ev.totalKills} 只敌人。${app.endlessRunRecord ? ' 刷新了本机无尽纪录！' : ` 本机最佳：第 ${app.endlessBestWave} 波。`}`;
      els.resultStats.innerHTML = `
        <div class="result-stat"><span>击退波次</span><strong>${ev.wavesCleared}</strong></div>
        <div class="result-stat"><span>击杀</span><strong>${ev.totalKills}</strong></div>
        <div class="result-stat"><span>最佳波次</span><strong>${app.endlessBestWave}</strong></div>
        <div class="result-stat is-score${app.newBest ? ' is-new' : ''}"><span>${app.newBest ? '得分 · 新纪录' : '得分'}</span><strong>${ev.score}</strong></div>`;
      els.resultOverlay.classList.remove('hidden');
      setTimeout(() => {
        if (app.resultShown) {
          try { els.playAgainBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
        }
      }, 50);
      announce(`无尽试炼结束，止步第 ${ev.wavesCleared + 1} 波`);
      return;
    }
    els.resultEyebrow.textContent = victory ? '守护成功' : '星核失守';
    els.resultTitle.textContent = victory ? '星野重归宁静' : '夜色吞没了星核';
    els.resultSub.textContent = victory
      ? `「${LEVEL.title}」的 ${WAVES.length} 波敌潮尽数退去，${ev.lives} 枚星核仍然闪耀。${app.newBest ? ' 新的最高分！' : ''}`
      : `你已击退 ${ev.wavesCleared} 波，星核在第 ${Math.min(WAVES.length, e.waveIndex + 1)} 波熄灭。${app.newBest ? '虽然失守，却刷新了最高分。' : '重整防线，再守一次吧。'}`;

    const lives = victory ? ev.lives : e.lives;
    els.resultStats.innerHTML = `
      <div class="result-stat"><span>击退波次</span><strong>${ev.wavesCleared}/${WAVES.length}</strong></div>
      <div class="result-stat"><span>击杀</span><strong>${ev.totalKills}</strong></div>
      <div class="result-stat"><span>剩余星核</span><strong>${lives}</strong></div>
      <div class="result-stat is-score${app.newBest ? ' is-new' : ''}"><span>${app.newBest ? '得分 · 新纪录' : '得分'}</span><strong>${ev.score}</strong></div>`;
    els.resultOverlay.classList.remove('hidden');
    setTimeout(() => {
      if (app.resultShown) {
        try { els.playAgainBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    }, 50);
    announce(victory ? '守护成功，星野重归宁静' : '星核失守，对局结束');
  }

  function dismissResult() {
    if (!app.resultShown) return;
    app.resultShown = false;
    app.resultDismissed = true;
    els.resultOverlay.classList.add('hidden');
    try { document.activeElement && document.activeElement.blur(); } catch (err) { /* ignore */ }
    try { canvas.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    showToast('点击右上角的重新开始按钮，可以再守一局', 'info', 2000);
  }

  /* ------------------------------------------------------------------ */
  /* 游戏操作                                                            */
  /* ------------------------------------------------------------------ */

  function clearSelection() {
    app.ui.selectedType = null;
    app.ui.selectedTowerId = null;
    updateUI(true);
  }

  function selectBuildType(typeId) {
    if (app.confirmOpen || app.blessingOpen) return;
    const e = app.engine;
    if (e.phase === 'victory' || e.phase === 'defeat') {
      showToast(DENY_MESSAGES.ended, 'warn');
      return;
    }
    if (app.ui.selectedType === typeId) {
      app.ui.selectedType = null;
    } else {
      app.ui.selectedType = typeId;
      app.ui.selectedTowerId = null;
      audio.play('click');
    }
    updateUI(true);
  }

  function performUpgrade() {
    if (app.blessingOpen) return;
    const id = app.ui.selectedTowerId;
    if (!id) {
      showToast('先点击一座已建成的防御塔，再升级', 'warn');
      return;
    }
    const res = app.engine.upgradeTower(id);
    processEvents();
    if (res.ok) {
      saveFormation();
      saveRun();
    }
    updateUI(true);
  }

  function performSell() {
    if (app.blessingOpen) return;
    const id = app.ui.selectedTowerId;
    if (!id) {
      showToast('先点击一座已建成的防御塔，再出售', 'warn');
      return;
    }
    const res = app.engine.sellTower(id);
    if (res.ok) app.ui.selectedTowerId = null;
    processEvents();
    if (res.ok) {
      saveFormation();
      saveRun();
    }
    updateUI(true);
  }

  function startNextWave() {
    const e = app.engine;
    if (app.blessingOpen || e.pendingBlessing) return;
    if (e.phase !== 'prep' && e.phase !== 'intermission') return;
    e.startWave();
    processEvents();
    updateUI(true);
  }

  function togglePause(force) {
    if (app.blessingOpen) return;
    const e = app.engine;
    if (e.phase === 'victory' || e.phase === 'defeat' || app.confirmOpen) return;
    app.paused = force == null ? !app.paused : !!force;
    updateUI(true);
    announce(app.paused ? '游戏已暂停' : '游戏继续');
  }

  function cycleSpeed() {
    app.speed = app.speed === 1 ? 2 : app.speed === 2 ? 3 : 1;
    audio.play('click');
    updateUI(true);
  }

  function toggleSound() {
    app.soundOn = !app.soundOn;
    audio.enabled = app.soundOn;
    storageSet(STORAGE_SOUND, app.soundOn ? 'on' : 'off');
    if (app.soundOn) {
      audio.unlock();
      audio.play('click');
    }
    updateUI(true);
  }

  function requestRestart() {
    if (app.blessingOpen) return;
    const e = app.engine;
    if (e.phase === 'victory' || e.phase === 'defeat' || app.resultShown) {
      resetGame({ notify: true, focus: true });
      return;
    }
    if (e.phase === 'prep' && e.towers.length === 0) {
      resetGame({ notify: false, focus: true });
      return;
    }
    app.confirmOpen = true;
    updateUI(true);
    setTimeout(() => {
      if (app.confirmOpen) {
        try { els.cancelRestartBtn.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
    }, 30);
  }

  function cancelRestart() {
    app.confirmOpen = false;
    updateUI(true);
    try { canvas.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }

  function confirmRestart() {
    app.confirmOpen = false;
    resetGame({ notify: true, focus: true });
  }

  function replayFormation() {
    const formation = readSavedFormation();
    if (!formation.length) {
      showToast('还没有可以沿用的布防', 'info', 1800);
      return;
    }
    resetGame({ notify: false, focus: false });
    app.autoQueue = formation;
    tryAutoActions();
    updateUI(true);
    showToast(app.autoQueue ? '已沿用上局布防，接下来会自动按上局顺序补建' : '已沿用上局布防', 'info', 2400);
    try { canvas.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  }

  function resetGame(opts) {
    const o = opts || {};
    clearTimeout(view.toastTimer);
    clearTimeout(view.bannerTimer);
    app.engine.reset();
    app.autoQueue = null;
    app.paused = false;
    app.speed = 1;
    app.confirmOpen = false;
    app.resultShown = false;
    app.resultDismissed = false;
    app.newBest = false;
    app.endlessRunRecord = false;
    app.blessingOpen = false;
    app.ui.selectedType = null;
    app.ui.selectedTowerId = null;
    app.ui.hover = null;

    view.particles = [];
    view.floaters = [];
    view.shockwaves = [];
    view.flash = 0;
    view.shake = 0;
    view.inspectorSig = null;
    view.previewKey = null;
    view.blessingSig = null;
    view.coachText = null;
    els.toast.classList.remove('show');
    els.waveBanner.classList.remove('show');
    els.pauseOverlay.classList.add('hidden');
    els.confirmOverlay.classList.add('hidden');
    els.resultOverlay.classList.add('hidden');
    if (els.blessingOverlay) els.blessingOverlay.classList.add('hidden');
    if (els.blessingChoices) els.blessingChoices.innerHTML = '';
    app.lastFrame = performance.now();
    if (!o.preserveRun) clearRun();

    updateUI(true);
    if (o.notify) showToast('新的防线已就绪，先部署防御塔吧', 'info', 1800);
    if (o.focus) {
      try { canvas.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    }
  }

  /* ------------------------------------------------------------------ */
  /* 输入                                                                */
  /* ------------------------------------------------------------------ */

  function pointerToWorld(ev) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) * (W / rect.width),
      y: (ev.clientY - rect.top) * (H / rect.height)
    };
  }

  function getHoverInfo() {
    const e = app.engine;
    const h = app.ui.hover;
    if (!h) return { tower: null, tile: -1, tileDef: null, valid: false };
    const tower = e.towerAtPoint(h.x, h.y, 30);
    const tile = TD.tileIndexFromPoint(h.x, h.y);
    const tileDef = LEVEL.buildableByIndex[tile] || null;
    return { tower, tile, tileDef, valid: !!tileDef && !e.towerAtTile(tile) };
  }

  function handleCanvasTap(x, y) {
    const e = app.engine;
    const ui = app.ui;
    if (app.confirmOpen || app.blessingOpen) return;
    if (e.phase === 'victory' || e.phase === 'defeat') return;

    const tower = e.towerAtPoint(x, y, 30);
    if (ui.selectedType) {
      if (tower) {
        ui.selectedType = null;
        ui.selectedTowerId = tower.id;
        audio.play('click');
        updateUI(true);
        return;
      }
      const tile = TD.tileIndexFromPoint(x, y);
      if (tile < 0 || !LEVEL.isBuildable(tile)) {
        audio.play('deny');
        showToast(DENY_MESSAGES.invalid, 'warn');
        return;
      }
      const res = e.buildTower(ui.selectedType, tile);
      processEvents();
      if (res.ok) {
        ui.selectedTowerId = null;
        saveFormation();
        saveRun();
      }
      updateUI(true);
      return;
    }

    if (tower) {
      ui.selectedTowerId = ui.selectedTowerId === tower.id ? null : tower.id;
      audio.play('click');
    } else {
      ui.selectedTowerId = null;
    }
    updateUI(true);
  }

  function onKeyDown(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (app.blessingOpen) return;
    const key = ev.key;
    const targetIsButton = ev.target && ev.target.closest && ev.target.closest('button');

    if (key === 'Escape') {
      ev.preventDefault();
      if (app.confirmOpen) {
        cancelRestart();
      } else if (app.resultShown) {
        dismissResult();
      } else if (app.paused) {
        togglePause(false);
      } else if (app.ui.selectedType || app.ui.selectedTowerId) {
        clearSelection();
      }
      return;
    }

    if (app.confirmOpen || app.resultShown) return;
    if (ev.repeat) return;

    if (key === ' ' || key === 'Spacebar') {
      if (targetIsButton) return;
      ev.preventDefault();
      togglePause();
      return;
    }
    if (key === 'Enter') {
      if (targetIsButton) return;
      ev.preventDefault();
      startNextWave();
      return;
    }
    if (key >= '1' && key <= '4' && key.length === 1) {
      ev.preventDefault();
      selectBuildType(TOWER_ORDER[Number(key) - 1]);
      return;
    }
    const lower = key.toLowerCase();
    if (lower === 'u') {
      ev.preventDefault();
      performUpgrade();
    } else if (lower === 'x') {
      ev.preventDefault();
      performSell();
    } else if (lower === 'f') {
      ev.preventDefault();
      cycleSpeed();
    } else if (lower === 'p') {
      ev.preventDefault();
      togglePause();
    }
  }

  function bindEvents() {
    els.towerCards.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-tower]');
      if (!btn) return;
      selectBuildType(btn.dataset.tower);
      btn.blur();
    });

    els.inspector.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'upgrade') performUpgrade();
      else if (btn.dataset.action === 'sell') performSell();
      btn.blur();
    });

    els.waveBtn.addEventListener('click', () => {
      startNextWave();
      els.waveBtn.blur();
    });

    els.pauseBtn.addEventListener('click', () => {
      togglePause();
      els.pauseBtn.blur();
    });
    els.speedBtn.addEventListener('click', () => {
      cycleSpeed();
      els.speedBtn.blur();
    });
    els.soundBtn.addEventListener('click', () => {
      toggleSound();
      els.soundBtn.blur();
    });
    els.restartBtn.addEventListener('click', () => {
      requestRestart();
      els.restartBtn.blur();
    });
    els.resumeBtn.addEventListener('click', () => {
      togglePause(false);
      els.resumeBtn.blur();
    });
    els.confirmRestartBtn.addEventListener('click', () => {
      confirmRestart();
    });
    els.cancelRestartBtn.addEventListener('click', () => {
      cancelRestart();
      els.cancelRestartBtn.blur();
    });
    els.playAgainBtn.addEventListener('click', () => {
      resetGame({ notify: true, focus: true });
    });
    els.replayFormationBtn.addEventListener('click', () => {
      replayFormation();
      els.replayFormationBtn.blur();
    });
    els.dismissResultBtn.addEventListener('click', () => {
      dismissResult();
    });
    if (els.blessingChoices) {
      els.blessingChoices.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-blessing]');
        if (!btn) return;
        pickBlessing(btn.dataset.blessing);
      });
    }

    canvas.addEventListener('pointermove', (ev) => {
      app.ui.hover = pointerToWorld(ev);
      updateCursor();
    });
    canvas.addEventListener('pointerleave', () => {
      app.ui.hover = null;
      updateCursor();
    });
    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      audio.unlock();
      const p = pointerToWorld(ev);
      app.ui.hover = p;
      try { canvas.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      handleCanvasTap(p.x, p.y);
    });
    canvas.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (app.ui.selectedType || app.ui.selectedTowerId) clearSelection();
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('pointerdown', () => audio.unlock(), { capture: true, once: true });
    window.addEventListener('keydown', () => audio.unlock(), { capture: true, once: true });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !app.paused && !app.confirmOpen && !app.resultShown && !app.blessingOpen) {
        const e = app.engine;
        if (e.phase === 'wave' || e.phase === 'intermission') togglePause(true);
      }
      if (document.hidden) saveRun();
    });
    window.addEventListener('pagehide', () => saveRun());
  }

  /* ------------------------------------------------------------------ */
  /* 渲染                                                                */
  /* ------------------------------------------------------------------ */

  const FIREFLIES = (() => {
    let seed = 0xbeefcafe;
    for (let i = 0; i < LEVEL_ID.length; i++) seed = (Math.imul(seed, 31) + LEVEL_ID.charCodeAt(i)) >>> 0;
    const rng = mulberry32(seed);
    return Array.from({ length: 26 }, (_, i) => ({
      x: 24 + rng() * (W - 48),
      y: 24 + rng() * (H - 48),
      amp: 8 + rng() * 18,
      phase: rng() * TAU,
      speed: 0.25 + rng() * 0.45,
      r: 0.8 + rng() * 1.4,
      color: THEME.ambient[i % THEME.ambient.length]
    }));
  })();

  function drawAmbient(c, t) {
    for (const f of FIREFLIES) {
      const x = f.x + Math.sin(t * f.speed + f.phase) * f.amp;
      const y = f.y + Math.cos(t * f.speed * 0.8 + f.phase * 1.7) * f.amp * 0.6;
      const a = 0.18 + 0.42 * (0.5 + 0.5 * Math.sin(t * f.speed * 1.8 + f.phase));
      c.save();
      c.globalAlpha = a;
      c.fillStyle = f.color;
      c.shadowColor = f.color;
      c.shadowBlur = 8;
      c.beginPath();
      c.arc(x, y, f.r, 0, TAU);
      c.fill();
      c.restore();
    }
  }

  function drawStartPortal(c, t) {
    const x = LEVEL.start.x, y = LEVEL.start.y;
    c.save();
    radialGlow(c, x, y, 48, THEME.portalGlow);
    c.translate(x, y);
    c.strokeStyle = THEME.portalStroke;
    c.lineWidth = 2;
    c.setLineDash([5, 8]);
    c.lineDashOffset = t * 16;
    c.beginPath();
    c.arc(0, 0, 27, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = THEME.portalFill;
    c.beginPath();
    c.ellipse(0, 0, 15, 24, 0, 0, TAU);
    c.fill();
    c.restore();
  }

  function drawExitCore(c, t) {
    const x = LEVEL.core.x, y = LEVEL.core.y;
    const coreColor = THEME.coreColor;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    c.save();
    const glow = c.createRadialGradient(x, y, 2, x, y, 58 + pulse * 9);
    glow.addColorStop(0, withAlpha(coreColor, 0.42));
    glow.addColorStop(0.4, withAlpha(coreColor, 0.15));
    glow.addColorStop(1, withAlpha(coreColor, 0));
    c.fillStyle = glow;
    c.beginPath();
    c.arc(x, y, 68 + pulse * 8, 0, TAU);
    c.fill();

    c.strokeStyle = withAlpha(coreColor, 0.42 + 0.25 * pulse);
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(x, y, 24 + pulse * 2, 0, TAU);
    c.stroke();
    c.strokeStyle = withAlpha(coreColor, 0.2);
    c.beginPath();
    c.arc(x, y, 30 + pulse * 3, 0, TAU);
    c.stroke();

    c.translate(x, y);
    c.rotate(t * 0.25);
    c.shadowColor = coreColor;
    c.shadowBlur = 16;
    c.fillStyle = coreColor;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 6 : 17 + pulse * 1.5;
      const a = i * Math.PI / 4;
      if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
    c.restore();

    c.save();
    c.font = '600 10px "Segoe UI", "Microsoft YaHei UI", sans-serif';
    c.textAlign = 'center';
    c.fillStyle = THEME.coreLabel;
    c.fillText('星 核', x, y - 39);
    c.restore();
  }

  function drawPads(c, t) {
    const e = app.engine;
    const buildMode = !!app.ui.selectedType;
    const hover = app.ui.hover;
    const hoverTile = hover ? TD.tileIndexFromPoint(hover.x, hover.y) : -1;
    const occupied = new Set(e.towers.map(tw => tw.tileIndex));

    for (const tile of BUILDABLE) {
      if (occupied.has(tile.index)) continue;
      const isHover = tile.index === hoverTile;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.8 + tile.index * 0.37);
      const accent = THEME.accent;
      c.save();
      if (buildMode) {
        roundRectPath(c, tile.x - 30, tile.y - 30, 60, 60, 13);
        c.fillStyle = isHover ? withAlpha(accent, 0.16) : withAlpha(accent, 0.035 + 0.022 * pulse);
        c.fill();
        c.strokeStyle = isHover ? withAlpha(accent, 0.92) : withAlpha(accent, 0.22 + 0.1 * pulse);
        c.lineWidth = isHover ? 1.8 : 1;
        c.stroke();
        c.strokeStyle = isHover ? withAlpha(accent, 0.95) : withAlpha(accent, 0.22 + 0.12 * pulse);
        c.lineWidth = 1.4;
        const s = isHover ? 7 : 5;
        c.beginPath();
        c.moveTo(tile.x - s, tile.y);
        c.lineTo(tile.x + s, tile.y);
        c.moveTo(tile.x, tile.y - s);
        c.lineTo(tile.x, tile.y + s);
        c.stroke();
      } else {
        roundRectPath(c, tile.x - 30, tile.y - 30, 60, 60, 13);
        c.fillStyle = withAlpha(accent, 0.036);
        c.fill();
        c.strokeStyle = withAlpha(accent, 0.1);
        c.lineWidth = 1;
        c.stroke();
        c.fillStyle = withAlpha(accent, 0.17);
        c.beginPath();
        c.arc(tile.x, tile.y, 1.3, 0, TAU);
        c.fill();
      }
      c.restore();
    }
  }

  function drawRange(c, x, y, range, color, t, strength) {
    const alpha = strength == null ? 1 : strength;
    c.save();
    c.beginPath();
    c.arc(x, y, range, 0, TAU);
    const grad = c.createRadialGradient(x, y, range * 0.3, x, y, range);
    grad.addColorStop(0, withAlpha(color, 0));
    grad.addColorStop(0.72, withAlpha(color, 0.035 * alpha));
    grad.addColorStop(1, withAlpha(color, 0.12 * alpha));
    c.fillStyle = grad;
    c.fill();
    c.setLineDash([7, 8]);
    c.lineDashOffset = -t * 16;
    c.strokeStyle = withAlpha(color, 0.7 * alpha);
    c.lineWidth = 1.4;
    c.stroke();
    c.restore();
  }

  function drawRangePreviews(c, t) {
    const e = app.engine;
    const ui = app.ui;
    const hover = getHoverInfo();

    if (ui.selectedType) {
      if (hover.valid) {
        const def = TOWERS[ui.selectedType];
        const stats = e.getTowerRuntimeStats(ui.selectedType, 1);
        const afford = e.gold >= def.cost;
        drawRange(c, hover.tileDef.x, hover.tileDef.y, stats.range, afford ? def.color : '#ff6b7a', t, 1);
      } else if (hover.tower) {
        const def = TOWERS[hover.tower.type];
        const stats = e.getTowerRuntimeStats(hover.tower.type, hover.tower.level);
        drawRange(c, hover.tower.x, hover.tower.y, stats.range, def.color, t, 0.35);
      }
    } else if (ui.selectedTowerId) {
      const tower = e.towerById(ui.selectedTowerId);
      if (tower) {
        const def = TOWERS[tower.type];
        const stats = e.getTowerRuntimeStats(tower.type, tower.level);
        drawRange(c, tower.x, tower.y, stats.range, def.color, t, 1);
      }
    } else if (hover.tower) {
      const def = TOWERS[hover.tower.type];
      const stats = e.getTowerRuntimeStats(hover.tower.type, hover.tower.level);
      drawRange(c, hover.tower.x, hover.tower.y, stats.range, def.color, t, 0.35);
    }
  }

  function drawTowerShape(c, tower, t, ghost) {
    const def = TOWERS[tower.type];
    const level = tower.level || 1;
    const angle = tower.angle == null ? -Math.PI / 2 : tower.angle;
    c.save();
    c.translate(tower.x, tower.y);
    if (ghost) c.globalAlpha = 0.58;

    // 阴影
    c.fillStyle = 'rgba(0,0,0,0.34)';
    c.beginPath();
    c.ellipse(0, 15, 25, 11, 0, 0, TAU);
    c.fill();

    // 底座
    if (level >= 3 && !ghost) {
      c.shadowColor = def.color;
      c.shadowBlur = 14;
    }
    c.beginPath();
    c.arc(0, 0, 25, 0, TAU);
    c.fillStyle = '#0c202b';
    c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 2;
    c.strokeStyle = withAlpha(def.color, 0.8);
    c.stroke();

    const baseGrad = c.createRadialGradient(-7, -9, 2, 0, 0, 23);
    baseGrad.addColorStop(0, 'rgba(255,255,255,0.14)');
    baseGrad.addColorStop(0.55, 'rgba(30,66,76,0.35)');
    baseGrad.addColorStop(1, 'rgba(3,12,18,0.25)');
    c.fillStyle = baseGrad;
    c.beginPath();
    c.arc(0, 0, 21.5, 0, TAU);
    c.fill();
    c.strokeStyle = withAlpha(def.color, 0.18);
    c.lineWidth = 1;
    c.beginPath();
    c.arc(0, 0, 19, 0, TAU);
    c.stroke();

    if (tower.type === 'arrow') {
      c.save();
      c.rotate(angle);
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(201,255,240,0.9)';
      c.lineWidth = 2.3;
      c.beginPath();
      c.arc(9, 0, 15, -1.02, 1.02);
      c.stroke();
      c.strokeStyle = 'rgba(201,255,240,0.42)';
      c.lineWidth = 1.2;
      const ax = 9 + 15 * Math.cos(1.02);
      const ay = 15 * Math.sin(1.02);
      c.beginPath();
      c.moveTo(ax, -ay);
      c.lineTo(-8, 0);
      c.lineTo(ax, ay);
      c.stroke();
      c.strokeStyle = '#f2fffb';
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(-12, 0);
      c.lineTo(26, 0);
      c.stroke();
      c.fillStyle = '#d6fff0';
      c.beginPath();
      c.moveTo(33, 0);
      c.lineTo(24, -5.2);
      c.lineTo(24, 5.2);
      c.closePath();
      c.fill();
      c.restore();
      c.fillStyle = '#12323c';
      c.beginPath();
      c.arc(0, 0, 6.5, 0, TAU);
      c.fill();
      c.strokeStyle = withAlpha(def.color, 0.9);
      c.lineWidth = 1.5;
      c.stroke();
      c.fillStyle = def.accent;
      c.beginPath();
      c.arc(0, 0, 2.3, 0, TAU);
      c.fill();
    } else if (tower.type === 'frost') {
      c.save();
      c.rotate(t * 0.4 + (tower.id || 0) * 0.8);
      c.translate(0, -8);
      c.strokeStyle = 'rgba(214,248,255,0.95)';
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.shadowColor = 'rgba(103,215,255,0.8)';
      c.shadowBlur = level >= 3 ? 12 : 6;
      for (let i = 0; i < 6; i++) {
        c.save();
        c.rotate(i * Math.PI / 3);
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(0, -15);
        c.moveTo(0, -9);
        c.lineTo(-4, -12.5);
        c.moveTo(0, -9);
        c.lineTo(4, -12.5);
        c.stroke();
        c.restore();
      }
      c.shadowBlur = 0;
      c.fillStyle = '#dffaff';
      c.beginPath();
      c.moveTo(0, -5.5);
      c.lineTo(4.5, 0);
      c.lineTo(0, 5.5);
      c.lineTo(-4.5, 0);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(103,215,255,0.8)';
      c.lineWidth = 1;
      c.stroke();
      c.restore();
    } else if (tower.type === 'cannon') {
      c.save();
      c.rotate(angle);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      roundRectPath(c, 1, 4, 27, 15, 6);
      c.fill();
      const g = c.createLinearGradient(0, -8, 0, 8);
      g.addColorStop(0, '#ffdca9');
      g.addColorStop(0.45, '#ff9d5c');
      g.addColorStop(1, '#a53b26');
      c.fillStyle = g;
      roundRectPath(c, 0, -8.5, 27, 17, 7);
      c.fill();
      c.strokeStyle = 'rgba(255,224,184,0.6)';
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = '#ffd08c';
      c.beginPath();
      c.ellipse(27, 0, 3.5, 7.8, 0, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(105,38,25,0.8)';
      c.lineWidth = 1;
      c.stroke();
      c.restore();
      c.beginPath();
      c.arc(0, 0, 10.5, 0, TAU);
      c.fillStyle = '#3d221d';
      c.fill();
      c.strokeStyle = 'rgba(255,157,92,0.75)';
      c.lineWidth = 1.5;
      c.stroke();
      c.fillStyle = '#ffcb80';
      c.beginPath();
      c.arc(-2, -2.5, 3.8, 0, TAU);
      c.fill();
    } else if (tower.type === 'tesla') {
      c.strokeStyle = 'rgba(196,174,255,0.55)';
      c.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        c.beginPath();
        c.ellipse(0, -3 - i * 5.2, 15 - i * 2.8, 4.8 - i * 0.7, 0, 0, TAU);
        c.stroke();
      }
      const oy = -24 + Math.sin(t * 3 + (tower.id || 0)) * 1.4;
      const og = c.createRadialGradient(-2, oy - 2, 1, 0, oy, 8);
      og.addColorStop(0, '#ffffff');
      og.addColorStop(0.4, '#d9c4ff');
      og.addColorStop(1, 'rgba(130,86,255,0.15)');
      c.save();
      c.shadowColor = 'rgba(180,149,255,0.9)';
      c.shadowBlur = level >= 3 ? 18 : 12;
      c.fillStyle = og;
      c.beginPath();
      c.arc(0, oy, 6.4, 0, TAU);
      c.fill();
      c.restore();
      c.strokeStyle = 'rgba(222,207,255,0.5)';
      c.lineWidth = 1;
      for (let k = 0; k < 2; k++) {
        const a = t * 2.3 + k * 2.6 + (tower.id || 0);
        let px = Math.cos(a) * 7;
        let py = oy + Math.sin(a) * 7;
        c.beginPath();
        c.moveTo(px, py);
        for (let j = 1; j <= 3; j++) {
          px += Math.cos(a + Math.sin(j * 1.7 + a * 1.3) * 1.1) * 4.5;
          py += Math.sin(a + Math.cos(j * 1.3 + a) * 1.1) * 4.5;
          c.lineTo(px, py);
        }
        c.stroke();
      }
    }

    // 等级圆点
    for (let i = 0; i < MAX_LEVEL; i++) {
      const on = i < level;
      if (on) {
        c.fillStyle = '#ffd166';
        c.shadowColor = 'rgba(255,209,102,0.8)';
        c.shadowBlur = 5;
      } else {
        c.fillStyle = 'rgba(255,255,255,0.13)';
        c.shadowBlur = 0;
      }
      c.beginPath();
      c.arc((i - (level - 1) / 2) * 7, 20, 2.1, 0, TAU);
      c.fill();
    }
    c.shadowBlur = 0;
    c.restore();
  }

  function drawTowers(c, t) {
    const towers = app.engine.towers.slice().sort((a, b) => a.y - b.y);
    for (const tower of towers) drawTowerShape(c, tower, t, false);
  }

  function drawWisp(c, e, r) {
    const grad = c.createRadialGradient(-r * 0.35, -r * 0.5, 1, 0, 0, r * 1.5);
    grad.addColorStop(0, '#e2d1ff');
    grad.addColorStop(0.45, '#a47cff');
    grad.addColorStop(1, '#5a34b8');
    c.fillStyle = grad;
    c.shadowColor = 'rgba(164,124,255,0.65)';
    c.shadowBlur = 12;
    c.beginPath();
    c.arc(0, -r * 0.15, r, Math.PI, 0, false);
    c.lineTo(r, r * 0.45);
    c.quadraticCurveTo(r * 0.62, r * 0.95, r * 0.28, r * 0.55);
    c.quadraticCurveTo(0, r * 1.05, -r * 0.28, r * 0.55);
    c.quadraticCurveTo(-r * 0.62, r * 0.95, -r, r * 0.45);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(221,202,255,0.45)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#fff6da';
    c.shadowColor = '#fff0b0';
    c.shadowBlur = 7;
    c.beginPath();
    c.ellipse(-r * 0.35, -r * 0.1, 2.2, 3, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.ellipse(r * 0.35, -r * 0.1, 2.2, 3, 0, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
  }

  function drawRunner(c, enemy, r) {
    c.save();
    c.rotate(enemy.angle || 0);
    c.strokeStyle = 'rgba(255,160,160,0.32)';
    c.lineWidth = 1.6;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-r * 0.7, -r * 0.45);
    c.lineTo(-r * 1.7, -r * 0.65);
    c.moveTo(-r * 0.7, r * 0.45);
    c.lineTo(-r * 1.7, r * 0.65);
    c.stroke();
    const grad = c.createLinearGradient(-r, 0, r * 1.4, 0);
    grad.addColorStop(0, '#a52a46');
    grad.addColorStop(0.55, '#ff6f85');
    grad.addColorStop(1, '#ffc3ae');
    c.fillStyle = grad;
    c.shadowColor = 'rgba(255,111,133,0.7)';
    c.shadowBlur = 10;
    c.beginPath();
    c.moveTo(r * 1.35, 0);
    c.quadraticCurveTo(r * 0.2, -r * 0.95, -r * 0.9, -r * 0.65);
    c.lineTo(-r * 0.5, 0);
    c.lineTo(-r * 0.9, r * 0.65);
    c.quadraticCurveTo(r * 0.2, r * 0.95, r * 1.35, 0);
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,215,200,0.55)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#fff2df';
    c.beginPath();
    c.arc(r * 0.45, -r * 0.12, r * 0.17, 0, TAU);
    c.fill();
    c.restore();
  }

  function drawBrute(c, enemy, r, t) {
    c.save();
    c.rotate(Math.sin(t * 2 + enemy.id) * 0.05);
    const grad = c.createLinearGradient(-r, -r, r, r);
    grad.addColorStop(0, '#e4c391');
    grad.addColorStop(0.45, '#b78c5f');
    grad.addColorStop(1, '#6f4c34');
    c.fillStyle = grad;
    c.strokeStyle = 'rgba(255,224,178,0.35)';
    c.lineWidth = 1.4;
    c.shadowColor = 'rgba(0,0,0,0.4)';
    c.shadowBlur = 8;
    const pts = [
      [0, -1.05], [0.8, -0.62], [1.02, 0.1], [0.62, 0.82],
      [-0.05, 1.05], [-0.76, 0.66], [-1.02, -0.02], [-0.58, -0.78]
    ];
    c.beginPath();
    pts.forEach(([px, py], i) => {
      if (i === 0) c.moveTo(px * r, py * r);
      else c.lineTo(px * r, py * r);
    });
    c.closePath();
    c.fill();
    c.stroke();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(69,43,27,0.35)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(-r * 0.2, -r * 0.8);
    c.lineTo(-r * 0.02, -r * 0.05);
    c.lineTo(-r * 0.6, r * 0.55);
    c.moveTo(-r * 0.02, -r * 0.05);
    c.lineTo(r * 0.65, r * 0.25);
    c.stroke();
    c.fillStyle = '#ffe7a3';
    c.shadowColor = '#ffbb55';
    c.shadowBlur = 8;
    c.beginPath();
    c.arc(-r * 0.33, -r * 0.15, r * 0.12, 0, TAU);
    c.fill();
    c.beginPath();
    c.arc(r * 0.33, -r * 0.15, r * 0.12, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
    c.restore();
  }

  function drawShield(c, r) {
    c.save();
    const grad = c.createLinearGradient(-r, -r, r, r);
    grad.addColorStop(0, '#c8f6ff');
    grad.addColorStop(0.4, '#58c9ee');
    grad.addColorStop(1, '#1c5f80');
    c.fillStyle = grad;
    c.shadowColor = 'rgba(103,215,255,0.6)';
    c.shadowBlur = 12;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 3;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(210,248,255,0.75)';
    c.lineWidth = 1.5;
    c.stroke();
    c.strokeStyle = 'rgba(237,252,255,0.6)';
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(0, -r * 0.5);
    c.lineTo(r * 0.42, 0);
    c.lineTo(0, r * 0.5);
    c.lineTo(-r * 0.42, 0);
    c.closePath();
    c.stroke();
    c.fillStyle = 'rgba(225,251,255,0.75)';
    c.beginPath();
    c.arc(-r * 0.15, -r * 0.12, r * 0.12, 0, TAU);
    c.fill();
    c.restore();
  }

  function drawBoss(c, r, t) {
    const aura = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2);
    aura.addColorStop(0, 'rgba(255,93,118,0.22)');
    aura.addColorStop(1, 'rgba(255,93,118,0)');
    c.fillStyle = aura;
    c.beginPath();
    c.arc(0, 0, r * 2.1, 0, TAU);
    c.fill();

    c.save();
    c.rotate(t * 0.35);
    for (let i = 0; i < 8; i++) {
      c.rotate(TAU / 8);
      c.fillStyle = i % 2 ? 'rgba(94,21,45,0.9)' : 'rgba(58,14,32,0.9)';
      c.strokeStyle = 'rgba(255,120,140,0.25)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(r * 0.82, -r * 0.25);
      c.lineTo(r * (i % 2 ? 1.5 : 1.35), 0);
      c.lineTo(r * 0.82, r * 0.25);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.restore();

    const grad = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    grad.addColorStop(0, '#ffb2c1');
    grad.addColorStop(0.35, '#c33a5b');
    grad.addColorStop(0.75, '#5a1230');
    grad.addColorStop(1, '#1d0814');
    c.fillStyle = grad;
    c.shadowColor = 'rgba(255,80,110,0.7)';
    c.shadowBlur = 22;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(255,142,160,0.55)';
    c.lineWidth = 1.6;
    c.stroke();

    c.strokeStyle = '#ffb0ba';
    c.lineWidth = 2.5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-r * 0.55, -r * 0.72);
    c.quadraticCurveTo(-r * 0.95, -r * 1.2, -r * 0.75, -r * 1.42);
    c.moveTo(r * 0.55, -r * 0.72);
    c.quadraticCurveTo(r * 0.95, -r * 1.2, r * 0.75, -r * 1.42);
    c.stroke();

    c.fillStyle = '#fff0c9';
    c.shadowColor = '#ffdc8e';
    c.shadowBlur = 12;
    c.beginPath();
    c.ellipse(-r * 0.36, -r * 0.15, r * 0.13, r * 0.2, -0.25, 0, TAU);
    c.fill();
    c.beginPath();
    c.ellipse(r * 0.36, -r * 0.15, r * 0.13, r * 0.2, 0.25, 0, TAU);
    c.fill();
    c.beginPath();
    c.ellipse(0, -r * 0.38, r * 0.08, r * 0.12, 0, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = 'rgba(20,4,10,0.6)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(0, r * 0.25, r * 0.32, 0.2, Math.PI - 0.2);
    c.stroke();
  }

  function drawEnemyHealthBar(c, enemy) {
    if (!(enemy.hp < enemy.maxHp || enemy.boss)) return;
    const w = enemy.boss ? 86 : Math.max(26, enemy.radius * 2.2);
    const h = enemy.boss ? 6 : 4;
    const x = enemy.x - w / 2;
    const y = enemy.y - enemy.radius - (enemy.boss ? 22 : 11);
    c.save();
    roundRectPath(c, x - 1, y - 1, w + 2, h + 2, (h + 2) / 2);
    c.fillStyle = 'rgba(3,10,14,0.78)';
    c.fill();
    const ratio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
    const fillW = Math.max(0, w * ratio);
    if (fillW > 0.5) {
      roundRectPath(c, x, y, fillW, h, h / 2);
      c.fillStyle = ratio > 0.5 ? '#69e3b4' : ratio > 0.25 ? '#ffd166' : '#ff6b7a';
      c.fill();
    }
    c.restore();
  }

  function drawEnemies(c, t) {
    const enemies = app.engine.enemies.slice().sort((a, b) => a.y - b.y);
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const r = enemy.radius;
      const bob = Math.sin(t * 5 + enemy.id * 1.7) * (enemy.boss ? 2 : 1.2);
      const slowed = app.engine.time < enemy.slowUntil;

      c.save();
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.beginPath();
      c.ellipse(enemy.x, enemy.y + r * 0.8, r * 0.95, r * 0.38, 0, 0, TAU);
      c.fill();
      c.restore();

      c.save();
      c.translate(enemy.x, enemy.y + bob);
      if (slowed) {
        c.save();
        c.globalAlpha = 0.55;
        c.fillStyle = 'rgba(105,217,255,0.12)';
        c.beginPath();
        c.arc(0, 0, r + 6, 0, TAU);
        c.fill();
        c.strokeStyle = 'rgba(125,226,255,0.45)';
        c.lineWidth = 1.2;
        c.setLineDash([3, 4]);
        c.beginPath();
        c.arc(0, 0, r + 6, 0, TAU);
        c.stroke();
        c.restore();
      }

      if (enemy.type === 'wisp') drawWisp(c, enemy, r);
      else if (enemy.type === 'runner') drawRunner(c, enemy, r);
      else if (enemy.type === 'brute') drawBrute(c, enemy, r, t);
      else if (enemy.type === 'shield') drawShield(c, r);
      else if (enemy.type === 'boss') drawBoss(c, r, t);

      if (enemy.flash > 0) {
        c.save();
        c.globalAlpha = Math.min(0.4, enemy.flash * 3.5);
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.arc(0, 0, r * 0.95, 0, TAU);
        c.fill();
        c.restore();
      }
      c.restore();

      drawEnemyHealthBar(c, enemy);

      if (enemy.affix) {
        const affix = TD.getAffix(enemy.affix);
        if (affix) {
          const ax = enemy.x - r - 2;
          const ay = enemy.y - r - 2 + bob;
          c.save();
          c.fillStyle = 'rgba(4,12,18,0.82)';
          c.beginPath();
          c.arc(ax, ay, 7.5, 0, TAU);
          c.fill();
          c.strokeStyle = affix.color;
          c.lineWidth = 1;
          c.stroke();
          c.fillStyle = affix.color;
          c.font = '700 9px "Microsoft YaHei UI", sans-serif';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(affix.glyph, ax, ay + 0.5);
          c.restore();
        }
      }

      if (slowed) {
        // 被减速的敌人头侧有一枚小小的冰晶
        const sx = enemy.x + r * 0.8;
        const sy = enemy.y - r * 0.8 + bob;
        c.save();
        c.strokeStyle = 'rgba(190,245,255,0.85)';
        c.lineWidth = 1.2;
        c.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          const a = i * Math.PI / 3 + t * 0.8;
          c.beginPath();
          c.moveTo(sx - Math.cos(a) * 4, sy - Math.sin(a) * 4);
          c.lineTo(sx + Math.cos(a) * 4, sy + Math.sin(a) * 4);
          c.stroke();
        }
        c.restore();
      }
    }
  }

  function drawProjectiles(c) {
    for (const p of app.engine.projectiles) {
      if (p.type === 'arrow') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.angle);
        c.shadowColor = '#5fe7c1';
        c.shadowBlur = 8;
        c.strokeStyle = '#e6fff8';
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(-10, 0);
        c.lineTo(5, 0);
        c.stroke();
        c.fillStyle = '#b6ffe9';
        c.beginPath();
        c.moveTo(8, 0);
        c.lineTo(1, -3.5);
        c.lineTo(1, 3.5);
        c.closePath();
        c.fill();
        c.restore();
      } else if (p.type === 'cannon') {
        c.save();
        for (let k = 2; k >= 1; k--) {
          c.globalAlpha = 0.14 / k;
          c.fillStyle = '#ff9d5c';
          c.beginPath();
          c.arc(p.x - Math.cos(p.angle) * k * 8, p.y - Math.sin(p.angle) * k * 8, 6 - k * 1.5, 0, TAU);
          c.fill();
        }
        c.globalAlpha = 1;
        const grad = c.createRadialGradient(p.x - 2, p.y - 2, 0, p.x, p.y, 9);
        grad.addColorStop(0, '#fff3c4');
        grad.addColorStop(0.45, '#ffb056');
        grad.addColorStop(1, 'rgba(255,110,45,0)');
        c.fillStyle = grad;
        c.beginPath();
        c.arc(p.x, p.y, 9, 0, TAU);
        c.fill();
        c.restore();
      } else if (p.type === 'frost') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(view.time * 6);
        c.shadowColor = '#67d7ff';
        c.shadowBlur = 10;
        c.strokeStyle = '#d6f8ff';
        c.lineWidth = 1.8;
        for (let i = 0; i < 3; i++) {
          c.rotate(Math.PI / 3);
          c.beginPath();
          c.moveTo(-6, 0);
          c.lineTo(6, 0);
          c.stroke();
        }
        c.fillStyle = '#e6fcff';
        c.beginPath();
        c.arc(0, 0, 2.2, 0, TAU);
        c.fill();
        c.restore();
      }
    }
  }

  function drawLightnings(c) {
    for (const l of app.engine.lightnings) {
      const alpha = Math.max(0, l.life / l.maxLife);
      c.save();
      c.globalAlpha = alpha;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      for (let pass = 0; pass < 2; pass++) {
        c.strokeStyle = pass === 0 ? 'rgba(180,149,255,0.28)' : 'rgba(240,232,255,0.95)';
        c.lineWidth = pass === 0 ? 7 : 1.7;
        c.shadowColor = '#b495ff';
        c.shadowBlur = pass === 0 ? 16 : 8;
        c.beginPath();
        for (let i = 0; i < l.points.length - 1; i++) {
          const a = l.points[i];
          const b = l.points[i + 1];
          c.moveTo(a.x, a.y);
          const segs = 4;
          const nx = -(b.y - a.y);
          const ny = b.x - a.x;
          const len = Math.hypot(nx, ny) || 1;
          for (let j = 1; j <= segs; j++) {
            const tt = j / segs;
            let x = a.x + (b.x - a.x) * tt;
            let y = a.y + (b.y - a.y) * tt;
            if (j < segs) {
              const jitter = Math.sin(view.time * 80 + i * 13 + j * 7 + l.life * 50) * 0.5;
              const amp = Math.min(16, len * 0.14) * jitter;
              x += (nx / len) * amp;
              y += (ny / len) * amp;
            }
            c.lineTo(x, y);
          }
        }
        c.stroke();
      }
      c.restore();
    }
  }

  function drawParticles(c) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const p of view.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      c.globalAlpha = alpha;
      c.fillStyle = p.color;
      if (p.shape === 'diamond') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(0.78);
        const s = p.size * (0.5 + 0.5 * alpha);
        c.fillRect(-s, -s, s * 2, s * 2);
        c.restore();
      } else {
        c.beginPath();
        c.arc(p.x, p.y, Math.max(0.2, p.size * (0.4 + 0.6 * alpha)), 0, TAU);
        c.fill();
      }
    }
    c.restore();
  }

  function drawShockwaves(c) {
    c.save();
    for (const s of view.shockwaves) {
      const p = 1 - s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - p, 2);
      const r = s.r0 + (s.maxR - s.r0) * eased;
      c.globalAlpha = Math.max(0, (1 - p) * 0.8);
      c.strokeStyle = s.color;
      c.lineWidth = Math.max(0.4, s.width * (1 - p * 0.6));
      c.beginPath();
      c.arc(s.x, s.y, r, 0, TAU);
      c.stroke();
    }
    c.restore();
  }

  function drawFloaters(c) {
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const f of view.floaters) {
      const alpha = Math.max(0, Math.min(1, f.life / f.maxLife));
      c.globalAlpha = Math.min(1, alpha * 1.6);
      c.font = `700 ${f.size}px "Segoe UI", "Microsoft YaHei UI", sans-serif`;
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(2,9,13,0.72)';
      c.strokeText(f.text, f.x, f.y);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, f.y);
    }
    c.restore();
  }

  function drawGhostAndHighlights(c, t) {
    const e = app.engine;
    const ui = app.ui;
    const hover = getHoverInfo();

    if (ui.selectedType) {
      if (hover.valid) {
        const def = TOWERS[ui.selectedType];
        drawTowerShape(c, {
          type: ui.selectedType, level: 1, x: hover.tileDef.x, y: hover.tileDef.y,
          angle: -Math.PI / 2, id: 0
        }, t, true);
        // 范围边缘的点缀：内圈小刻度
        c.save();
        c.globalAlpha = 0.6;
        c.fillStyle = withAlpha(def.color, 0.85);
        c.beginPath();
        c.arc(hover.tileDef.x, hover.tileDef.y + 21, 2, 0, TAU);
        c.fill();
        c.restore();
      } else if (ui.hover && !hover.tower && hover.tile >= 0 && !LEVEL.isBuildable(hover.tile)) {
        const cx = (Math.floor(ui.hover.x / TILE) + 0.5) * TILE;
        const cy = (Math.floor(ui.hover.y / TILE) + 0.5) * TILE;
        c.save();
        roundRectPath(c, cx - 28, cy - 28, 56, 56, 12);
        c.strokeStyle = 'rgba(255,107,122,0.45)';
        c.lineWidth = 1.5;
        c.stroke();
        c.strokeStyle = 'rgba(255,107,122,0.6)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(cx - 6, cy - 6);
        c.lineTo(cx + 6, cy + 6);
        c.moveTo(cx + 6, cy - 6);
        c.lineTo(cx - 6, cy + 6);
        c.stroke();
        c.restore();
      }
    }

    if (ui.selectedTowerId) {
      const tower = e.towerById(ui.selectedTowerId);
      if (tower) {
        c.save();
        c.translate(tower.x, tower.y);
        c.rotate(t * 0.8);
        c.strokeStyle = 'rgba(255,222,150,0.9)';
        c.lineWidth = 2;
        c.setLineDash([4, 6]);
        c.beginPath();
        c.arc(0, 0, 31, 0, TAU);
        c.stroke();
        c.restore();
        // 顶部小三角
        c.save();
        c.fillStyle = '#ffe4a1';
        c.beginPath();
        c.moveTo(tower.x, tower.y - 40);
        c.lineTo(tower.x - 5, tower.y - 48);
        c.lineTo(tower.x + 5, tower.y - 48);
        c.closePath();
        c.fill();
        c.restore();
      }
    } else if (hover.tower) {
      c.save();
      c.strokeStyle = 'rgba(255,255,255,0.45)';
      c.lineWidth = 1.4;
      c.beginPath();
      c.arc(hover.tower.x, hover.tower.y, 30, 0, TAU);
      c.stroke();
      c.restore();
    }
  }

  function drawBossBar(c) {
    const boss = app.engine.enemies.find(e => e.alive && e.boss);
    if (!boss) return;
    const w = 320, h = 38;
    const x = (W - w) / 2, y = 13;
    c.save();
    roundRectPath(c, x, y, w, h, 14);
    c.fillStyle = 'rgba(6,15,21,0.8)';
    c.fill();
    c.strokeStyle = 'rgba(255,107,122,0.32)';
    c.lineWidth = 1;
    c.stroke();
    c.font = '700 12px "Segoe UI", "Microsoft YaHei UI", sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#ffd6da';
    c.fillText(LEVEL.enemies.boss.name, x + 15, y + 18);
    c.font = '600 10px "Cascadia Code", Consolas, monospace';
    c.textAlign = 'right';
    c.fillStyle = 'rgba(255,214,218,0.68)';
    c.fillText(`${Math.max(0, Math.ceil(boss.hp))} / ${boss.maxHp}`, x + w - 15, y + 18);
    const bx = x + 15, by = y + 24, bw = w - 30, bh = 5;
    roundRectPath(c, bx, by, bw, bh, 2.5);
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fill();
    const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
    if (ratio > 0.002) {
      roundRectPath(c, bx, by, Math.max(4, bw * ratio), bh, 2.5);
      const g = c.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#ff9b6c');
      g.addColorStop(1, '#ff4d6d');
      c.fillStyle = g;
      c.fill();
    }
    c.restore();
  }

  function render() {
    const t = view.time;
    const e = app.engine;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    let sx = 0, sy = 0;
    if (view.shake > 0.2 && !reduceMotion) {
      sx = (Math.random() * 2 - 1) * view.shake;
      sy = (Math.random() * 2 - 1) * view.shake;
    }

    ctx.save();
    ctx.translate(sx, sy);
    if (view.bg) ctx.drawImage(view.bg, 0, 0, W, H);
    drawAmbient(ctx, t);
    drawStartPortal(ctx, t);
    drawExitCore(ctx, t);
    drawPads(ctx, t);
    drawRangePreviews(ctx, t);
    drawTowers(ctx, t);
    drawEnemies(ctx, t);
    drawProjectiles(ctx);
    drawLightnings(ctx);
    drawParticles(ctx);
    drawShockwaves(ctx);
    drawFloaters(ctx);
    drawGhostAndHighlights(ctx, t);
    ctx.restore();

    drawBossBar(ctx);

    if (view.flash > 0) {
      const fg = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.78);
      fg.addColorStop(0, 'rgba(255,60,80,0)');
      fg.addColorStop(1, `rgba(255,60,80,${(view.flash * 0.45).toFixed(3)})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function updateViewEffects(dt) {
    if (dt > 0) {
      for (const p of view.particles) {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const drag = Math.exp(-p.drag * dt);
        p.vx *= drag;
        p.vy *= drag;
        p.vy += p.gravity * dt;
      }
      view.particles = view.particles.filter(p => p.life > 0);

      for (const f of view.floaters) {
        f.life -= dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vy *= Math.exp(-1.8 * dt);
      }
      view.floaters = view.floaters.filter(f => f.life > 0);

      for (const s of view.shockwaves) s.life -= dt;
      view.shockwaves = view.shockwaves.filter(s => s.life > 0);

      view.flash = Math.max(0, view.flash - dt * 1.8);
      view.shake = Math.max(0, view.shake - dt * 24);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 主循环                                                              */
  /* ------------------------------------------------------------------ */

  function frame(now) {
    const raw = (now - app.lastFrame) / 1000;
    app.lastFrame = now;
    const dt = Math.min(Math.max(raw, 0), 0.05);
    view.time += dt;

    const e = app.engine;
    const ended = e.phase === 'victory' || e.phase === 'defeat';
    const frozen = app.paused || app.confirmOpen || app.blessingOpen;

    if (!frozen && !ended) {
      let remaining = dt * app.speed;
      let guard = 0;
      while (remaining > 0.0001 && guard < 8) {
        const step = Math.min(remaining, 1 / 30);
        e.tick(step);
        remaining -= step;
        guard++;
      }
    }

    processEvents();
    if (!frozen && !ended && !app.blessingOpen && !e.pendingBlessing && app.autoQueue && app.autoQueue.length &&
        (e.phase === 'prep' || e.phase === 'intermission')) {
      tryAutoActions();
    }
    updateViewEffects(frozen ? 0 : dt * (ended ? 1 : app.speed));
    updateUI();
    render();
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */

  function init() {
    const endless = MODE === 'endless';
    document.title = endless ? `${LEVEL.title} · 无尽模式 · 星野守卫` : `${LEVEL.title} · 星野守卫`;
    if (els.levelLabel) els.levelLabel.textContent = LEVEL.title;
    if (els.levelDifficulty) els.levelDifficulty.textContent = endless ? '无尽模式' : `${LEVEL.difficulty} · ${WAVES.length} 波`;
    if (els.levelPill) els.levelPill.classList.toggle('is-endless', endless);
    if (els.statWaveTotal) els.statWaveTotal.textContent = endless ? '/ ∞' : `/ ${WAVES.length}`;
    if (els.stageTip) {
      els.stageTip.textContent = endless
        ? '无尽模式：敌潮不会结束，守住越多波越好。每 5 轮将迎来首领。'
        : `守住 ${WAVES.length} 波，别让${LEVEL.enemies.boss.name}夺走星核。`;
    }
    const backHref = endless ? 'index.html?mode=endless' : 'index.html';
    if (els.levelsLink) els.levelsLink.href = backHref;
    if (els.resultLevelsLink) els.resultLevelsLink.href = backHref;
    if (els.playAgainBtn) els.playAgainBtn.textContent = endless ? '再战一次' : '再守一次';
    loadPreferences();
    audio.enabled = app.soundOn;
    buildTowerCards();
    resizeCanvas();
    bindEvents();
    resetGame({ notify: false, focus: false, preserveRun: RESUME_REQUESTED });
    if (RESUME_REQUESTED) {
      if (restoreSavedRun()) {
        showToast(`已恢复上次战斗 · 下一波是第 ${app.engine.waveIndex + 1} 波`, 'info', 2400);
      } else {
        showToast('没有找到可恢复的战斗，已开始新的一局', 'warn', 2400);
      }
    }

    // 调试 / 自动化测试接口（不参与正常玩法）
    window.__starwatch = {
      engine: app.engine,
      app,
      level: LEVEL,
      view,
      TD
    };

    requestAnimationFrame((now) => {
      app.lastFrame = now;
      requestAnimationFrame(frame);
    });
  }

  init();
})();

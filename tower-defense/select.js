/* 星野守卫 · 关卡选择页 */
(function () {
  'use strict';

  const TD = window.TD;
  if (!TD) return;

  const grid = document.getElementById('levelGrid');
  const progressEl = document.querySelector('.select-progress');
  const progressText = document.getElementById('progressText');
  const progressBar = document.getElementById('progressBar');
  const progressNote = document.getElementById('progressNote');
  const progressLabel = document.getElementById('progressLabel');
  const modeSwitch = document.getElementById('modeSwitch');

  const BEST_PREFIX = 'starwatch.best.v2.';
  const CLEARED_PREFIX = 'starwatch.cleared.v2.';
  const ENDLESS_WAVE_PREFIX = 'starwatch.endless.wave.v1.';
  const ENDLESS_SCORE_PREFIX = 'starwatch.endless.score.v1.';
  const SAVED_RUN_PREFIX = 'starwatch.run.v1.';
  const LEGACY_BEST = 'starwatch.best.v1';
  const initialMode = (() => {
    try { return new URLSearchParams(window.location.search).get('mode'); } catch (err) { return null; }
  })();
  const state = { mode: initialMode === 'endless' ? 'endless' : 'campaign' };

  const DIFFICULTY = {
    easy: { color: '#6ce8c4', rgb: '108,232,196' },
    normal: { color: '#ffad5c', rgb: '255,173,92' },
    hard: { color: '#ff8fa3', rgb: '255,143,163' }
  };

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, String(value)); } catch (err) { /* ignore */ }
  }

  function readBest(levelId) {
    let best = parseInt(storageGet(BEST_PREFIX + levelId), 10);
    if ((!Number.isFinite(best) || best <= 0) && levelId === TD.DEFAULT_LEVEL_ID) {
      const legacy = parseInt(storageGet(LEGACY_BEST), 10);
      if (Number.isFinite(legacy) && legacy > 0) {
        best = legacy;
        storageSet(BEST_PREFIX + levelId, best);
      }
    }
    return Number.isFinite(best) && best > 0 ? best : 0;
  }

  function isCleared(levelId) {
    return storageGet(CLEARED_PREFIX + levelId) === '1';
  }

  function readPositiveInt(key) {
    const value = parseInt(storageGet(key), 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function readEndlessRecord(levelId) {
    return {
      wave: readPositiveInt(ENDLESS_WAVE_PREFIX + levelId),
      score: readPositiveInt(ENDLESS_SCORE_PREFIX + levelId)
    };
  }

  function readSavedRun(levelId, mode) {
    const raw = storageGet(SAVED_RUN_PREFIX + levelId + '.' + mode);
    if (!raw) return null;
    try {
      const payload = JSON.parse(raw);
      if (!payload || payload.levelId !== levelId || payload.mode !== mode || !payload.state) return null;
      const state = payload.state;
      if (state.version !== 1) return null;
      const waveIndex = Number.isInteger(state.waveIndex) ? state.waveIndex : state.wavesCleared;
      if (!Number.isInteger(waveIndex) || waveIndex < 0) return null;
      return {
        nextWave: waveIndex + 1,
        wavesCleared: Number.isInteger(state.wavesCleared) ? state.wavesCleared : waveIndex,
        score: Number.isFinite(state.score) ? state.score : 0,
        savedAt: Number.isFinite(payload.savedAt) ? payload.savedAt : 0
      };
    } catch (err) {
      return null;
    }
  }

  function withAlpha(hex, alpha) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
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

  function drawPreview(canvas, level) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 480, h = 320;
    const s = w / TD.WORLD.width;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    const theme = level.theme;
    const base = c.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, theme.bg[0]);
    base.addColorStop(0.5, theme.bg[1]);
    base.addColorStop(1, theme.bg[2]);
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);

    for (const glow of theme.glows) {
      const gx = glow[0] * s, gy = glow[1] * s, gr = glow[2] * s;
      const rg = c.createRadialGradient(gx, gy, 0, gx, gy, gr);
      rg.addColorStop(0, glow[3]);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg;
      c.beginPath();
      c.arc(gx, gy, gr, 0, Math.PI * 2);
      c.fill();
    }

    // 可建造格位
    for (const tile of level.buildable) {
      roundRectPath(c, (tile.x - 30) * s, (tile.y - 30) * s, 60 * s, 60 * s, 7);
      c.fillStyle = withAlpha(theme.accent, 0.075);
      c.fill();
      c.strokeStyle = withAlpha(theme.accent, 0.17);
      c.lineWidth = 1;
      c.stroke();
    }

    // 路线
    c.lineJoin = 'round';
    c.lineCap = 'round';
    function trace() {
      c.beginPath();
      c.moveTo(level.pathPoints[0].x * s, level.pathPoints[0].y * s);
      for (let i = 1; i < level.pathPoints.length; i++) {
        c.lineTo(level.pathPoints[i].x * s, level.pathPoints[i].y * s);
      }
    }
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.45)';
    c.shadowBlur = 8;
    c.shadowOffsetY = 3;
    c.lineWidth = 78 * s;
    c.strokeStyle = theme.roadShadow;
    trace();
    c.stroke();
    c.restore();

    c.lineWidth = 78 * s;
    c.strokeStyle = theme.roadEdge;
    trace();
    c.stroke();
    c.lineWidth = 70 * s;
    c.strokeStyle = theme.roadOuter;
    trace();
    c.stroke();
    const roadGrad = c.createLinearGradient(0, 0, w, h);
    roadGrad.addColorStop(0, theme.roadA);
    roadGrad.addColorStop(0.5, theme.roadB);
    roadGrad.addColorStop(1, theme.roadC);
    c.lineWidth = 62 * s;
    c.strokeStyle = roadGrad;
    trace();
    c.stroke();

    c.save();
    c.setLineDash([1, 8]);
    c.lineWidth = 1.1;
    c.strokeStyle = theme.dash;
    trace();
    c.stroke();
    c.restore();

    // 入口辉光
    const sx = level.start.x * s, sy = level.start.y * s;
    const sg = c.createRadialGradient(sx, sy, 0, sx, sy, 30);
    sg.addColorStop(0, theme.portalGlow);
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sg;
    c.beginPath();
    c.arc(sx, sy, 30, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = theme.portalStroke;
    c.lineWidth = 1.4;
    c.setLineDash([3, 4]);
    c.beginPath();
    c.arc(sx, sy, 14, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);

    // 终点星核
    const cx = level.core.x * s, cy = level.core.y * s;
    const cg = c.createRadialGradient(cx, cy, 0, cx, cy, 36);
    cg.addColorStop(0, withAlpha(theme.coreColor, 0.5));
    cg.addColorStop(0.45, withAlpha(theme.coreColor, 0.16));
    cg.addColorStop(1, withAlpha(theme.coreColor, 0));
    c.fillStyle = cg;
    c.beginPath();
    c.arc(cx, cy, 36, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.translate(cx, cy);
    c.shadowColor = theme.coreColor;
    c.shadowBlur = 10;
    c.fillStyle = theme.coreColor;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 ? 3.2 : 9;
      const a = i * Math.PI / 4;
      if (i === 0) c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
    c.restore();

    // 下沿渐隐，方便叠放徽标
    const fade = c.createLinearGradient(0, h * 0.62, 0, h);
    fade.addColorStop(0, 'rgba(4,12,18,0)');
    fade.addColorStop(1, 'rgba(4,12,18,0.38)');
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
  }

  function campaignCardMarkup(level) {
    const theme = level.theme;
    const diff = DIFFICULTY[level.difficultyKey] || DIFFICULTY.easy;
    const best = readBest(level.id);
    const cleared = isCleared(level.id);
    const recordState = cleared ? '已通关' : best > 0 ? '挑战中' : '尚未挑战';
    const bestText = best > 0 ? best.toLocaleString('zh-CN') : '—';
    const saved = readSavedRun(level.id, 'campaign');
    const savedLabel = saved ? `存档 · 第 ${saved.nextWave} 波` : '';
    return `
      <a class="level-card${cleared ? ' is-cleared' : ''}${saved ? ' has-save' : ''}" href="game.html?level=${encodeURIComponent(level.id)}${saved ? '&resume=1' : ''}"
        data-level="${level.id}" data-mode="campaign"
        style="--lv:${theme.accent};--lv-rgb:${theme.accentRgb};--dc:${diff.color};--dc-rgb:${diff.rgb}"
        aria-label="${level.title}，${level.difficulty}，${level.waves.length} 波，${recordState}，最高分 ${best}。${saved ? `有存档，第 ${saved.nextWave} 波待继续。继续战斗` : '进入关卡'}">
        <div class="level-card-top">
          <span class="level-order">0${level.order}</span>
          <span class="level-difficulty">${level.difficulty}</span>
          ${saved
            ? `<span class="level-tag is-save">${savedLabel}</span>`
            : `<span class="level-tag${level.tag ? '' : ' is-empty'}"${level.tag ? '' : ' aria-hidden="true"'}>${level.tag || '推荐'}</span>`}
        </div>
        <div class="level-thumb-wrap">
          <canvas class="level-thumb" width="480" height="320" role="img" aria-label="${level.title}路线预览"></canvas>
          <span class="thumb-badge"><i></i>${saved ? savedLabel : '路线预览'}</span>
        </div>
        <div class="level-card-body">
          <div class="level-title-row">
            <h2>${level.title}</h2>
            <span class="level-subtitle">${level.subtitle}</span>
          </div>
          <p class="level-desc">${level.description}</p>
          <dl class="level-stats">
            <div><dt>波次</dt><dd>${level.waves.length}</dd></div>
            <div><dt>初始星币</dt><dd>${level.startingGold}</dd></div>
            <div><dt>星核</dt><dd>${level.startingLives}</dd></div>
          </dl>
          <div class="level-boss">
            <span>最终首领</span>
            <strong>${level.enemies.boss.name}</strong>
          </div>
          <div class="level-record">
            <span class="record-state">${recordState}</span>
            <span class="record-best">最高分 <b>${bestText}</b></span>
          </div>
          <span class="level-cta">${saved ? '继续战斗' : '进入战场'}
            <span class="cta-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M5 12h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </span>
          </span>
        </div>
      </a>`;
  }

  function endlessCardMarkup(level) {
    const theme = level.theme;
    const diff = DIFFICULTY[level.difficultyKey] || DIFFICULTY.easy;
    const record = readEndlessRecord(level.id);
    const hasRecord = record.wave > 0 || record.score > 0;
    const recordState = record.wave > 0 ? `最高波次 ${record.wave}` : record.score > 0 ? '已挑战' : '尚未挑战';
    const bestText = record.score > 0 ? record.score.toLocaleString('zh-CN') : '—';
    const saved = readSavedRun(level.id, 'endless');
    const savedLabel = saved ? `存档 · 第 ${saved.nextWave} 波` : '';
    return `
      <a class="level-card is-endless${hasRecord ? ' has-record' : ''}${saved ? ' has-save' : ''}" href="game.html?level=${encodeURIComponent(level.id)}&mode=endless${saved ? '&resume=1' : ''}"
        data-level="${level.id}" data-mode="endless"
        style="--lv:${theme.accent};--lv-rgb:${theme.accentRgb};--dc:${diff.color};--dc-rgb:${diff.rgb}"
        aria-label="${level.title}，无尽模式，${recordState}，最高分 ${record.score}。${saved ? `有存档，第 ${saved.nextWave} 波待继续。继续战斗` : '进入无尽试炼'}">
        <div class="level-card-top">
          <span class="level-order">0${level.order}</span>
          <span class="level-difficulty">${level.difficulty}</span>
          <span class="level-tag${saved ? ' is-save' : ''}">${saved ? savedLabel : '无尽 ∞'}</span>
        </div>
        <div class="level-thumb-wrap">
          <canvas class="level-thumb" width="480" height="320" role="img" aria-label="${level.title}无尽模式路线预览"></canvas>
          <span class="thumb-badge"><i></i>${saved ? savedLabel : '无尽试炼'}</span>
        </div>
        <div class="level-card-body">
          <div class="level-title-row">
            <h2>${level.title}</h2>
            <span class="level-subtitle">${level.subtitle}</span>
          </div>
          <p class="level-desc">${level.description}</p>
          <dl class="level-stats">
            <div><dt>波次</dt><dd>∞</dd></div>
            <div><dt>初始星币</dt><dd>${level.startingGold}</dd></div>
            <div><dt>星核</dt><dd>${level.startingLives}</dd></div>
          </dl>
          <div class="level-boss">
            <span>最终首领</span>
            <strong>${level.enemies.boss.name}</strong>
          </div>
          <div class="level-record">
            <span class="record-state">${recordState}</span>
            <span class="record-best">最高分 <b>${bestText}</b></span>
          </div>
          <span class="level-cta">${saved ? '继续战斗' : '进入无尽试炼'}
            <span class="cta-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M5 12h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </span>
          </span>
        </div>
      </a>`;
  }

  function cardMarkup(level) {
    return state.mode === 'endless' ? endlessCardMarkup(level) : campaignCardMarkup(level);
  }

  function syncModeUI() {
    if (!modeSwitch) return;
    for (const tab of modeSwitch.querySelectorAll('.mode-tab')) {
      const active = tab.dataset.mode === state.mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
    }
    document.title = state.mode === 'endless' ? '星野守卫 · 无尽模式' : '星野守卫 · 选择关卡';
    grid.setAttribute('aria-label', state.mode === 'endless' ? '无尽模式关卡列表' : '战役关卡列表');
  }

  function updateModeUrl() {
    try {
      const url = new URL(window.location.href);
      if (state.mode === 'endless') url.searchParams.set('mode', 'endless');
      else url.searchParams.delete('mode');
      window.history.replaceState(null, '', url.href);
    } catch (err) { /* file:// 或受限环境忽略 */ }
  }

  function setMode(mode) {
    const next = mode === 'endless' ? 'endless' : 'campaign';
    if (next === state.mode) return;
    state.mode = next;
    updateModeUrl();
    syncModeUI();
    renderPage();
  }

  function updateProgress() {
    const levels = TD.LEVEL_CONTEXTS;
    const endless = state.mode === 'endless';
    const clearedCount = levels.filter(level => isCleared(level.id)).length;
    progressEl.classList.toggle('is-endless', endless);
    progressEl.classList.toggle('is-complete', !endless && clearedCount === levels.length);

    if (endless) {
      let bestWave = 0;
      for (const level of levels) bestWave = Math.max(bestWave, readEndlessRecord(level.id).wave);
      progressLabel.textContent = '无尽最佳';
      progressText.textContent = bestWave > 0 ? `${bestWave} 波` : '—';
      progressBar.style.width = `${Math.min(100, (bestWave / 50) * 100)}%`;
      progressNote.textContent = bestWave > 0
        ? `${levels.length} 张地图的最高无尽波次：第 ${bestWave} 波 · 每 5 轮迎来首领`
        : '挑一张地图，挑战无尽敌潮 · 每 5 轮迎来首领';
      return;
    }

    progressLabel.textContent = '守护进度';
    progressText.textContent = `${clearedCount} / ${levels.length}`;
    progressBar.style.width = `${levels.length ? (clearedCount / levels.length) * 100 : 0}%`;
    if (clearedCount === levels.length) {
      progressNote.textContent = `${levels.length} 张地图全部通关，星野重归宁静`;
    } else if (clearedCount === 0) {
      progressNote.textContent = '挑一张地图，开始守护';
    } else {
      progressNote.textContent = `已通关 ${clearedCount} 张地图，继续守住下一片星野`;
    }
  }

  function renderPage() {
    const levels = TD.LEVEL_CONTEXTS;
    grid.innerHTML = levels.map(cardMarkup).join('');
    for (const card of grid.querySelectorAll('.level-card')) {
      const level = TD.getLevelContext(card.dataset.level);
      const canvas = card.querySelector('.level-thumb');
      if (level && canvas) drawPreview(canvas, level);
    }
    updateProgress();
  }

  if (modeSwitch) {
    modeSwitch.addEventListener('click', (event) => {
      const tab = event.target.closest('.mode-tab');
      if (tab && tab.dataset.mode) setMode(tab.dataset.mode);
    });
    modeSwitch.addEventListener('keydown', (event) => {
      const tabs = Array.from(modeSwitch.querySelectorAll('.mode-tab'));
      const cur = tabs.indexOf(document.activeElement);
      if (cur < 0) return;
      let next = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (cur + 1) % tabs.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (cur - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next >= 0) {
        event.preventDefault();
        setMode(tabs[next].dataset.mode);
        tabs[next].focus();
      }
    });
  }

  syncModeUI();
  renderPage();
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      syncModeUI();
      renderPage();
    }
  });
})();

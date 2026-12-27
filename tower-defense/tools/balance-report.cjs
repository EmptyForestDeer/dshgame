'use strict';

/*
 * 星野守卫 · 平衡基线报告
 * 用 tests/plans.cjs 中经过验证的固定布防方案跑完六张地图，
 * 输出剩余星核、剩余星币、得分与用时，作为后续数值调整的对照。
 *
 * 用法：
 *   node tools/balance-report.cjs
 *   node tools/balance-report.cjs --json
 */

const path = require('path');
const TD = require(path.join(__dirname, '..', 'logic.js'));
const { plans } = require(path.join(__dirname, '..', 'tests', 'plans.cjs'));
const DT = 1 / 30;

function simulate(levelId, plan) {
  const e = new TD.Engine(levelId);
  let pi = 0;
  let lastCleared = 0;
  let guard = 0;

  function tryBuy() {
    while (pi < plan.length) {
      const a = plan[pi];
      let r;
      if (a[0] === 'build') {
        r = e.buildTower(a[1], a[2]);
      } else {
        const t = e.towerAtTile(a[2]);
        if (!t) { pi++; continue; }
        r = e.upgradeTower(t.id);
      }
      if (r.ok) { pi++; continue; }
      if (r.reason === 'gold' || r.reason === 'maxLevel') break;
      throw new Error('计划执行失败：' + JSON.stringify({ levelId, action: a, result: r }));
    }
  }

  tryBuy();
  e.startWave();
  while (e.phase !== 'victory' && e.phase !== 'defeat' && guard < 100000) {
    e.tick(DT);
    guard++;
    if (e.wavesCleared !== lastCleared) {
      lastCleared = e.wavesCleared;
      if (e.phase === 'intermission') {
        tryBuy();
        e.startWave();
      }
    }
  }

  return {
    levelId,
    title: e.context.title,
    difficulty: e.context.difficulty,
    result: e.phase,
    wavesCleared: e.wavesCleared,
    totalWaves: e.context.waves.length,
    lives: e.lives,
    startingLives: e.context.startingLives,
    livesPct: Math.round((e.lives / e.context.startingLives) * 100),
    goldLeft: e.gold,
    score: e.score,
    timeSeconds: Math.round(e.time),
    actionsUsed: pi,
    actionsTotal: plan.length
  };
}

const rows = TD.LEVEL_CONTEXTS.map(ctx => simulate(ctx.id, plans[ctx.id]));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  const pad = (value, width) => String(value).padEnd(width, ' ');
  console.log('星野守卫 · 平衡基线（固定通关布防方案）');
  console.log('');
  console.log(
    pad('关卡', 12) + pad('难度', 6) + pad('结果', 6) + pad('波次', 8) +
    pad('星核', 10) + pad('剩余星币', 10) + pad('得分', 8) + pad('用时', 8) + '方案'
  );
  for (const r of rows) {
    console.log(
      pad(r.title, 12) + pad(r.difficulty, 6) +
      pad(r.result === 'victory' ? '胜利' : '失守', 6) +
      pad(`${r.wavesCleared}/${r.totalWaves}`, 8) +
      pad(`${r.lives}/${r.startingLives}`, 10) +
      pad(r.goldLeft, 10) + pad(r.score, 8) +
      pad(`${r.timeSeconds}s`, 8) + `${r.actionsUsed}/${r.actionsTotal}`
    );
  }
  const full = rows.filter(r => r.result === 'victory' && r.lives === r.startingLives).length;
  console.log('');
  console.log(`汇总：${rows.filter(r => r.result === 'victory').length}/${rows.length} 关通关，${full}/${rows.length} 关满星核。`);
  console.log('说明：固定方案代表高度优化的布防路线，不代表第一次游玩的体验；');
  console.log('      若需要收紧难度，可对照本报告调整 hpGrowth、波次编成或清波奖励后重跑。');
}

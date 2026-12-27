'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const TD = require('../logic.js');
const { plans } = require('./plans.cjs');

const DT = 1 / 30;

function buildOpening(engine) {
  // 一套经过验证的新手开局：星矢塔 + 霜晶塔 + 烈焰炮
  assert.equal(engine.buildTower('arrow', 25).ok, true);
  assert.equal(engine.buildTower('frost', 27).ok, true);
  assert.equal(engine.buildTower('cannon', 52).ok, true);
}

function tickUntil(engine, predicate, maxSeconds) {
  const limit = Math.ceil((maxSeconds || 600) / DT);
  for (let i = 0; i < limit; i++) {
    engine.tick(DT);
    if (predicate(engine)) return i + 1;
  }
  throw new Error('tickUntil: 条件在时限内未满足');
}

function playPlan(levelId, plan, options) {
  const e = new TD.Engine(levelId, options);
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
      throw new Error('计划执行失败：' + JSON.stringify({ a, r }));
    }
  }

  tryBuy();
  e.startWave();
  while (e.phase !== 'victory' && e.phase !== 'defeat' && guard < 80000) {
    e.tick(DT);
    guard++;
    if (e.wavesCleared !== lastCleared) {
      lastCleared = e.wavesCleared;
      if (e.phase === 'intermission') {
        tryBuy();
        if (e.pendingBlessing) e.chooseBlessing(e.pendingBlessing[0]);
        e.startWave();
      }
    }
  }
  return e;
}

test('路径长度与采样点', () => {
  assert.equal(TD.PATH_LENGTH, 2180);
  const start = TD.pointAtDistance(0);
  assert.deepEqual({ x: start.x, y: start.y }, { x: -50, y: 120 });
  const corner = TD.pointAtDistance(250);
  assert.equal(Math.round(corner.x), 200);
  assert.equal(Math.round(corner.y), 120);
  const end = TD.pointAtDistance(TD.PATH_LENGTH);
  assert.deepEqual({ x: end.x, y: end.y }, { x: 1010, y: 280 });
  const beyond = TD.pointAtDistance(TD.PATH_LENGTH + 100);
  assert.deepEqual({ x: beyond.x, y: beyond.y }, { x: 1010, y: 280 });
  const mid = TD.pointAtDistance(900);
  assert.ok(TD.distanceToPath(mid.x, mid.y) < 0.001);
});

test('可建造格位全部远离道路，道路格不可建造', () => {
  assert.equal(TD.BUILDABLE.length, 70);
  for (const tile of TD.BUILDABLE) {
    assert.ok(TD.distanceToPath(tile.x, tile.y) >= 56, `tile ${tile.index} 距离道路太近`);
    assert.equal(TD.isBuildable(tile.index), true);
    assert.equal(tile.x, tile.c * 80 + 40);
    assert.equal(tile.y, tile.r * 80 + 40);
  }
  // 第一段路正下方的格位
  assert.equal(TD.isBuildable(1 * 12 + 1), false);
  assert.equal(TD.isBuildable(14), false);
  assert.equal(TD.tileIndexFromPoint(120, 200), 25);
  assert.equal(TD.tileIndexFromPoint(-1, 0), -1);
  assert.equal(TD.tileIndexFromPoint(2000, 2000), -1);
});

test('防御塔数值、升级费用与出售返还', () => {
  assert.equal(TD.TOWER_ORDER.length, 4);
  assert.equal(TD.TOWERS.arrow.cost, 70);
  assert.equal(TD.getUpgradeCost('arrow', 1), 60);
  assert.equal(TD.getUpgradeCost('arrow', 2), 110);
  assert.equal(TD.getUpgradeCost('arrow', 3), null);
  assert.equal(TD.getTowerInvested('arrow', 1), 70);
  assert.equal(TD.getTowerInvested('arrow', 3), 240);
  assert.equal(TD.getSellValue('arrow', 1), 49);
  assert.equal(TD.getSellValue('arrow', 3), 168);
  for (const id of TD.TOWER_ORDER) {
    assert.equal(TD.TOWERS[id].levels.length, 3);
    assert.equal(TD.TOWERS[id].upgradeCosts.length, 2);
    assert.equal(TD.TOWERS[id].levels[0].cooldown > 0, true);
    assert.ok(TD.TOWERS[id].levels[2].damage > TD.TOWERS[id].levels[0].damage);
    assert.ok(TD.TOWERS[id].levels[2].range > TD.TOWERS[id].levels[0].range);
  }
});

test('建造、升级、出售与非法操作', () => {
  const e = new TD.Engine();
  assert.equal(e.gold, TD.STARTING_GOLD);
  assert.equal(e.lives, TD.STARTING_LIVES);

  const r1 = e.buildTower('arrow', 25);
  assert.equal(r1.ok, true);
  assert.equal(e.gold, 230);
  assert.equal(e.towers.length, 1);
  assert.equal(e.towerAtTile(25).id, r1.tower.id);
  assert.equal(e.towerAtPoint(120, 200, 30).id, r1.tower.id);

  assert.equal(e.buildTower('arrow', 25).reason, 'occupied');
  assert.equal(e.buildTower('arrow', 14).reason, 'invalid');
  assert.equal(e.buildTower('nope', 25).reason, 'invalid');
  assert.equal(e.gold, 230);

  const up = e.upgradeTower(r1.tower.id);
  assert.equal(up.ok, true);
  assert.equal(up.tower.level, 2);
  assert.equal(e.gold, 170);
  assert.equal(e.upgradeTower(r1.tower.id).ok, true);
  assert.equal(e.gold, 60);
  assert.equal(e.upgradeTower(r1.tower.id).reason, 'maxLevel');
  assert.equal(e.gold, 60);

  const before = e.gold;
  const sold = e.sellTower(r1.tower.id);
  assert.equal(sold.ok, true);
  assert.equal(sold.refund, 168);
  assert.equal(e.gold, before + 168);
  assert.equal(e.towers.length, 0);
  assert.equal(e.sellTower(r1.tower.id).reason, 'missing');
});

test('金币不足时拒绝建造与升级', () => {
  const e = new TD.Engine();
  e.gold = 10;
  const r = e.buildTower('arrow', 25);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'gold');
  assert.equal(e.towers.length, 0);
  e.gold = 100;
  const built = e.buildTower('arrow', 25);
  assert.equal(built.ok, true);
  e.gold = 59;
  const up = e.upgradeTower(built.tower.id);
  assert.equal(up.ok, false);
  assert.equal(up.reason, 'gold');
  assert.equal(built.tower.level, 1);
});

test('波次数据完整，预览数量与实际出怪一致', () => {
  assert.equal(TD.WAVES.length, 12);
  const totals = TD.WAVES.map((_, i) => TD.getWaveTotal(i));
  assert.deepEqual(totals, [8, 13, 18, 14, 24, 16, 30, 22, 40, 44, 52, 39]);
  for (let i = 0; i < TD.WAVES.length; i++) {
    const events = TD.getWaveEvents(i);
    assert.equal(events.length, totals[i]);
    for (let j = 1; j < events.length; j++) assert.ok(events[j].time >= events[j - 1].time);
    const preview = TD.getWavePreview(i);
    const previewCount = preview.reduce((s, p) => s + p.count, 0);
    assert.equal(previewCount, totals[i]);
    for (const p of preview) assert.ok(TD.ENEMIES[p.type]);
    for (const ev of events) assert.ok(ev.hp > 0);
  }
  const finalPreview = TD.getWavePreview(11);
  assert.equal(finalPreview.find(p => p.type === 'boss').count, 1);
  assert.ok(TD.getWaveEvents(11).some(e => e.type === 'boss' && e.hp > 3000));
  assert.equal(TD.getWaveEvents(0)[0].hp, 62);
});

test('开局三塔可以击退第一波并进入 12 秒备战期', () => {
  const e = new TD.Engine();
  buildOpening(e);
  assert.equal(e.gold, 20);
  e.startWave();
  assert.equal(e.phase, 'wave');
  tickUntil(e, x => x.phase === 'intermission', 60);
  assert.equal(e.wavesCleared, 1);
  assert.equal(e.lives, 20);
  assert.equal(e.waveIndex, 1);
  assert.equal(e.intermissionLeft, TD.INTERMISSION_TIME);
  assert.equal(e.gold, 116);
  assert.equal(e.score, 112);
  assert.equal(e.towers.length, 3);
});

test('备战倒计时自动开波；提前召唤会奖励星币', () => {
  const e = new TD.Engine();
  buildOpening(e);
  e.startWave();
  tickUntil(e, x => x.phase === 'intermission', 60);

  // 自动开波
  tickUntil(e, x => x.phase === 'wave', 20);
  assert.equal(e.waveIndex, 1);
  assert.ok(e.intermissionLeft <= 0);
  tickUntil(e, x => x.phase === 'intermission', 120);
  assert.equal(e.wavesCleared, 2);

  // 此时是第 3 波备战期，立刻提前召唤
  const beforeGold = e.gold;
  const bonus = e.getEarlyBonus();
  assert.ok(bonus > 0);
  const started = e.startWave();
  assert.equal(started.ok, true);
  assert.equal(started.bonus, bonus);
  assert.equal(e.gold, beforeGold + bonus);
  assert.equal(e.waveIndex, 2);
});

test('霜晶塔会减速敌人，减速效果到期后恢复', () => {
  const e = new TD.Engine();
  e.gold = 500;
  assert.equal(e.buildTower('frost', 25).ok, true);
  e.startWave();
  let slowed = null;
  tickUntil(e, x => {
    slowed = x.enemies.find(en => en.alive && en.slowPct > 0 && en.slowUntil > x.time);
    return !!slowed;
  }, 40);
  assert.ok(slowed.slowPct >= 0.3);
  const until = slowed.slowUntil;
  tickUntil(e, x => x.time >= until, 5);
  const still = e.enemies.find(en => en.id === slowed.id);
  if (still) assert.equal(still.slowPct, 0);
});

test('护甲会减免每次伤害，但至少造成 1 点', () => {
  const e = new TD.Engine();
  const dummy = {
    id: 999, type: 'shield', hp: 100, maxHp: 100, armor: 5, radius: 10,
    x: 0, y: 0, alive: true, reward: 0, boss: false, slowPct: 0, slowUntil: 0, flash: 0
  };
  e.enemies.push(dummy);
  assert.equal(e.applyDamage(dummy, 20, { source: 'arrow' }), 15);
  assert.equal(dummy.hp, 85);
  assert.equal(e.applyDamage(dummy, 3, { source: 'arrow' }), 1);
  assert.equal(dummy.hp, 84);
  const evs = e.drainEvents();
  assert.ok(evs.filter(ev => ev.type === 'hit').length >= 2);
});

test('不设防会失守：星核归零后进入 defeat', () => {
  const e = new TD.Engine();
  e.startWave();
  let guard = 0;
  while (e.phase !== 'defeat' && guard < 30000) {
    e.tick(DT);
    guard++;
  }
  assert.equal(e.phase, 'defeat');
  assert.equal(e.lives, 0);
  assert.ok(e.wavesCleared < TD.WAVES.length);
  assert.equal(e.events.filter(ev => ev.type === 'defeat').length, 1);
  // 结束之后 tick 不应继续改变状态
  const snapshot = { lives: e.lives, time: e.time, enemies: e.enemies.length };
  e.tick(1);
  assert.deepEqual({ lives: e.lives, time: e.time, enemies: e.enemies.length }, snapshot);
});

test('完整 12 波：合理布防与升级可以通关', () => {
  const plan = plans.forest;
  let pi = 0;
  const e = new TD.Engine();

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
      throw new Error('计划执行失败：' + JSON.stringify({ a, r }));
    }
  }

  tryBuy();
  e.startWave();
  let guard = 0;
  let lastCleared = 0;
  while (e.phase !== 'victory' && e.phase !== 'defeat' && guard < 50000) {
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
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 12);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.ok(e.score > 5000);
  assert.equal(e.events.filter(ev => ev.type === 'victory').length, 1);
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 12);
  // 胜利后不再生成敌人或改变时间
  const timeAtVictory = e.time;
  e.tick(2);
  assert.equal(e.time, timeAtVictory);
});

test('六张地图拥有各自独立的路径、资源、首领与波次', () => {
  assert.equal(TD.LEVEL_CONTEXTS.length, 6);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.id), ['forest', 'tide', 'volcano', 'moon', 'glacier', 'sky']);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.order), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.title), ['星雾林地', '潮汐浅湾', '熔火裂谷', '月蚀古堡', '霜渊极境', '苍穹星桥']);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.waves.length), [12, 14, 15, 16, 18, 20]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.startingGold), [300, 310, 330, 340, 360, 380]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.startingLives), [20, 20, 18, 18, 16, 16]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.intermissionTime), [12, 12, 12, 11, 10, 10]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.buildable.length), [70, 71, 70, 66, 66, 66]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.pathLength), [2180, 2100, 2180, 2500, 2500, 2500]);
  assert.deepEqual(TD.LEVEL_CONTEXTS.map(c => c.enemies.boss.name), ['渊主', '潮汐巨妖', '熔核巨像', '夜魇伯爵', '霜渊女皇', '天穹龙帝']);
  assert.equal(TD.LEVEL_CONTEXTS[1].enemies.wisp.name, '水灵');
  assert.equal(TD.LEVEL_CONTEXTS[1].enemies.runner.name, '潮刃');
  assert.equal(TD.LEVEL_CONTEXTS[3].enemies.boss.name, '夜魇伯爵');
  assert.equal(TD.LEVEL_CONTEXTS[3].enemies.runner.name, '影蝠');
  assert.equal(TD.LEVEL_CONTEXTS[5].enemies.boss.name, '天穹龙帝');
  assert.equal(TD.LEVEL_CONTEXTS[5].enemies.runner.name, '逐光');
  assert.equal(TD.LEVEL_CONTEXTS[5].enemies.boss.color, '#ffcf6b');
  for (let i = 0; i < TD.LEVEL_CONTEXTS.length; i++) {
    for (let j = i + 1; j < TD.LEVEL_CONTEXTS.length; j++) {
      assert.notDeepEqual(TD.LEVEL_CONTEXTS[i].pathPoints, TD.LEVEL_CONTEXTS[j].pathPoints);
    }
  }
  assert.equal(TD.getLevelContext('unknown').id, 'forest');
  assert.equal(new TD.Engine().context.id, 'forest');
  assert.equal(new TD.Engine().mode, 'campaign');
  assert.equal(new TD.Engine('volcano').gold, 330);
  assert.equal(new TD.Engine(TD.getLevelContext('glacier')).lives, 16);
  assert.equal(new TD.Engine('sky').gold, 380);
});

test('每张地图的路径、可建造格位与波次数据自洽', () => {
  for (const ctx of TD.LEVEL_CONTEXTS) {
    const start = ctx.pointAtDistance(0);
    const end = ctx.pointAtDistance(ctx.pathLength);
    assert.deepEqual({ x: start.x, y: start.y }, ctx.pathPoints[0]);
    assert.deepEqual({ x: end.x, y: end.y }, ctx.pathPoints[ctx.pathPoints.length - 1]);
    for (const tile of ctx.buildable) {
      assert.ok(ctx.distanceToPath(tile.x, tile.y) >= 56);
      assert.equal(ctx.isBuildable(tile.index), true);
      assert.equal(ctx.buildableByIndex[tile.index], tile);
    }
    for (let i = 0; i < ctx.waves.length; i++) {
      const events = ctx.getWaveEvents(i);
      assert.equal(events.length, ctx.getWaveTotal(i));
      assert.equal(events.length, ctx.waveTotals[i]);
      for (let j = 1; j < events.length; j++) assert.ok(events[j].time >= events[j - 1].time);
      const previewTotal = ctx.getWavePreview(i).reduce((sum, item) => sum + item.count, 0);
      assert.equal(previewTotal, events.length);
      assert.ok(events.every(ev => ev.hp > 0));
      assert.ok(ctx.getClearBonus(i) > 0);
      assert.ok(ctx.getWaveEvents(i).length === events.length);
    }
    const finalEvents = ctx.getWaveEvents(ctx.waves.length - 1);
    const boss = finalEvents.find(ev => ev.type === 'boss');
    assert.ok(boss, ctx.id + ' 最后一波应该有首领');
    assert.ok(boss.hp > 3000);
    assert.equal(ctx.getEarlyBonus(10), 20);
  }
});

test('熔火裂谷：15 波完整通关回归', () => {
  const plan = plans.volcano;
  const e = playPlan('volcano', plan);
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 15);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.equal(e.context.id, 'volcano');
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 15);
});

test('霜渊极境：18 波完整通关回归', () => {
  const plan = plans.glacier;
  const e = playPlan('glacier', plan);
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 18);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.equal(e.context.id, 'glacier');
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 18);
});

test('其他地图上的非法格位与初始资源使用关卡上下文', () => {
  const e = new TD.Engine('volcano');
  assert.equal(e.gold, 330);
  assert.equal(e.buildTower('arrow', 20).reason, 'invalid');
  assert.equal(e.buildTower('arrow', 61).ok, true);
  assert.equal(e.gold, 260);
  e.startWave();
  tickUntil(e, x => x.phase === 'intermission', 60);
  assert.equal(e.intermissionLeft, 12);
  const g = new TD.Engine('glacier');
  g.startWave();
  tickUntil(g, x => x.phase === 'intermission', 60);
  assert.equal(g.intermissionLeft, 10);
  assert.equal(g.getEarlyBonus(), 20);
});

test('潮汐浅湾：14 波完整通关回归', () => {
  const plan = plans.tide;
  const e = playPlan('tide', plan);
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 14);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.equal(e.context.id, 'tide');
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 14);
});

test('月蚀古堡：16 波完整通关回归', () => {
  const plan = plans.moon;
  const e = playPlan('moon', plan);
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 16);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.equal(e.context.id, 'moon');
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 16);
});

test('苍穹星桥：20 波完整通关回归', () => {
  const plan = plans.sky;
  const e = playPlan('sky', plan);
  assert.equal(e.phase, 'victory');
  assert.equal(e.wavesCleared, 20);
  assert.ok(e.lives > 0);
  assert.equal(e.bossKills, 1);
  assert.equal(e.context.id, 'sky');
  assert.equal(e.events.filter(ev => ev.type === 'waveClear').length, 20);
});

test('无尽模式：六张地图都会在战役波次后继续生成且首领每 5 轮出现', () => {
  for (const ctx of TD.LEVEL_CONTEXTS) {
    const e = new TD.Engine(ctx, { mode: 'endless' });
    const base = ctx.waves.length;
    assert.equal(e.mode, 'endless');
    assert.equal(e.getMaxWaves(), Infinity);
    assert.equal(e.getWaveName(0), ctx.waves[0].name);
    assert.equal(e.getWaveName(base), '无尽试炼 · 第 1 轮');
    assert.equal(e.getWaveName(base + 4), '无尽试炼 · 第 5 轮 · 首领');
    assert.equal(e.getWaveName(base + 9), '无尽试炼 · 第 10 轮 · 首领');

    const firstGenerated = e.getWaveEvents(base);
    const bossWave = e.getWaveEvents(base + 4);
    const laterBossWave = e.getWaveEvents(base + 9);
    assert.equal(firstGenerated.length, e.getWaveTotal(base));
    assert.equal(firstGenerated.length, e.getWavePreview(base).reduce((sum, item) => sum + item.count, 0));
    assert.equal(bossWave.filter(ev => ev.type === 'boss').length, 1);
    assert.ok(laterBossWave.some(ev => ev.type === 'boss'));
    assert.ok(laterBossWave.find(ev => ev.type === 'boss').hp > bossWave.find(ev => ev.type === 'boss').hp);
    assert.ok(e.getWaveTotal(base + 5) > e.getWaveTotal(base));

    // 返回给调用方的数组是副本，不能被外部修改缓存
    const copy = e.getWaveEvents(base);
    copy[0].hp = -1;
    assert.notEqual(e.getWaveEvents(base)[0].hp, -1);
  }
});

test('无尽模式：潮汐浅湾可以越过 14 波继续到更多轮并最终结算', () => {
  const plan = plans.tide;
  const e = playPlan('tide', plan, { mode: 'endless' });
  assert.equal(e.phase, 'defeat');
  assert.ok(e.wavesCleared > 14, '应该越过全部战役波次');
  assert.equal(e.events.filter(ev => ev.type === 'victory').length, 0);
  const starts = e.events.filter(ev => ev.type === 'waveStart');
  assert.ok(starts.some(ev => ev.index >= 14));
  const lastStart = starts[starts.length - 1];
  assert.match(e.getWaveName(lastStart.index), /^无尽试炼/);
  assert.ok(e.bossKills > 1, '无尽阶段还会遇到多个首领');
  const chosen = e.events.filter(ev => ev.type === 'blessingChosen');
  assert.ok(chosen.length > 0, '无尽首领轮后应会选择祝福');
  assert.equal(chosen[0].wavesCleared, 14 + 5);
  assert.ok(Object.values(e.blessings).some(n => n > 0));
  e.reset();
  assert.equal(e.mode, 'endless');
  assert.equal(e.phase, 'prep');
  assert.equal(e.wavesCleared, 0);
  assert.equal(e.getMaxWaves(), Infinity);
  assert.deepEqual(e.blessings, {});
  assert.equal(e.pendingBlessing, null);
});

test('无尽祝福：选择前暂停倒计时并阻止开波，三选一后恢复', () => {
  const e = new TD.Engine('tide', { mode: 'endless' });
  const base = e.context.waves.length;
  e.phase = 'intermission';
  e.wavesCleared = base + 5;
  e.waveIndex = base + 5;
  e.intermissionLeft = e.context.intermissionTime;
  const offers = e.rollBlessingOffers();
  assert.equal(offers.length, 3);
  assert.equal(new Set(offers).size, 3);
  assert.ok(offers.every(id => TD.getBlessing(id)));
  e.pendingBlessing = offers.slice();

  const before = e.intermissionLeft;
  e.tick(DT);
  assert.equal(e.intermissionLeft, before);
  assert.equal(e.getEarlyBonus(), 0);
  assert.equal(e.startWave().reason, 'blessing');
  assert.equal(e.chooseBlessing('not-a-blessing').ok, false);
  assert.deepEqual(e.pendingBlessing, offers);

  const picked = offers[0];
  const result = e.chooseBlessing(picked);
  assert.equal(result.ok, true);
  assert.equal(e.blessings[picked], 1);
  assert.equal(e.pendingBlessing, null);
  assert.equal(e.intermissionLeft, e.context.intermissionTime);
  assert.equal(e.events.at(-1).type, 'blessingChosen');
  assert.equal(e.events.at(-1).wavesCleared, base + 5);
  assert.equal(e.startWave().ok, true);
  assert.equal(e.phase, 'wave');
  assert.equal(e.chooseBlessing(picked).ok, false);
});

test('无尽祝福：塔属性、减速、连锁、赏金与星核修复生效', () => {
  const e = new TD.Engine('tide', { mode: 'endless' });
  e.blessings = {
    arrow_fury: 2, frost_deep: 1, frost_long: 1, cannon_blast: 1, cannon_radius: 1,
    tesla_chain: 1, tesla_might: 1, tower_range: 1, cooldown: 1, bounty: 1
  };
  const arrow = e.getTowerRuntimeStats('arrow', 1);
  const frost = e.getTowerRuntimeStats('frost', 1);
  const cannon = e.getTowerRuntimeStats('cannon', 1);
  const tesla = e.getTowerRuntimeStats('tesla', 1);
  const baseArrow = TD.TOWERS.arrow.levels[0];
  const baseFrost = TD.TOWERS.frost.levels[0];
  const baseCannon = TD.TOWERS.cannon.levels[0];
  const baseTesla = TD.TOWERS.tesla.levels[0];
  assert.ok(Math.abs(arrow.damage - baseArrow.damage * 1.3) < 1e-9);
  assert.ok(Math.abs(arrow.range - baseArrow.range * 1.08) < 1e-9);
  assert.ok(Math.abs(arrow.cooldown - baseArrow.cooldown * 0.92) < 1e-9);
  assert.ok(frost.slow > baseFrost.slow);
  assert.ok(frost.slowDuration > baseFrost.slowDuration);
  assert.ok(cannon.damage > baseCannon.damage);
  assert.ok(cannon.splash > baseCannon.splash);
  assert.equal(tesla.chains, baseTesla.chains + 1);
  assert.ok(tesla.damage > baseTesla.damage);
  assert.ok(e.getTowerRuntimeStats('freeze', 1) === null);

  e.gold = 0;
  e.score = 0;
  e.killEnemy({ alive: true, reward: 100, boss: false, type: 'wisp', x: 0, y: 0, radius: 13 }, { source: 'test' });
  assert.equal(e.gold, 115);
  assert.equal(e.score, 115);

  const heal = new TD.Engine('tide', { mode: 'endless' });
  heal.phase = 'intermission';
  heal.wavesCleared = heal.context.waves.length + 5;
  heal.waveIndex = heal.wavesCleared;
  heal.lives = 5;
  heal.pendingBlessing = ['core_heal'];
  assert.equal(heal.chooseBlessing('core_heal').ok, true);
  assert.equal(heal.lives, 7);
  assert.equal(heal.blessings.core_heal, 1);
});

test('无尽敌人词缀：六张地图按轮次轮换，事件携带词缀', () => {
  assert.equal(TD.ENEMY_AFFIXES.length, 6);
  assert.equal(new Set(TD.ENEMY_AFFIXES.map(a => a.id)).size, 6);
  assert.ok(TD.ENEMY_AFFIXES.every(a => TD.getAffix(a.id) === a));
  assert.equal(TD.getAffix('not-an-affix'), null);
  for (const ctx of TD.LEVEL_CONTEXTS) {
    const e = new TD.Engine(ctx, { mode: 'endless' });
    const base = ctx.waves.length;
    assert.equal(e.getWaveAffix(0), null);
    assert.equal(e.getWaveAffix(base - 1), null);
    const expected = ['swift', 'armored', 'regen', 'warded', 'coldblood', 'frenzy', 'swift'];
    expected.forEach((id, i) => assert.equal(e.getWaveAffix(base + i), id));
    for (const ev of e.getWaveEvents(base)) assert.equal(ev.affix, 'swift');
    assert.ok(e.getWaveEvents(base + 4).some(ev => ev.type === 'boss' && ev.affix === 'coldblood'));
    assert.equal(e.getWaveEvents(0).some(ev => 'affix' in ev && ev.affix), false);
  }
});

test('无尽敌人词缀：疾行、坚甲、再生、星盾、冰抗与狂怒效果生效', () => {
  const baseWisp = new TD.Engine('tide').context.enemies.wisp;

  const swift = new TD.Engine('tide', { mode: 'endless' });
  swift.spawnEnemy({ type: 'wisp', hp: 1000, affix: 'swift' });
  const swiftEnemy = swift.enemies[0];
  assert.ok(Math.abs(swiftEnemy.speed - baseWisp.speed * 1.18) < 1e-9);
  assert.equal(swiftEnemy.affix, 'swift');

  const armored = new TD.Engine('tide', { mode: 'endless' });
  armored.spawnEnemy({ type: 'wisp', hp: 1000, affix: 'armored' });
  const armoredEnemy = armored.enemies[0];
  assert.equal(armoredEnemy.armor, baseWisp.armor + 3);
  armored.applyDamage(armoredEnemy, 100);
  assert.equal(armoredEnemy.hp, 1000 - (100 - (baseWisp.armor + 3)));

  const regen = new TD.Engine('tide', { mode: 'endless' });
  regen.spawnEnemy({ type: 'wisp', hp: 50, affix: 'regen' });
  const regenEnemy = regen.enemies[0];
  regenEnemy.maxHp = 100;
  regen.updateEnemies(1);
  assert.ok(Math.abs(regenEnemy.hp - 52) < 1e-9);

  const warded = new TD.Engine('tide', { mode: 'endless' });
  warded.spawnEnemy({ type: 'wisp', hp: 1000, affix: 'warded' });
  const wardedEnemy = warded.enemies[0];
  warded.applyDamage(wardedEnemy, 100);
  assert.equal(wardedEnemy.hp, 1000 - Math.round(100 * 0.85));

  const cold = new TD.Engine('tide', { mode: 'endless' });
  cold.spawnEnemy({ type: 'wisp', hp: 100, affix: 'coldblood' });
  const coldEnemy = cold.enemies[0];
  cold.applySlow(coldEnemy, 0.4, 1.5);
  assert.equal(coldEnemy.slowPct, 0.2);

  const frenzy = new TD.Engine('tide', { mode: 'endless' });
  frenzy.spawnEnemy({ type: 'wisp', hp: 40, affix: 'frenzy' });
  const frenzyEnemy = frenzy.enemies[0];
  frenzyEnemy.maxHp = 100;
  frenzy.updateEnemies(0.1);
  assert.ok(Math.abs(frenzyEnemy.dist - baseWisp.speed * 1.3 * 0.1) < 1e-9);
  frenzyEnemy.hp = 60;
  frenzyEnemy.dist = 0;
  frenzy.updateEnemies(0.1);
  assert.ok(Math.abs(frenzyEnemy.dist - baseWisp.speed * 0.1) < 1e-9);
});

test('引擎会记录建造、升级与出售动作，供下局沿用布防', () => {
  const e = new TD.Engine('tide');
  e.gold = 1000;
  assert.equal(e.buildTower('arrow', 26).ok, true);
  const tower = e.towerAtTile(26);
  assert.equal(e.upgradeTower(tower.id).ok, true);
  assert.equal(e.sellTower(tower.id).ok, true);
  assert.deepEqual(e.actions, [
    { kind: 'build', type: 'arrow', tile: 26 },
    { kind: 'upgrade', tile: 26 },
    { kind: 'sell', tile: 26 }
  ]);
  e.reset();
  assert.deepEqual(e.actions, []);
});

test('存档快照：波间导出后可以导入新引擎并继续下一波', () => {
  const e = new TD.Engine('forest');
  e.gold = 500;
  assert.equal(e.buildTower('arrow', 25).ok, true);
  assert.equal(e.buildTower('frost', 27).ok, true);
  assert.equal(e.buildTower('cannon', 52).ok, true);
  const arrow = e.towerAtTile(25);
  assert.equal(e.upgradeTower(arrow.id).ok, true);
  e.startWave();
  assert.equal(e.exportState(), null, '战斗进行中不应导出不完整状态');
  tickUntil(e, x => x.phase === 'intermission', 120);
  const snap = e.exportState();
  assert.equal(snap.phase, 'intermission');
  assert.equal(snap.waveIndex, 1);
  assert.equal(snap.towers.length, 3);
  assert.equal(snap.actions.length, 4);

  const restored = new TD.Engine('forest');
  assert.equal(restored.importState(snap), true);
  assert.deepEqual(restored.exportState(), snap);
  assert.equal(restored.phase, 'intermission');
  assert.equal(restored.waveIndex, 1);
  assert.equal(restored.towerAtTile(25).level, 2);
  assert.equal(restored.towerAtTile(52).type, 'cannon');
  assert.equal(restored.towers[0].invested, snap.towers[0].invested);
  restored.startWave();
  restored.tick(DT);
  assert.equal(restored.phase, 'wave');
  assert.equal(restored.waveIndex, 1);
  assert.equal(restored.exportState(), null);
});

test('存档快照：损坏状态不会覆盖当前对局，无尽波次也可以恢复', () => {
  const e = new TD.Engine('forest');
  e.gold = 500;
  e.buildTower('arrow', 25);
  const before = e.exportState();
  assert.equal(e.importState({ ...before, phase: 'wave' }), false);
  assert.equal(e.importState({ ...before, towers: [{ id: 1, type: 'arrow', level: 99, tileIndex: 25 }] }), false);
  assert.equal(e.importState({ ...before, towers: [{ id: 1, type: 'arrow', level: 1, tileIndex: 14 }] }), false);
  assert.deepEqual(e.exportState(), before);

  const endless = new TD.Engine('tide', { mode: 'endless' });
  const ok = endless.importState({
    version: 1,
    phase: 'intermission',
    gold: 100,
    lives: 20,
    score: 1000,
    waveIndex: 14,
    wavesCleared: 14,
    time: 100,
    totalKills: 10,
    leaked: 0,
    bossKills: 1,
    lastClearBonus: 0,
    intermissionLeft: 12,
    intermissionTotal: 12,
    nextTowerId: 1,
    nextEnemyId: 1,
    nextProjectileId: 1,
    towers: [],
    actions: []
  });
  assert.equal(ok, true);
  assert.equal(endless.waveIndex, 14);
  assert.equal(endless.getWaveName(endless.waveIndex), '无尽试炼 · 第 1 轮');
  assert.equal(endless.mode, 'endless');
});

test('存档快照：已选祝福与待选的三选一都会随存档恢复', () => {
  const e = new TD.Engine('tide', { mode: 'endless' });
  e.phase = 'intermission';
  e.wavesCleared = 19;
  e.waveIndex = 19;
  e.intermissionLeft = e.context.intermissionTime;
  e.blessings = { arrow_fury: 2 };
  e.pendingBlessing = ['tesla_chain', 'cooldown', 'core_heal'];
  e.blessingOfferCount = 4;
  const snap = e.exportState();

  const restored = new TD.Engine('tide', { mode: 'endless' });
  assert.equal(restored.importState(snap), true);
  assert.deepEqual(restored.exportState(), snap);
  assert.deepEqual(restored.blessings, { arrow_fury: 2 });
  assert.deepEqual(restored.pendingBlessing, ['tesla_chain', 'cooldown', 'core_heal']);
  assert.equal(restored.blessingOfferCount, 4);
  assert.equal(restored.getTowerRuntimeStats('arrow', 1).damage, e.getTowerRuntimeStats('arrow', 1).damage);
  assert.equal(restored.startWave().reason, 'blessing');
  assert.equal(restored.chooseBlessing('cooldown').ok, true);
  assert.equal(restored.blessings.cooldown, 1);
  assert.equal(restored.pendingBlessing, null);
  assert.ok(restored.getTowerRuntimeStats('arrow', 1).cooldown < e.getTowerRuntimeStats('arrow', 1).cooldown);
  assert.equal(restored.startWave().ok, true);

  const bad = new TD.Engine('tide', { mode: 'endless' });
  assert.equal(bad.importState({ ...snap, blessings: { not_a_blessing: 1 } }), false);
  assert.equal(bad.importState({ ...snap, pendingBlessing: ['cooldown', 'cooldown'] }), false);
});

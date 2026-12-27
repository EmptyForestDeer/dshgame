/*
 * 星野守卫 · 游戏数据与规则引擎
 * 纯 JavaScript，无任何依赖；浏览器与 Node 测试共用。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TD = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const WORLD = { width: 960, height: 640, tile: 80, cols: 12, rows: 8 };
  const STARTING_GOLD = 300;
  const STARTING_LIVES = 20;
  const INTERMISSION_TIME = 12;
  const EARLY_CALL_BONUS_PER_SEC = 2;
  const SELL_RATE = 0.7;
  const CHAIN_RANGE = 128;
  const CHAIN_FALLOFF = 0.72;
  const MAX_LEVEL = 3;
  const WAVE_HP_GROWTH = 0.13;

  /* ------------------------------------------------------------------ */
  /* 地图几何：每条路径都有独立的长度、采样点与可建造格位                  */
  /* ------------------------------------------------------------------ */

  function distanceToSegment(px, py, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
  }

  /**
   * 由一组折线顶点生成一张地图的路径与可建造格位。
   * 每张地图各自持有闭包函数，互不影响。
   */
  function createGeometry(rawPoints) {
    const pathPoints = rawPoints.map(p => ({ x: p.x, y: p.y }));
    const pathSegments = [];
    let pathLength = 0;
    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      pathSegments.push({
        a, b, dx, dy, length,
        start: pathLength,
        end: pathLength + length,
        angle: Math.atan2(dy, dx)
      });
      pathLength += length;
    }

    function pointAtDistance(d) {
      if (d <= 0) {
        return { x: pathPoints[0].x, y: pathPoints[0].y, angle: pathSegments[0].angle };
      }
      if (d >= pathLength) {
        const last = pathPoints[pathPoints.length - 1];
        return { x: last.x, y: last.y, angle: pathSegments[pathSegments.length - 1].angle };
      }
      for (const seg of pathSegments) {
        if (d <= seg.end) {
          const t = (d - seg.start) / seg.length;
          return {
            x: seg.a.x + seg.dx * t,
            y: seg.a.y + seg.dy * t,
            angle: seg.angle
          };
        }
      }
      const last = pathPoints[pathPoints.length - 1];
      return { x: last.x, y: last.y, angle: 0 };
    }

    function distanceToPath(x, y) {
      let best = Infinity;
      for (let i = 0; i < pathPoints.length - 1; i++) {
        const d = distanceToSegment(x, y, pathPoints[i], pathPoints[i + 1]);
        if (d < best) best = d;
      }
      return best;
    }

    const buildable = [];
    const buildableByIndex = Object.create(null);
    for (let r = 0; r < WORLD.rows; r++) {
      for (let c = 0; c < WORLD.cols; c++) {
        const x = c * WORLD.tile + WORLD.tile / 2;
        const y = r * WORLD.tile + WORLD.tile / 2;
        if (distanceToPath(x, y) >= 56) {
          const tile = { index: r * WORLD.cols + c, c, r, x, y };
          buildable.push(tile);
          buildableByIndex[tile.index] = tile;
        }
      }
    }

    return {
      pathPoints, pathSegments, pathLength,
      pointAtDistance, distanceToPath, buildable, buildableByIndex
    };
  }

  function tileIndexFromPoint(x, y) {
    const c = Math.floor(x / WORLD.tile);
    const r = Math.floor(y / WORLD.tile);
    if (c < 0 || r < 0 || c >= WORLD.cols || r >= WORLD.rows) return -1;
    return r * WORLD.cols + c;
  }

  /* ------------------------------------------------------------------ */
  /* 防御塔                                                              */
  /* ------------------------------------------------------------------ */

  const TOWERS = {
    arrow: {
      id: 'arrow',
      name: '星矢塔',
      short: '星矢',
      title: '高速单体',
      description: '轻巧而可靠，优先射击跑在最前面的敌人。',
      cost: 70,
      color: '#5fe7c1',
      accent: '#c9fff0',
      hotkey: '1',
      upgradeCosts: [60, 110],
      levels: [
        { damage: 18, range: 136, cooldown: 0.50, projectileSpeed: 760 },
        { damage: 30, range: 150, cooldown: 0.43, projectileSpeed: 820 },
        { damage: 48, range: 166, cooldown: 0.36, projectileSpeed: 900 }
      ]
    },
    frost: {
      id: 'frost',
      name: '霜晶塔',
      short: '霜晶',
      title: '冰缓控场',
      description: '冰晶减速命中目标；升到高阶后还能冻结周围敌人。',
      cost: 90,
      color: '#67d7ff',
      accent: '#d5f8ff',
      hotkey: '2',
      upgradeCosts: [80, 130],
      levels: [
        { damage: 10, range: 120, cooldown: 0.85, projectileSpeed: 560, slow: 0.30, slowDuration: 1.8, splash: 0 },
        { damage: 16, range: 132, cooldown: 0.80, projectileSpeed: 600, slow: 0.35, slowDuration: 2.2, splash: 46 },
        { damage: 26, range: 146, cooldown: 0.72, projectileSpeed: 660, slow: 0.45, slowDuration: 2.6, splash: 66 }
      ]
    },
    cannon: {
      id: 'cannon',
      name: '烈焰炮',
      short: '烈焰',
      title: '范围爆破',
      description: '炮弹落地后爆炸，对聚集的敌群造成溅射伤害。',
      cost: 120,
      color: '#ff9d5c',
      accent: '#ffe0b8',
      hotkey: '3',
      upgradeCosts: [100, 160],
      levels: [
        { damage: 46, range: 148, cooldown: 1.8, projectileSpeed: 430, splash: 56 },
        { damage: 76, range: 160, cooldown: 1.7, projectileSpeed: 460, splash: 68 },
        { damage: 118, range: 176, cooldown: 1.55, projectileSpeed: 500, splash: 82 }
      ]
    },
    tesla: {
      id: 'tesla',
      name: '雷链塔',
      short: '雷链',
      title: '连锁闪电',
      description: '闪电在敌人之间跳跃，适合收割成群的蚀影。',
      cost: 150,
      color: '#b495ff',
      accent: '#efe4ff',
      hotkey: '4',
      upgradeCosts: [130, 200],
      levels: [
        { damage: 30, range: 128, cooldown: 1.05, chains: 3 },
        { damage: 46, range: 140, cooldown: 0.95, chains: 4 },
        { damage: 68, range: 154, cooldown: 0.85, chains: 5 }
      ]
    }
  };

  const TOWER_ORDER = ['arrow', 'frost', 'cannon', 'tesla'];

  function getTowerStats(typeId, level) {
    const def = TOWERS[typeId];
    if (!def) return null;
    return def.levels[Math.max(1, Math.min(MAX_LEVEL, level)) - 1];
  }

  function getUpgradeCost(typeId, level) {
    const def = TOWERS[typeId];
    if (!def || level >= MAX_LEVEL) return null;
    return def.upgradeCosts[level - 1];
  }

  function getTowerInvested(typeId, level) {
    const def = TOWERS[typeId];
    if (!def) return 0;
    let total = def.cost;
    for (let i = 0; i < level - 1; i++) total += def.upgradeCosts[i];
    return total;
  }

  function getSellValue(typeId, level) {
    return Math.floor(getTowerInvested(typeId, level) * SELL_RATE);
  }

  /* ------------------------------------------------------------------ */
  /* 敌人                                                                */
  /* ------------------------------------------------------------------ */

  const ENEMIES = {
    wisp: {
      id: 'wisp', name: '蚀影', description: '成群结队的游荡者',
      hp: 62, speed: 52, reward: 9, life: 1, radius: 13, armor: 0, color: '#b083ff'
    },
    runner: {
      id: 'runner', name: '疾影', description: '速度极快的突袭者',
      hp: 40, speed: 96, reward: 7, life: 1, radius: 11, armor: 0, color: '#ff8a8a'
    },
    brute: {
      id: 'brute', name: '岩傀', description: '皮糙肉厚的重装敌人',
      hp: 260, speed: 34, reward: 22, life: 2, radius: 22, armor: 2, color: '#c8a16e'
    },
    shield: {
      id: 'shield', name: '晶卫', description: '晶甲护身，减免每次伤害',
      hp: 145, speed: 46, reward: 16, life: 2, radius: 17, armor: 5, color: '#5bd7ff'
    },
    boss: {
      id: 'boss', name: '渊主', description: '终焉之夜的统领',
      hp: 1450, speed: 27, reward: 160, life: 10, radius: 30, armor: 4, color: '#ff5c76', boss: true
    }
  };

  const ENEMY_ORDER = ['wisp', 'runner', 'brute', 'shield', 'boss'];

  /* ------------------------------------------------------------------ */
  /* 无尽模式 · 轮回祝福                                                  */
  /* ------------------------------------------------------------------ */

  const BLESSINGS = [
    { id: 'arrow_fury', name: '星矢狂热', glyph: '矢', color: '#6ce8c4', maxStacks: 4, description: '星矢塔伤害 +15%' },
    { id: 'frost_deep', name: '彻骨寒霜', glyph: '寒', color: '#67d7ff', maxStacks: 3, description: '霜晶塔减速效果 +5%' },
    { id: 'frost_long', name: '寒潮绵延', glyph: '霜', color: '#8bd7ff', maxStacks: 3, description: '霜晶塔减速持续时间 +25%' },
    { id: 'cannon_blast', name: '烈焰增幅', glyph: '焰', color: '#ff9d5c', maxStacks: 4, description: '烈焰炮伤害 +15%' },
    { id: 'cannon_radius', name: '爆裂回响', glyph: '爆', color: '#ffbe7a', maxStacks: 3, description: '烈焰炮溅射范围 +20%' },
    { id: 'tesla_chain', name: '雷网扩张', glyph: '链', color: '#b495ff', maxStacks: 3, description: '雷链塔连锁目标 +1' },
    { id: 'tesla_might', name: '雷霆增幅', glyph: '雷', color: '#c7a8ff', maxStacks: 4, description: '雷链塔伤害 +15%' },
    { id: 'tower_range', name: '星域扩张', glyph: '域', color: '#ffd166', maxStacks: 3, description: '所有防御塔射程 +8%' },
    { id: 'cooldown', name: '疾风装填', glyph: '速', color: '#8af5d6', maxStacks: 3, description: '所有防御塔攻击速度 +8%' },
    { id: 'bounty', name: '星海赏金', glyph: '财', color: '#ffd166', maxStacks: 3, description: '击杀获得星币与得分 +15%' },
    { id: 'core_heal', name: '星核回响', glyph: '核', color: '#ffb3c8', maxStacks: 99, description: '立即恢复 2 枚星核（可重复选择）' }
  ];
  const BLESSING_BY_ID = Object.create(null);
  for (const blessing of BLESSINGS) BLESSING_BY_ID[blessing.id] = blessing;

  function getBlessing(id) {
    return BLESSING_BY_ID[id] || null;
  }

  /* ------------------------------------------------------------------ */
  /* 无尽模式 · 敌人词缀                                                  */
  /* ------------------------------------------------------------------ */

  const ENEMY_AFFIXES = [
    { id: 'swift', name: '疾行', glyph: '疾', color: '#7fe8ff', description: '敌人移动速度 +18%' },
    { id: 'armored', name: '坚甲', glyph: '甲', color: '#ffd166', description: '敌人护甲 +3' },
    { id: 'regen', name: '再生', glyph: '生', color: '#8cf0a8', description: '敌人每秒恢复 2% 最大生命' },
    { id: 'warded', name: '星盾', glyph: '盾', color: '#b495ff', description: '敌人受到伤害减免 15%' },
    { id: 'coldblood', name: '冰抗', glyph: '冰', color: '#8bd7ff', description: '减速效果减半' },
    { id: 'frenzy', name: '狂怒', glyph: '怒', color: '#ff8a8a', description: '生命低于 50% 时移动速度 +30%' }
  ];
  const ENEMY_AFFIX_BY_ID = Object.create(null);
  for (const affix of ENEMY_AFFIXES) ENEMY_AFFIX_BY_ID[affix.id] = affix;

  function getAffix(id) {
    return ENEMY_AFFIX_BY_ID[id] || null;
  }

  /* ------------------------------------------------------------------ */
  /* 波次                                                                */
  /* ------------------------------------------------------------------ */

  const FOREST_WAVES = [
    {
      name: '暮色试探',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '疾影初现',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '双生潮汐',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '岩傀初醒',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '霜晶卫队',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '铁壁推进',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '群影狂潮',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '岩甲交错',
      groups: [
        { type: 'brute', count: 4, interval: 1.9, delay: 0.3 },
        { type: 'runner', count: 12, interval: 0.32, delay: 3.4 },
        { type: 'shield', count: 6, interval: 0.90, delay: 6.0 }
      ]
    },
    {
      name: '星潮压境',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '暗潮汹涌',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '终焉前夜',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '终焉之夜',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 4, interval: 2.4, delay: 2.9 },
        { type: 'shield', count: 6, interval: 1.1, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.32, delay: 7.0 },
        { type: 'wisp', count: 16, interval: 0.40, delay: 9.0 }
      ]
    }
  ];

  const VOLCANO_WAVES = [
    {
      name: '火种初燃',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '火星四溅',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '炽羽掠空',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '熔岩苏醒',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '赤晶列阵',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '铁流滚滚',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '爆裂回廊',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '熔岩巨兽',
      groups: [
        { type: 'brute', count: 5, interval: 1.8, delay: 0.3 },
        { type: 'shield', count: 6, interval: 1.0, delay: 2.4 },
        { type: 'wisp', count: 12, interval: 0.45, delay: 6.0 }
      ]
    },
    {
      name: '炽焰浪潮',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '焦土行军',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '熔火风暴',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '炎心守卫',
      groups: [
        { type: 'brute', count: 7, interval: 1.5, delay: 0.3 },
        { type: 'shield', count: 8, interval: 0.85, delay: 2.5 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.0 },
        { type: 'wisp', count: 16, interval: 0.35, delay: 8.5 }
      ]
    },
    {
      name: '烈焰之潮',
      groups: [
        { type: 'wisp', count: 24, interval: 0.30, delay: 0.3 },
        { type: 'runner', count: 18, interval: 0.27, delay: 4.0 },
        { type: 'shield', count: 10, interval: 0.75, delay: 7.0 },
        { type: 'brute', count: 6, interval: 1.6, delay: 9.0 }
      ]
    },
    {
      name: '炼狱前奏',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 8, interval: 1.4, delay: 2.2 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.0 },
        { type: 'wisp', count: 22, interval: 0.30, delay: 8.5 }
      ]
    },
    {
      name: '熔核降临',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 5, interval: 2.2, delay: 2.9 },
        { type: 'shield', count: 8, interval: 1.0, delay: 4.2 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.5 },
        { type: 'wisp', count: 20, interval: 0.35, delay: 8.5 }
      ]
    }
  ];

  const GLACIER_WAVES = [
    {
      name: '初霜',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '寒风',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '冰刃舞',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '雪傀苏醒',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '寒晶卫队',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '冰封铁壁',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '霜魂狂潮',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '极光交错',
      groups: [
        { type: 'brute', count: 4, interval: 1.9, delay: 0.3 },
        { type: 'runner', count: 12, interval: 0.32, delay: 3.4 },
        { type: 'shield', count: 6, interval: 0.90, delay: 6.0 }
      ]
    },
    {
      name: '雪暴压境',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '永冻寒流',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '冰晶风暴',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '霜渊守卫',
      groups: [
        { type: 'brute', count: 7, interval: 1.5, delay: 0.3 },
        { type: 'shield', count: 8, interval: 0.85, delay: 2.5 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.0 },
        { type: 'wisp', count: 16, interval: 0.35, delay: 8.5 }
      ]
    },
    {
      name: '极夜寒潮',
      groups: [
        { type: 'wisp', count: 24, interval: 0.30, delay: 0.3 },
        { type: 'runner', count: 18, interval: 0.27, delay: 4.0 },
        { type: 'shield', count: 10, interval: 0.75, delay: 7.0 },
        { type: 'brute', count: 6, interval: 1.6, delay: 9.0 }
      ]
    },
    {
      name: '冰封回廊',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 8, interval: 1.4, delay: 2.2 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.0 },
        { type: 'wisp', count: 22, interval: 0.30, delay: 8.5 }
      ]
    },
    {
      name: '霜华肆虐',
      groups: [
        { type: 'brute', count: 10, interval: 1.35, delay: 0.3 },
        { type: 'shield', count: 10, interval: 0.70, delay: 3.0 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.5 },
        { type: 'wisp', count: 24, interval: 0.30, delay: 9.0 }
      ]
    },
    {
      name: '极寒炼狱',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 10, interval: 1.3, delay: 2.2 },
        { type: 'runner', count: 24, interval: 0.22, delay: 5.0 },
        { type: 'wisp', count: 28, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '终焉前夜',
      groups: [
        { type: 'shield', count: 14, interval: 0.60, delay: 0.3 },
        { type: 'brute', count: 12, interval: 1.25, delay: 2.0 },
        { type: 'runner', count: 26, interval: 0.22, delay: 4.6 },
        { type: 'wisp', count: 30, interval: 0.28, delay: 8.0 }
      ]
    },
    {
      name: '霜渊女皇',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 6, interval: 2.2, delay: 2.9 },
        { type: 'shield', count: 10, interval: 1.0, delay: 4.2 },
        { type: 'runner', count: 20, interval: 0.30, delay: 6.5 },
        { type: 'wisp', count: 24, interval: 0.35, delay: 8.5 }
      ]
    }
  ];

  const TIDE_WAVES = [
    {
      name: '潮声初起',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '浪影随行',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '飞鱼跃浪',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '礁傀浮现',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '珊甲列阵',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '潮涌不息',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '泡沫狂潮',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '漩涡回响',
      groups: [
        { type: 'brute', count: 4, interval: 1.9, delay: 0.3 },
        { type: 'runner', count: 12, interval: 0.32, delay: 3.4 },
        { type: 'shield', count: 6, interval: 0.90, delay: 6.0 }
      ]
    },
    {
      name: '碧浪压境',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '海妖之歌',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '潮汐风暴',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '浅湾守卫',
      groups: [
        { type: 'brute', count: 7, interval: 1.5, delay: 0.3 },
        { type: 'shield', count: 8, interval: 0.85, delay: 2.5 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.0 },
        { type: 'wisp', count: 16, interval: 0.35, delay: 8.5 }
      ]
    },
    {
      name: '万潮归一',
      groups: [
        { type: 'wisp', count: 24, interval: 0.30, delay: 0.3 },
        { type: 'runner', count: 18, interval: 0.27, delay: 4.0 },
        { type: 'shield', count: 10, interval: 0.75, delay: 7.0 },
        { type: 'brute', count: 6, interval: 1.6, delay: 9.0 }
      ]
    },
    {
      name: '巨妖苏醒',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 4, interval: 2.2, delay: 2.9 },
        { type: 'shield', count: 6, interval: 1.0, delay: 4.2 },
        { type: 'runner', count: 14, interval: 0.30, delay: 6.5 },
        { type: 'wisp', count: 18, interval: 0.35, delay: 8.5 }
      ]
    }
  ];

  const MOON_WAVES = [
    {
      name: '暮钟低语',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '幽火游荡',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '影蝠掠过',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '石像苏醒',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '银甲卫队',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '古堡回廊',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '幽影狂潮',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '月下猎宴',
      groups: [
        { type: 'brute', count: 4, interval: 1.9, delay: 0.3 },
        { type: 'runner', count: 12, interval: 0.32, delay: 3.4 },
        { type: 'shield', count: 6, interval: 0.90, delay: 6.0 }
      ]
    },
    {
      name: '猩红压境',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '暗夜咏叹',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '血月风暴',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '古堡守卫',
      groups: [
        { type: 'brute', count: 7, interval: 1.5, delay: 0.3 },
        { type: 'shield', count: 8, interval: 0.85, delay: 2.5 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.0 },
        { type: 'wisp', count: 16, interval: 0.35, delay: 8.5 }
      ]
    },
    {
      name: '长夜将至',
      groups: [
        { type: 'wisp', count: 24, interval: 0.30, delay: 0.3 },
        { type: 'runner', count: 18, interval: 0.27, delay: 4.0 },
        { type: 'shield', count: 10, interval: 0.75, delay: 7.0 },
        { type: 'brute', count: 6, interval: 1.6, delay: 9.0 }
      ]
    },
    {
      name: '亡灵回廊',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 8, interval: 1.4, delay: 2.2 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.0 },
        { type: 'wisp', count: 22, interval: 0.30, delay: 8.5 }
      ]
    },
    {
      name: '夜魇前夜',
      groups: [
        { type: 'shield', count: 12, interval: 0.62, delay: 0.3 },
        { type: 'brute', count: 10, interval: 1.3, delay: 2.2 },
        { type: 'runner', count: 22, interval: 0.24, delay: 5.0 },
        { type: 'wisp', count: 24, interval: 0.30, delay: 8.5 }
      ]
    },
    {
      name: '伯爵降临',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 5, interval: 2.2, delay: 2.9 },
        { type: 'shield', count: 8, interval: 1.0, delay: 4.2 },
        { type: 'runner', count: 18, interval: 0.30, delay: 6.5 },
        { type: 'wisp', count: 20, interval: 0.35, delay: 8.5 }
      ]
    }
  ];

  const SKY_WAVES = [
    {
      name: '星桥初启',
      groups: [{ type: 'wisp', count: 8, interval: 0.85, delay: 0.3 }]
    },
    {
      name: '流星引路',
      groups: [
        { type: 'wisp', count: 8, interval: 0.70, delay: 0.2 },
        { type: 'runner', count: 5, interval: 0.55, delay: 5.5 }
      ]
    },
    {
      name: '星芒疾驰',
      groups: [
        { type: 'runner', count: 10, interval: 0.42, delay: 0.3 },
        { type: 'wisp', count: 8, interval: 0.70, delay: 4.2 }
      ]
    },
    {
      name: '云巨像苏醒',
      groups: [
        { type: 'brute', count: 2, interval: 3.0, delay: 0.5 },
        { type: 'wisp', count: 12, interval: 0.48, delay: 1.6 }
      ]
    },
    {
      name: '星甲卫队',
      groups: [
        { type: 'runner', count: 12, interval: 0.34, delay: 0.2 },
        { type: 'shield', count: 4, interval: 1.3, delay: 2.8 },
        { type: 'wisp', count: 8, interval: 0.55, delay: 6.5 }
      ]
    },
    {
      name: '云廊铁壁',
      groups: [
        { type: 'brute', count: 3, interval: 2.2, delay: 0.3 },
        { type: 'shield', count: 5, interval: 1.1, delay: 2.0 },
        { type: 'runner', count: 8, interval: 0.40, delay: 7.5 }
      ]
    },
    {
      name: '星灵狂潮',
      groups: [
        { type: 'shield', count: 6, interval: 0.95, delay: 0.3 },
        { type: 'wisp', count: 14, interval: 0.40, delay: 1.8 },
        { type: 'runner', count: 10, interval: 0.33, delay: 6.4 }
      ]
    },
    {
      name: '极光交错',
      groups: [
        { type: 'brute', count: 4, interval: 1.9, delay: 0.3 },
        { type: 'runner', count: 12, interval: 0.32, delay: 3.4 },
        { type: 'shield', count: 6, interval: 0.90, delay: 6.0 }
      ]
    },
    {
      name: '星海压境',
      groups: [
        { type: 'shield', count: 8, interval: 0.80, delay: 0.3 },
        { type: 'brute', count: 4, interval: 1.8, delay: 2.2 },
        { type: 'wisp', count: 16, interval: 0.32, delay: 4.0 },
        { type: 'runner', count: 12, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '天河倒悬',
      groups: [
        { type: 'brute', count: 6, interval: 1.6, delay: 0.3 },
        { type: 'runner', count: 14, interval: 0.30, delay: 2.5 },
        { type: 'shield', count: 8, interval: 0.80, delay: 5.0 },
        { type: 'wisp', count: 16, interval: 0.34, delay: 9.0 }
      ]
    },
    {
      name: '星陨风暴',
      groups: [
        { type: 'shield', count: 10, interval: 0.72, delay: 0.3 },
        { type: 'brute', count: 6, interval: 1.5, delay: 2.2 },
        { type: 'runner', count: 16, interval: 0.25, delay: 4.4 },
        { type: 'wisp', count: 20, interval: 0.30, delay: 7.6 }
      ]
    },
    {
      name: '云廊守卫',
      groups: [
        { type: 'brute', count: 7, interval: 1.5, delay: 0.3 },
        { type: 'shield', count: 8, interval: 0.85, delay: 2.5 },
        { type: 'runner', count: 16, interval: 0.30, delay: 6.0 },
        { type: 'wisp', count: 16, interval: 0.35, delay: 8.5 }
      ]
    },
    {
      name: '星海潮汐',
      groups: [
        { type: 'wisp', count: 24, interval: 0.30, delay: 0.3 },
        { type: 'runner', count: 18, interval: 0.27, delay: 4.0 },
        { type: 'shield', count: 10, interval: 0.75, delay: 7.0 },
        { type: 'brute', count: 6, interval: 1.6, delay: 9.0 }
      ]
    },
    {
      name: '星桥回廊',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 8, interval: 1.4, delay: 2.2 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.0 },
        { type: 'wisp', count: 22, interval: 0.30, delay: 8.5 }
      ]
    },
    {
      name: '群星陨落',
      groups: [
        { type: 'brute', count: 10, interval: 1.35, delay: 0.3 },
        { type: 'shield', count: 10, interval: 0.70, delay: 3.0 },
        { type: 'runner', count: 20, interval: 0.24, delay: 5.5 },
        { type: 'wisp', count: 24, interval: 0.30, delay: 9.0 }
      ]
    },
    {
      name: '天穹炼狱',
      groups: [
        { type: 'shield', count: 12, interval: 0.65, delay: 0.3 },
        { type: 'brute', count: 10, interval: 1.3, delay: 2.2 },
        { type: 'runner', count: 24, interval: 0.22, delay: 5.0 },
        { type: 'wisp', count: 28, interval: 0.28, delay: 8.5 }
      ]
    },
    {
      name: '星河前夜',
      groups: [
        { type: 'shield', count: 14, interval: 0.60, delay: 0.3 },
        { type: 'brute', count: 12, interval: 1.25, delay: 2.0 },
        { type: 'runner', count: 26, interval: 0.22, delay: 4.6 },
        { type: 'wisp', count: 30, interval: 0.28, delay: 8.0 }
      ]
    },
    {
      name: '苍穹裂变',
      groups: [
        { type: 'brute', count: 14, interval: 1.20, delay: 0.3 },
        { type: 'shield', count: 14, interval: 0.60, delay: 2.5 },
        { type: 'runner', count: 26, interval: 0.21, delay: 5.0 },
        { type: 'wisp', count: 30, interval: 0.27, delay: 8.5 }
      ]
    },
    {
      name: '终焉星门',
      groups: [
        { type: 'shield', count: 16, interval: 0.58, delay: 0.3 },
        { type: 'brute', count: 14, interval: 1.20, delay: 2.0 },
        { type: 'runner', count: 28, interval: 0.20, delay: 4.6 },
        { type: 'wisp', count: 32, interval: 0.26, delay: 8.0 }
      ]
    },
    {
      name: '天穹龙帝',
      groups: [
        { type: 'boss', count: 1, interval: 1, delay: 0.5 },
        { type: 'brute', count: 6, interval: 2.2, delay: 2.9 },
        { type: 'shield', count: 10, interval: 1.0, delay: 4.2 },
        { type: 'runner', count: 20, interval: 0.30, delay: 6.5 },
        { type: 'wisp', count: 24, interval: 0.35, delay: 8.5 }
      ]
    }
  ];

  /* ------------------------------------------------------------------ */
  /* 主题配色与关卡                                                       */
  /* ------------------------------------------------------------------ */

  const THEMES = {
    forest: {
      key: 'forest',
      accent: '#6ce8c4',
      accentRgb: '108,232,196',
      bg: ['#0b2631', '#081b24', '#07151d'],
      glows: [
        [70, 590, 380, 'rgba(32,137,116,0.24)'],
        [860, 70, 350, 'rgba(84,82,180,0.17)'],
        [480, 330, 450, 'rgba(19,77,84,0.2)'],
        [80, 110, 150, 'rgba(139,91,255,0.11)'],
        [944, 280, 95, 'rgba(255,209,102,0.14)']
      ],
      speckle: 'rgba(184,236,220,',
      moss: 'rgba(88,180,148,',
      grass: 'rgba(135,214,181,',
      roadShadow: 'rgba(2,9,13,0.85)',
      roadEdge: 'rgba(108,232,196,0.085)',
      roadOuter: '#22414e',
      roadA: '#264a57',
      roadB: '#1c3945',
      roadC: '#224451',
      stone: 'rgba(183,225,214,',
      dash: 'rgba(164,236,216,0.22)',
      chevron: 'rgba(130,232,206,0.16)',
      ambient: ['rgba(128,255,220,1)', 'rgba(255,224,150,1)'],
      portalGlow: 'rgba(139,91,255,0.26)',
      portalStroke: 'rgba(206,170,255,0.4)',
      portalFill: 'rgba(214,191,255,0.15)',
      coreColor: '#ffd166',
      coreLabel: 'rgba(255,231,180,0.6)'
    },
    volcano: {
      key: 'volcano',
      accent: '#ffad5c',
      accentRgb: '255,173,92',
      bg: ['#2a1616', '#1b1014', '#120b10'],
      glows: [
        [80, 570, 380, 'rgba(255,112,52,0.22)'],
        [860, 80, 340, 'rgba(255,72,92,0.16)'],
        [480, 360, 460, 'rgba(128,38,30,0.22)'],
        [40, 520, 150, 'rgba(255,150,80,0.15)'],
        [944, 360, 100, 'rgba(255,170,80,0.2)']
      ],
      speckle: 'rgba(255,215,170,',
      moss: 'rgba(255,130,70,',
      grass: 'rgba(255,160,110,',
      roadShadow: 'rgba(10,2,2,0.9)',
      roadEdge: 'rgba(255,150,80,0.11)',
      roadOuter: '#3d2625',
      roadA: '#4b2e2a',
      roadB: '#332020',
      roadC: '#402624',
      stone: 'rgba(255,196,150,',
      dash: 'rgba(255,180,110,0.2)',
      chevron: 'rgba(255,170,100,0.18)',
      ambient: ['rgba(255,160,80,1)', 'rgba(255,96,86,1)'],
      portalGlow: 'rgba(255,90,60,0.26)',
      portalStroke: 'rgba(255,170,110,0.42)',
      portalFill: 'rgba(255,190,140,0.14)',
      coreColor: '#ffb95c',
      coreLabel: 'rgba(255,223,170,0.65)'
    },
    glacier: {
      key: 'glacier',
      accent: '#8bd7ff',
      accentRgb: '139,215,255',
      bg: ['#0c2137', '#081a2c', '#06111f'],
      glows: [
        [80, 570, 380, 'rgba(60,150,210,0.2)'],
        [860, 70, 360, 'rgba(120,120,255,0.18)'],
        [480, 320, 460, 'rgba(30,80,130,0.24)'],
        [40, 120, 150, 'rgba(140,210,255,0.14)'],
        [944, 440, 100, 'rgba(160,220,255,0.18)']
      ],
      speckle: 'rgba(205,238,255,',
      moss: 'rgba(110,175,220,',
      grass: 'rgba(150,215,250,',
      roadShadow: 'rgba(2,8,16,0.9)',
      roadEdge: 'rgba(130,210,255,0.11)',
      roadOuter: '#274458',
      roadA: '#2e5168',
      roadB: '#213c52',
      roadC: '#294a60',
      stone: 'rgba(200,230,255,',
      dash: 'rgba(170,225,255,0.22)',
      chevron: 'rgba(150,220,255,0.18)',
      ambient: ['rgba(165,225,255,1)', 'rgba(255,255,255,1)'],
      portalGlow: 'rgba(90,120,255,0.26)',
      portalStroke: 'rgba(150,200,255,0.42)',
      portalFill: 'rgba(180,225,255,0.14)',
      coreColor: '#a8e2ff',
      coreLabel: 'rgba(200,236,255,0.65)'
    },
    tide: {
      key: 'tide',
      accent: '#5adbe8',
      accentRgb: '90,219,232',
      bg: ['#072b3a', '#061e2b', '#04131e'],
      glows: [
        [100, 560, 380, 'rgba(40,170,200,0.22)'],
        [860, 80, 350, 'rgba(255,200,110,0.12)'],
        [480, 330, 450, 'rgba(15,90,110,0.22)'],
        [40, 120, 160, 'rgba(100,220,255,0.14)'],
        [944, 200, 95, 'rgba(255,220,140,0.16)']
      ],
      speckle: 'rgba(190,245,255,',
      moss: 'rgba(60,170,190,',
      grass: 'rgba(120,225,220,',
      roadShadow: 'rgba(1,8,14,0.9)',
      roadEdge: 'rgba(95,220,235,0.10)',
      roadOuter: '#20434e',
      roadA: '#2a5866',
      roadB: '#1d3c49',
      roadC: '#244f5d',
      stone: 'rgba(205,235,230,',
      dash: 'rgba(160,240,250,0.22)',
      chevron: 'rgba(130,235,240,0.18)',
      ambient: ['rgba(120,245,255,1)', 'rgba(255,230,160,1)'],
      portalGlow: 'rgba(70,170,255,0.26)',
      portalStroke: 'rgba(160,230,255,0.42)',
      portalFill: 'rgba(180,240,255,0.14)',
      coreColor: '#ffd88a',
      coreLabel: 'rgba(255,235,190,0.65)'
    },
    moon: {
      key: 'moon',
      accent: '#b59bff',
      accentRgb: '181,155,255',
      bg: ['#1b1330', '#120e24', '#0b0a18'],
      glows: [
        [80, 570, 380, 'rgba(120,80,220,0.22)'],
        [860, 80, 350, 'rgba(255,170,120,0.12)'],
        [480, 330, 450, 'rgba(60,40,120,0.24)'],
        [40, 440, 160, 'rgba(180,150,255,0.14)'],
        [944, 120, 95, 'rgba(255,215,170,0.16)']
      ],
      speckle: 'rgba(225,210,255,',
      moss: 'rgba(110,80,180,',
      grass: 'rgba(170,140,235,',
      roadShadow: 'rgba(4,2,10,0.9)',
      roadEdge: 'rgba(180,150,255,0.10)',
      roadOuter: '#322a4a',
      roadA: '#40355e',
      roadB: '#2a2340',
      roadC: '#372e52',
      stone: 'rgba(220,205,255,',
      dash: 'rgba(210,190,255,0.22)',
      chevron: 'rgba(195,170,255,0.18)',
      ambient: ['rgba(190,160,255,1)', 'rgba(255,210,150,1)'],
      portalGlow: 'rgba(160,80,255,0.26)',
      portalStroke: 'rgba(220,180,255,0.42)',
      portalFill: 'rgba(225,200,255,0.14)',
      coreColor: '#ffd48a',
      coreLabel: 'rgba(255,230,190,0.65)'
    },
    sky: {
      key: 'sky',
      accent: '#f6cf7a',
      accentRgb: '246,207,122',
      bg: ['#141a3d', '#0d1230', '#080b22'],
      glows: [
        [80, 570, 380, 'rgba(110,120,255,0.2)'],
        [860, 80, 350, 'rgba(255,200,100,0.18)'],
        [480, 330, 450, 'rgba(60,70,150,0.24)'],
        [40, 120, 160, 'rgba(255,220,150,0.14)'],
        [944, 440, 95, 'rgba(255,210,120,0.2)']
      ],
      speckle: 'rgba(255,235,190,',
      moss: 'rgba(100,100,220,',
      grass: 'rgba(200,180,255,',
      roadShadow: 'rgba(2,3,14,0.9)',
      roadEdge: 'rgba(246,207,122,0.10)',
      roadOuter: '#2f3a62',
      roadA: '#3b4978',
      roadB: '#2a355d',
      roadC: '#34406d',
      stone: 'rgba(235,225,255,',
      dash: 'rgba(255,225,150,0.22)',
      chevron: 'rgba(255,220,150,0.18)',
      ambient: ['rgba(255,225,150,1)', 'rgba(200,190,255,1)'],
      portalGlow: 'rgba(110,120,255,0.26)',
      portalStroke: 'rgba(190,200,255,0.42)',
      portalFill: 'rgba(210,215,255,0.14)',
      coreColor: '#ffe08a',
      coreLabel: 'rgba(255,235,190,0.65)'
    }
  };

  const LEVELS = [
    {
      id: 'forest',
      order: 1,
      title: '星雾林地',
      subtitle: '初试锋芒',
      difficulty: '入门',
      difficultyKey: 'easy',
      tag: '推荐首选',
      description: '星雾缭绕的林地小径，路线和缓、节奏平缓，适合第一次布防。',
      path: [
        { x: -50, y: 120 }, { x: 200, y: 120 }, { x: 200, y: 440 },
        { x: 440, y: 440 }, { x: 440, y: 200 }, { x: 680, y: 200 },
        { x: 680, y: 520 }, { x: 920, y: 520 }, { x: 920, y: 280 },
        { x: 1010, y: 280 }
      ],
      start: { x: 10, y: 120 },
      core: { x: 942, y: 280 },
      startingGold: 300,
      startingLives: 20,
      intermissionTime: 12,
      earlyBonusRate: 2,
      clearBonusBase: 24,
      clearBonusStep: 6,
      hpGrowth: 0.13,
      waves: FOREST_WAVES,
      theme: THEMES.forest
    },
    {
      id: 'volcano',
      order: 3,
      title: '熔火裂谷',
      subtitle: '炽焰回廊',
      difficulty: '进阶',
      difficultyKey: 'normal',
      tag: '',
      description: '炽热的裂谷中，熔傀与赤晶卫结成重装纵队。回旋的熔岩小径，需要减速与爆破配合。',
      path: [
        { x: -50, y: 520 }, { x: 200, y: 520 }, { x: 200, y: 200 },
        { x: 360, y: 200 }, { x: 360, y: 440 }, { x: 600, y: 440 },
        { x: 600, y: 120 }, { x: 760, y: 120 }, { x: 760, y: 360 },
        { x: 920, y: 360 }, { x: 1010, y: 360 }
      ],
      start: { x: 10, y: 520 },
      core: { x: 942, y: 360 },
      startingGold: 330,
      startingLives: 18,
      intermissionTime: 12,
      earlyBonusRate: 2,
      clearBonusBase: 28,
      clearBonusStep: 6,
      hpGrowth: 0.13,
      waves: VOLCANO_WAVES,
      theme: THEMES.volcano,
      enemyFlavor: {
        wisp: { name: '烬灵', description: '在熔岩边游荡的火灵', color: '#ffc46b' },
        runner: { name: '火羽', description: '拖着火星的疾行者', color: '#ff7f6e' },
        brute: { name: '熔傀', description: '从火山岩中苏醒的重装傀儡', color: '#e0a06b' },
        shield: { name: '赤晶卫', description: '灼热晶甲减免每次伤害', color: '#ff8585' },
        boss: { name: '熔核巨像', description: '熔火裂谷的炎心之主', color: '#ff5c45' }
      }
    },
    {
      id: 'glacier',
      order: 5,
      title: '霜渊极境',
      subtitle: '极寒终局',
      difficulty: '挑战',
      difficultyKey: 'hard',
      tag: '',
      description: '冰封极境中，18 波敌潮层层压境。长路多弯、敌群密集，霜渊女皇在最后等你。',
      path: [
        { x: -50, y: 120 }, { x: 120, y: 120 }, { x: 120, y: 360 },
        { x: 280, y: 360 }, { x: 280, y: 120 }, { x: 520, y: 120 },
        { x: 520, y: 520 }, { x: 680, y: 520 }, { x: 680, y: 200 },
        { x: 840, y: 200 }, { x: 840, y: 440 }, { x: 1010, y: 440 }
      ],
      start: { x: 10, y: 120 },
      core: { x: 942, y: 440 },
      startingGold: 360,
      startingLives: 16,
      intermissionTime: 10,
      earlyBonusRate: 2,
      clearBonusBase: 32,
      clearBonusStep: 7,
      hpGrowth: 0.12,
      waves: GLACIER_WAVES,
      theme: THEMES.glacier,
      enemyFlavor: {
        wisp: { name: '霜魂', description: '在冰原上游荡的寒灵', color: '#c2a6ff' },
        runner: { name: '冰刃', description: '速度极快的寒冰刺客', color: '#86f0ff' },
        brute: { name: '雪傀', description: '披着厚甲的冰原傀儡', color: '#c9d6e8' },
        shield: { name: '冰晶卫', description: '寒晶护体，减免每次伤害', color: '#78aaff' },
        boss: { name: '霜渊女皇', description: '永冻深渊的主宰', color: '#d8a6ff' }
      }
    },
    {
      id: 'tide',
      order: 2,
      title: '潮汐浅湾',
      subtitle: '碧浪回环',
      difficulty: '入门',
      difficultyKey: 'easy',
      tag: '',
      description: '碧蓝浅湾里的蜿蜒水道，潮声与浪影相伴。节奏轻快，适合熟悉减速与爆破的配合。',
      path: [
        { x: -50, y: 280 }, { x: 120, y: 280 }, { x: 120, y: 520 },
        { x: 360, y: 520 }, { x: 360, y: 120 }, { x: 600, y: 120 },
        { x: 600, y: 360 }, { x: 840, y: 360 }, { x: 840, y: 200 },
        { x: 1010, y: 200 }
      ],
      start: { x: 10, y: 280 },
      core: { x: 942, y: 200 },
      startingGold: 310,
      startingLives: 20,
      intermissionTime: 12,
      earlyBonusRate: 2,
      clearBonusBase: 24,
      clearBonusStep: 6,
      hpGrowth: 0.12,
      waves: TIDE_WAVES,
      theme: THEMES.tide,
      enemyFlavor: {
        wisp: { name: '水灵', description: '在潮汐间游荡的水灵', color: '#7edfff' },
        runner: { name: '潮刃', description: '乘浪而来的高速刺客', color: '#5ff0cf' },
        brute: { name: '礁傀', description: '由礁石聚成的重装傀儡', color: '#d8b98a' },
        shield: { name: '珊甲卫', description: '珊瑚晶甲减免每次伤害', color: '#ff9fb2' },
        boss: { name: '潮汐巨妖', description: '浅湾深处的潮汐之主', color: '#7be9ff' }
      }
    },
    {
      id: 'moon',
      order: 4,
      title: '月蚀古堡',
      subtitle: '永夜迷廊',
      difficulty: '进阶',
      difficultyKey: 'normal',
      tag: '',
      description: '月光被吞没的古堡长廊，幽火与影蝠在石柱间穿梭。回环的路线适合布置连锁与冰缓。',
      path: [
        { x: -50, y: 440 }, { x: 120, y: 440 }, { x: 120, y: 120 },
        { x: 360, y: 120 }, { x: 360, y: 440 }, { x: 520, y: 440 },
        { x: 520, y: 280 }, { x: 760, y: 280 }, { x: 760, y: 520 },
        { x: 920, y: 520 }, { x: 920, y: 120 }, { x: 1010, y: 120 }
      ],
      start: { x: 10, y: 440 },
      core: { x: 942, y: 120 },
      startingGold: 340,
      startingLives: 18,
      intermissionTime: 11,
      earlyBonusRate: 2,
      clearBonusBase: 28,
      clearBonusStep: 6,
      hpGrowth: 0.125,
      waves: MOON_WAVES,
      theme: THEMES.moon,
      enemyFlavor: {
        wisp: { name: '幽火', description: '古堡长廊里的游荡鬼火', color: '#b18cff' },
        runner: { name: '影蝠', description: '掠过月色的迅捷蝠影', color: '#ff8bcf' },
        brute: { name: '石像鬼', description: '月光下苏醒的墓园石像', color: '#a89ab8' },
        shield: { name: '银甲卫', description: '古堡守卫，银甲减伤', color: '#8fa7ff' },
        boss: { name: '夜魇伯爵', description: '古堡最深处的月蚀主宰', color: '#ff6f91' }
      }
    },
    {
      id: 'sky',
      order: 6,
      title: '苍穹星桥',
      subtitle: '星河长阶',
      difficulty: '挑战',
      difficultyKey: 'hard',
      tag: '',
      description: '横跨星海的悬空长桥，20 波星灵敌潮层层压境。回廊般的路线转角极多，天穹龙帝在终点等待。',
      path: [
        { x: -50, y: 120 }, { x: 120, y: 120 }, { x: 120, y: 280 },
        { x: 280, y: 280 }, { x: 280, y: 520 }, { x: 440, y: 520 },
        { x: 440, y: 280 }, { x: 600, y: 280 }, { x: 600, y: 520 },
        { x: 760, y: 520 }, { x: 760, y: 200 }, { x: 920, y: 200 },
        { x: 920, y: 440 }, { x: 1010, y: 440 }
      ],
      start: { x: 10, y: 120 },
      core: { x: 942, y: 440 },
      startingGold: 380,
      startingLives: 16,
      intermissionTime: 10,
      earlyBonusRate: 2,
      clearBonusBase: 34,
      clearBonusStep: 7,
      hpGrowth: 0.12,
      waves: SKY_WAVES,
      theme: THEMES.sky,
      enemyFlavor: {
        wisp: { name: '星灵', description: '沿星桥飘荡的微光之灵', color: '#ffe28a' },
        runner: { name: '逐光', description: '追逐流星的极速光灵', color: '#ff9f7a' },
        brute: { name: '云巨像', description: '云层中苏醒的沉重巨像', color: '#c9b7ff' },
        shield: { name: '星甲卫', description: '星辰护甲减免每次伤害', color: '#8cc9ff' },
        boss: { name: '天穹龙帝', description: '星海尽头的苍穹霸主', color: '#ffcf6b' }
      }
    }
  ];

  function resolveEnemyDefs(def) {
    const out = {};
    for (const id of ENEMY_ORDER) {
      out[id] = Object.assign({}, ENEMIES[id], (def.enemyFlavor && def.enemyFlavor[id]) || {});
    }
    return out;
  }

  function buildLevelContext(def) {
    const geometry = createGeometry(def.path);
    const enemies = resolveEnemyDefs(def);
    const waves = def.waves;
    const hpMuls = waves.map((_, i) => 1 + i * def.hpGrowth);
    const waveEvents = waves.map((wave, waveIndex) => {
      const events = [];
      for (const group of wave.groups) {
        const enemyDef = enemies[group.type];
        for (let i = 0; i < group.count; i++) {
          events.push({
            time: group.delay + i * group.interval,
            type: group.type,
            hp: Math.round(enemyDef.hp * hpMuls[waveIndex] * (group.hpFactor || 1))
          });
        }
      }
      events.sort((a, b) => a.time - b.time);
      return events;
    });
    const wavePreviews = waves.map((wave) => {
      const counts = new Map();
      for (const group of wave.groups) {
        counts.set(group.type, (counts.get(group.type) || 0) + group.count);
      }
      return Array.from(counts, ([type, count]) => ({ type, count }));
    });
    const waveTotals = wavePreviews.map(items => items.reduce((sum, item) => sum + item.count, 0));

    return Object.assign({}, geometry, {
      id: def.id,
      order: def.order,
      title: def.title,
      subtitle: def.subtitle,
      difficulty: def.difficulty,
      difficultyKey: def.difficultyKey,
      tag: def.tag,
      description: def.description,
      theme: def.theme,
      start: def.start,
      core: def.core,
      startingGold: def.startingGold,
      startingLives: def.startingLives,
      intermissionTime: def.intermissionTime,
      earlyBonusRate: def.earlyBonusRate,
      clearBonusBase: def.clearBonusBase,
      clearBonusStep: def.clearBonusStep,
      hpGrowth: def.hpGrowth,
      waves, enemies, hpMuls, waveEvents, wavePreviews, waveTotals,
      getWaveEvents(index) {
        const ev = waveEvents[index];
        return ev ? ev.map(item => Object.assign({}, item)) : [];
      },
      getWavePreview(index) {
        const pv = wavePreviews[index];
        return pv ? pv.map(item => Object.assign({}, item)) : [];
      },
      getWaveTotal(index) { return waveTotals[index] || 0; },
      getClearBonus(index) { return def.clearBonusBase + index * def.clearBonusStep; },
      getEarlyBonus(secondsLeft) { return Math.ceil(Math.max(0, secondsLeft)) * def.earlyBonusRate; },
      isBuildable(tileIndex) { return !!geometry.buildableByIndex[tileIndex]; }
    });
  }

  /* ------------------------------------------------------------------ */
  /* 无尽模式：战役波次打完后继续生成，并随轮次指数成长                   */
  /* ------------------------------------------------------------------ */

  const ENDLESS_HP_GROWTH = 1.11;
  const ENDLESS_COUNT_GROWTH = 0.045;
  const ENDLESS_BOSS_EVERY = 5;
  const ENDLESS_WAVE_CACHE = new WeakMap();

  function getEndlessWaveData(ctx, waveIndex) {
    if (waveIndex < ctx.waves.length) {
      const wave = ctx.waves[waveIndex];
      const preview = ctx.getWavePreview(waveIndex);
      return {
        name: wave.name,
        events: ctx.getWaveEvents(waveIndex),
        preview,
        total: ctx.getWaveTotal(waveIndex),
        isBoss: preview.some(item => item.type === 'boss'),
        affix: null
      };
    }

    let cache = ENDLESS_WAVE_CACHE.get(ctx);
    if (!cache) {
      cache = new Map();
      ENDLESS_WAVE_CACHE.set(ctx, cache);
    }
    if (cache.has(waveIndex)) return cache.get(waveIndex);

    const baseLen = ctx.waves.length;
    const cycle = waveIndex - baseLen;
    const poolStart = Math.max(0, baseLen - 6);
    const pool = ctx.waves.slice(poolStart, Math.max(poolStart + 1, baseLen - 1));
    const template = pool[cycle % pool.length] || ctx.waves[baseLen - 1];
    const isBoss = (cycle + 1) % ENDLESS_BOSS_EVERY === 0;
    const affix = ENEMY_AFFIXES[cycle % ENEMY_AFFIXES.length].id;
    const countScale = 1 + cycle * ENDLESS_COUNT_GROWTH;
    const groups = [];

    for (const group of template.groups) {
      if (group.type === 'boss') continue;
      groups.push({
        type: group.type,
        count: Math.max(1, Math.round(group.count * countScale)),
        interval: group.interval,
        delay: group.delay
      });
    }
    if (isBoss) groups.unshift({ type: 'boss', count: 1, interval: 1, delay: 0.5 });

    const hpMul = ctx.hpMuls[baseLen - 1] * Math.pow(ENDLESS_HP_GROWTH, cycle + 1);
    const events = [];
    const counts = new Map();
    for (const group of groups) {
      counts.set(group.type, (counts.get(group.type) || 0) + group.count);
      const def = ctx.enemies[group.type];
      for (let i = 0; i < group.count; i++) {
        events.push({
          time: group.delay + i * group.interval,
          type: group.type,
          hp: Math.round(def.hp * hpMul),
          affix
        });
      }
    }
    events.sort((a, b) => a.time - b.time);
    const preview = Array.from(counts, ([type, count]) => ({ type, count }));
    const data = {
      name: `无尽试炼 · 第 ${cycle + 1} 轮${isBoss ? ' · 首领' : ''}`,
      events,
      preview,
      total: preview.reduce((sum, item) => sum + item.count, 0),
      isBoss,
      affix,
      hpMul
    };
    cache.set(waveIndex, data);
    return data;
  }

  const LEVEL_CONTEXTS = LEVELS.slice().sort((a, b) => a.order - b.order).map(buildLevelContext);
  const LEVEL_BY_ID = Object.create(null);
  for (const ctx of LEVEL_CONTEXTS) LEVEL_BY_ID[ctx.id] = ctx;
  const DEFAULT_LEVEL_ID = 'forest';

  function getLevelContext(id) {
    return LEVEL_BY_ID[id] || LEVEL_BY_ID[DEFAULT_LEVEL_ID];
  }

  function resolveLevelContext(level) {
    if (level && typeof level === 'object' && level.waves && level.pathPoints) return level;
    if (typeof level === 'string') return getLevelContext(level);
    return getLevelContext(DEFAULT_LEVEL_ID);
  }

  // 兼容旧接口：未指定关卡时默认使用「星雾林地」
  const DEFAULT_CONTEXT = getLevelContext(DEFAULT_LEVEL_ID);
  const WAVES = DEFAULT_CONTEXT.waves;
  const PATH_POINTS = DEFAULT_CONTEXT.pathPoints;
  const PATH_SEGMENTS = DEFAULT_CONTEXT.pathSegments;
  const PATH_LENGTH = DEFAULT_CONTEXT.pathLength;
  const BUILDABLE = DEFAULT_CONTEXT.buildable;
  const BUILDABLE_BY_INDEX = DEFAULT_CONTEXT.buildableByIndex;
  const pointAtDistance = DEFAULT_CONTEXT.pointAtDistance;
  const distanceToPath = DEFAULT_CONTEXT.distanceToPath;
  function isBuildable(tileIndex) { return !!DEFAULT_CONTEXT.buildableByIndex[tileIndex]; }
  function getWaveHpMul(waveIndex) { return DEFAULT_CONTEXT.hpMuls[waveIndex] || 1; }
  function getWaveEvents(waveIndex) { return DEFAULT_CONTEXT.getWaveEvents(waveIndex); }
  function getWavePreview(waveIndex) { return DEFAULT_CONTEXT.getWavePreview(waveIndex); }
  function getWaveTotal(waveIndex) { return DEFAULT_CONTEXT.getWaveTotal(waveIndex); }
  function getClearBonus(waveIndex) { return DEFAULT_CONTEXT.getClearBonus(waveIndex); }

  /* ------------------------------------------------------------------ */
  /* 小工具                                                              */
  /* ------------------------------------------------------------------ */

  function angleDelta(from, to) {
    let d = (to - from) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }

  /* ------------------------------------------------------------------ */
  /* 规则引擎                                                            */
  /* ------------------------------------------------------------------ */

  class Engine {
    constructor(level, options) {
      this.context = resolveLevelContext(level);
      this.mode = options && options.mode === 'endless' ? 'endless' : 'campaign';
      this.reset();
    }

    getMaxWaves() {
      return this.mode === 'endless' ? Infinity : this.context.waves.length;
    }

    getWaveName(index) {
      if (this.mode === 'endless') return getEndlessWaveData(this.context, index).name;
      const wave = this.context.waves[index];
      return wave ? wave.name : '';
    }

    getWaveEvents(index) {
      if (this.mode === 'endless') {
        return getEndlessWaveData(this.context, index).events.map(item => Object.assign({}, item));
      }
      return this.context.getWaveEvents(index);
    }

    getWavePreview(index) {
      if (this.mode === 'endless') {
        return getEndlessWaveData(this.context, index).preview.map(item => Object.assign({}, item));
      }
      return this.context.getWavePreview(index);
    }

    getWaveTotal(index) {
      if (this.mode === 'endless') return getEndlessWaveData(this.context, index).total;
      return this.context.getWaveTotal(index);
    }

    getWaveAffix(index) {
      if (this.mode !== 'endless') return null;
      return getEndlessWaveData(this.context, index).affix || null;
    }

    getTowerRuntimeStats(typeId, level) {
      const def = TOWERS[typeId];
      if (!def) return null;
      const base = def.levels[Math.max(1, Math.min(MAX_LEVEL, level)) - 1];
      const stats = Object.assign({}, base);
      const stacks = id => this.blessings[id] || 0;
      if (typeId === 'arrow') stats.damage *= 1 + 0.15 * stacks('arrow_fury');
      if (typeId === 'frost') {
        stats.slow = Math.min(0.85, (base.slow || 0) + 0.05 * stacks('frost_deep'));
        stats.slowDuration = (base.slowDuration || 0) * (1 + 0.25 * stacks('frost_long'));
      }
      if (typeId === 'cannon') {
        stats.damage *= 1 + 0.15 * stacks('cannon_blast');
        stats.splash = (base.splash || 0) * (1 + 0.20 * stacks('cannon_radius'));
      }
      if (typeId === 'tesla') {
        stats.damage *= 1 + 0.15 * stacks('tesla_might');
        stats.chains = (base.chains || 0) + stacks('tesla_chain');
      }
      stats.range = (base.range || 0) * (1 + 0.08 * stacks('tower_range'));
      stats.cooldown = (base.cooldown || 1) * Math.pow(0.92, stacks('cooldown'));
      return stats;
    }

    rollBlessingOffers() {
      const pool = BLESSINGS.filter(b => (this.blessings[b.id] || 0) < b.maxStacks);
      if (pool.length === 0) return null;
      const count = Math.min(3, pool.length);
      const start = (this.blessingOfferCount * 3) % pool.length;
      const offers = [];
      for (let i = 0; i < count; i++) offers.push(pool[(start + i) % pool.length].id);
      this.blessingOfferCount += 1;
      return offers;
    }

    chooseBlessing(id) {
      if (this.phase !== 'intermission' || !this.pendingBlessing) return { ok: false, reason: 'phase' };
      if (!this.pendingBlessing.includes(id)) return { ok: false, reason: 'invalid' };
      const def = BLESSING_BY_ID[id];
      if (!def) return { ok: false, reason: 'invalid' };
      const stacks = this.blessings[id] || 0;
      if (stacks >= def.maxStacks) return { ok: false, reason: 'maxed' };
      this.blessings[id] = stacks + 1;
      if (id === 'core_heal') this.lives += 2;
      this.pendingBlessing = null;
      this.intermissionTotal = this.context.intermissionTime;
      this.intermissionLeft = this.context.intermissionTime;
      this.emit('blessingChosen', {
        id, stacks: this.blessings[id], lives: this.lives,
        wavesCleared: this.wavesCleared, waveIndex: this.waveIndex
      });
      return { ok: true, id, stacks: this.blessings[id] };
    }

    reset() {
      const ctx = this.context;
      this.gold = ctx.startingGold;
      this.lives = ctx.startingLives;
      this.score = 0;
      this.waveIndex = 0;
      this.wavesCleared = 0;
      this.phase = 'prep';
      this.waveTime = 0;
      this.spawnCursor = 0;
      this.spawnEvents = [];
      this.intermissionLeft = 0;
      this.intermissionTotal = ctx.intermissionTime;
      this.enemies = [];
      this.towers = [];
      this.projectiles = [];
      this.lightnings = [];
      this.time = 0;
      this.totalKills = 0;
      this.leaked = 0;
      this.nextTowerId = 1;
      this.nextEnemyId = 1;
      this.nextProjectileId = 1;
      this.events = [];
      this.lastClearBonus = 0;
      this.bossKills = 0;
      this.actions = [];
      this.blessings = {};
      this.pendingBlessing = null;
      this.blessingOfferCount = 0;
    }

    emit(type, data) {
      this.events.push(Object.assign({ type }, data || {}));
    }

    drainEvents() {
      return this.events.splice(0);
    }

    /* ---------- 存档快照（只在安全的备战/波间阶段导出） ---------- */

    exportState() {
      if (this.phase !== 'prep' && this.phase !== 'intermission') return null;
      return {
        version: 1,
        phase: this.phase,
        gold: this.gold,
        lives: this.lives,
        score: this.score,
        waveIndex: this.waveIndex,
        wavesCleared: this.wavesCleared,
        time: this.time,
        totalKills: this.totalKills,
        leaked: this.leaked,
        bossKills: this.bossKills,
        lastClearBonus: this.lastClearBonus,
        intermissionLeft: this.intermissionLeft,
        intermissionTotal: this.intermissionTotal,
        nextTowerId: this.nextTowerId,
        nextEnemyId: this.nextEnemyId,
        nextProjectileId: this.nextProjectileId,
        blessings: Object.assign({}, this.blessings),
        pendingBlessing: this.pendingBlessing ? this.pendingBlessing.slice() : null,
        blessingOfferCount: this.blessingOfferCount,
        towers: this.towers.map(t => ({
          id: t.id, type: t.type, level: t.level, tileIndex: t.tileIndex,
          cooldown: t.cooldown, angle: t.angle, invested: t.invested
        })),
        actions: this.actions.map(a => Object.assign({}, a))
      };
    }

    importState(state) {
      const ctx = this.context;
      const isFiniteNumber = v => typeof v === 'number' && Number.isFinite(v);
      const isNonNegInt = v => Number.isInteger(v) && v >= 0;
      if (!state || typeof state !== 'object' || state.version !== 1) return false;
      if (state.phase !== 'prep' && state.phase !== 'intermission') return false;
      if (!isFiniteNumber(state.gold) || state.gold < 0) return false;
      if (!isFiniteNumber(state.lives) || state.lives <= 0) return false;
      if (!isFiniteNumber(state.score) || state.score < 0) return false;
      if (!isNonNegInt(state.wavesCleared) || !isNonNegInt(state.waveIndex)) return false;
      if (state.waveIndex !== state.wavesCleared) return false;
      if (state.phase === 'prep' && state.wavesCleared !== 0) return false;
      if (state.phase === 'intermission' && state.wavesCleared === 0) return false;
      if (this.mode !== 'endless' && state.wavesCleared >= ctx.waves.length) return false;
      if (!isFiniteNumber(state.time) || state.time < 0) return false;
      if (!isNonNegInt(state.totalKills) || !isNonNegInt(state.leaked) || !isNonNegInt(state.bossKills)) return false;
      if (!Array.isArray(state.towers) || !Array.isArray(state.actions)) return false;

      const towers = [];
      const usedTiles = new Set();
      const usedIds = new Set();
      let maxTowerId = 0;
      for (const raw of state.towers) {
        if (!raw || typeof raw !== 'object') return false;
        if (!Object.prototype.hasOwnProperty.call(TOWERS, raw.type)) return false;
        if (!Number.isInteger(raw.level) || raw.level < 1 || raw.level > MAX_LEVEL) return false;
        if (!Number.isInteger(raw.tileIndex) || !ctx.buildableByIndex[raw.tileIndex]) return false;
        if (usedTiles.has(raw.tileIndex)) return false;
        if (!Number.isInteger(raw.id) || raw.id <= 0 || usedIds.has(raw.id)) return false;
        usedTiles.add(raw.tileIndex);
        usedIds.add(raw.id);
        maxTowerId = Math.max(maxTowerId, raw.id);
        const tile = ctx.buildableByIndex[raw.tileIndex];
        const baseCost = TOWERS[raw.type].cost;
        const invested = isFiniteNumber(raw.invested) && raw.invested >= baseCost
          ? raw.invested
          : getTowerInvested(raw.type, raw.level);
        towers.push({
          id: raw.id,
          type: raw.type,
          level: raw.level,
          tileIndex: raw.tileIndex,
          c: tile.c,
          r: tile.r,
          x: tile.x,
          y: tile.y,
          cooldown: isFiniteNumber(raw.cooldown) ? raw.cooldown : 0,
          angle: isFiniteNumber(raw.angle) ? raw.angle : -Math.PI / 2,
          invested
        });
      }

      const actions = [];
      for (const raw of state.actions) {
        if (!raw || typeof raw !== 'object' || !Number.isInteger(raw.tile) || !ctx.buildableByIndex[raw.tile]) return false;
        if (raw.kind === 'build') {
          if (!Object.prototype.hasOwnProperty.call(TOWERS, raw.type)) return false;
          actions.push({ kind: 'build', type: raw.type, tile: raw.tile });
        } else if (raw.kind === 'upgrade' || raw.kind === 'sell') {
          actions.push({ kind: raw.kind, tile: raw.tile });
        } else {
          return false;
        }
      }

      const blessings = {};
      if (state.blessings !== undefined) {
        if (!state.blessings || typeof state.blessings !== 'object' || Array.isArray(state.blessings)) return false;
        for (const [id, count] of Object.entries(state.blessings)) {
          const def = BLESSING_BY_ID[id];
          if (!def || !Number.isInteger(count) || count < 0 || count > def.maxStacks) return false;
          if (count > 0) blessings[id] = count;
        }
      }

      let pendingBlessing = null;
      if (state.pendingBlessing !== undefined && state.pendingBlessing !== null) {
        if (!Array.isArray(state.pendingBlessing) || state.pendingBlessing.length === 0 || state.pendingBlessing.length > 3) return false;
        if (state.phase !== 'intermission' || this.mode !== 'endless' || state.wavesCleared <= ctx.waves.length) return false;
        const seen = new Set();
        for (const id of state.pendingBlessing) {
          const def = BLESSING_BY_ID[id];
          if (!def || seen.has(id) || (blessings[id] || 0) >= def.maxStacks) return false;
          seen.add(id);
        }
        pendingBlessing = state.pendingBlessing.slice();
      }

      let blessingOfferCount = 0;
      if (state.blessingOfferCount !== undefined) {
        if (!isNonNegInt(state.blessingOfferCount)) return false;
        blessingOfferCount = state.blessingOfferCount;
      }

      let intermissionLeft = 0;
      if (state.phase === 'intermission') {
        if (!isFiniteNumber(state.intermissionLeft)) return false;
        intermissionLeft = Math.max(0, Math.min(ctx.intermissionTime, state.intermissionLeft));
      }

      this.reset();
      this.phase = state.phase;
      this.gold = state.gold;
      this.lives = state.lives;
      this.score = state.score;
      this.waveIndex = state.wavesCleared;
      this.wavesCleared = state.wavesCleared;
      this.time = state.time;
      this.totalKills = state.totalKills;
      this.leaked = state.leaked;
      this.bossKills = state.bossKills;
      this.lastClearBonus = isFiniteNumber(state.lastClearBonus) ? state.lastClearBonus : 0;
      this.intermissionTotal = ctx.intermissionTime;
      this.intermissionLeft = intermissionLeft;
      this.towers = towers;
      this.actions = actions;
      this.blessings = blessings;
      this.pendingBlessing = pendingBlessing;
      this.blessingOfferCount = blessingOfferCount;
      this.nextTowerId = Math.max(isNonNegInt(state.nextTowerId) ? state.nextTowerId : 1, maxTowerId + 1);
      this.nextEnemyId = isNonNegInt(state.nextEnemyId) && state.nextEnemyId > 0 ? state.nextEnemyId : 1;
      this.nextProjectileId = isNonNegInt(state.nextProjectileId) && state.nextProjectileId > 0 ? state.nextProjectileId : 1;
      return true;
    }

    /* ---------- 玩家操作 ---------- */

    getEarlyBonus() {
      if (this.phase !== 'intermission' || this.pendingBlessing) return 0;
      return this.context.getEarlyBonus(this.intermissionLeft);
    }

    startWave() {
      if (this.phase !== 'prep' && this.phase !== 'intermission') {
        return { ok: false, reason: 'phase' };
      }
      if (this.pendingBlessing) return { ok: false, reason: 'blessing' };
      let bonus = 0;
      if (this.phase === 'intermission') {
        bonus = this.getEarlyBonus();
        this.gold += bonus;
      }
      return this.beginWave(bonus);
    }

    beginWave(bonus) {
      if (this.pendingBlessing) return { ok: false, reason: 'blessing' };
      const index = this.waveIndex;
      this.phase = 'wave';
      this.waveTime = 0;
      this.spawnCursor = 0;
      this.spawnEvents = this.getWaveEvents(index);
      this.intermissionLeft = 0;
      this.emit('waveStart', { index, bonus: bonus || 0 });
      return { ok: true, index, bonus: bonus || 0 };
    }

    towerAtTile(tileIndex) {
      for (const tower of this.towers) {
        if (tower.tileIndex === tileIndex) return tower;
      }
      return null;
    }

    towerAtPoint(x, y, radius) {
      const r = radius == null ? 30 : radius;
      for (const tower of this.towers) {
        if (Math.hypot(tower.x - x, tower.y - y) <= r) return tower;
      }
      return null;
    }

    towerById(id) {
      return this.towers.find(t => t.id === id) || null;
    }

    buildTower(typeId, tileIndex) {
      const def = TOWERS[typeId];
      if (!def) return { ok: false, reason: 'invalid' };
      if (this.phase === 'victory' || this.phase === 'defeat') {
        this.emit('deny', { reason: 'ended' });
        return { ok: false, reason: 'ended' };
      }
      const tile = this.context.buildableByIndex[tileIndex];
      if (!tile) {
        this.emit('deny', { reason: 'invalid' });
        return { ok: false, reason: 'invalid' };
      }
      if (this.towerAtTile(tileIndex)) {
        this.emit('deny', { reason: 'occupied' });
        return { ok: false, reason: 'occupied' };
      }
      if (this.gold < def.cost) {
        this.emit('deny', { reason: 'gold', towerType: typeId });
        return { ok: false, reason: 'gold' };
      }
      this.gold -= def.cost;
      const tower = {
        id: this.nextTowerId++,
        type: typeId,
        level: 1,
        tileIndex,
        c: tile.c,
        r: tile.r,
        x: tile.x,
        y: tile.y,
        cooldown: 0,
        angle: -Math.PI / 2,
        invested: def.cost
      };
      this.towers.push(tower);
      this.actions.push({ kind: 'build', type: typeId, tile: tileIndex });
      this.emit('build', {
        towerId: tower.id, towerType: typeId, x: tower.x, y: tower.y, cost: def.cost
      });
      return { ok: true, tower };
    }

    upgradeTower(towerId) {
      const tower = this.towerById(towerId);
      if (!tower) return { ok: false, reason: 'missing' };
      if (this.phase === 'victory' || this.phase === 'defeat') {
        this.emit('deny', { reason: 'ended' });
        return { ok: false, reason: 'ended' };
      }
      if (tower.level >= MAX_LEVEL) {
        this.emit('deny', { reason: 'maxLevel' });
        return { ok: false, reason: 'maxLevel' };
      }
      const cost = getUpgradeCost(tower.type, tower.level);
      if (this.gold < cost) {
        this.emit('deny', { reason: 'gold', towerType: tower.type });
        return { ok: false, reason: 'gold' };
      }
      this.gold -= cost;
      tower.level += 1;
      tower.invested += cost;
      this.actions.push({ kind: 'upgrade', tile: tower.tileIndex });
      this.emit('upgrade', {
        towerId: tower.id, towerType: tower.type, level: tower.level,
        x: tower.x, y: tower.y, cost
      });
      return { ok: true, tower, cost };
    }

    sellTower(towerId) {
      const index = this.towers.findIndex(t => t.id === towerId);
      if (index === -1) return { ok: false, reason: 'missing' };
      if (this.phase === 'victory' || this.phase === 'defeat') {
        this.emit('deny', { reason: 'ended' });
        return { ok: false, reason: 'ended' };
      }
      const tower = this.towers[index];
      const refund = Math.floor(tower.invested * SELL_RATE);
      this.towers.splice(index, 1);
      this.gold += refund;
      this.actions.push({ kind: 'sell', tile: tower.tileIndex });
      this.emit('sell', {
        towerId: tower.id, towerType: tower.type, x: tower.x, y: tower.y, refund
      });
      return { ok: true, refund, tower };
    }

    /* ---------- 主循环 ---------- */

    tick(dt) {
      if (!(dt > 0)) return;
      if (this.phase === 'victory' || this.phase === 'defeat') return;

      this.time += dt;

      for (const lightning of this.lightnings) lightning.life -= dt;
      this.lightnings = this.lightnings.filter(l => l.life > 0);

      if (this.phase === 'intermission' && !this.pendingBlessing) {
        this.intermissionLeft -= dt;
        if (this.intermissionLeft <= 0) {
          this.beginWave(0);
        }
      }

      if (this.phase === 'wave') {
        this.waveTime += dt;
        while (
          this.spawnCursor < this.spawnEvents.length &&
          this.spawnEvents[this.spawnCursor].time <= this.waveTime
        ) {
          this.spawnEnemy(this.spawnEvents[this.spawnCursor]);
          this.spawnCursor++;
        }
      }

      this.updateEnemies(dt);

      if (this.phase === 'defeat') {
        this.enemies = this.enemies.filter(e => e.alive);
        return;
      }

      this.updateTowers(dt);
      this.updateProjectiles(dt);
      this.enemies = this.enemies.filter(e => e.alive);
      this.finalizeWave();
    }

    spawnEnemy(event) {
      const def = this.context.enemies[event.type];
      if (!def) return;
      const start = this.context.pointAtDistance(0);
      const affix = event.affix || null;
      let speed = def.speed;
      let armor = def.armor;
      if (affix === 'swift') speed *= 1.18;
      if (affix === 'armored') armor += 3;
      const enemy = {
        id: this.nextEnemyId++,
        type: event.type,
        hp: event.hp,
        maxHp: event.hp,
        speed,
        reward: def.reward,
        life: def.life,
        radius: def.radius,
        armor,
        boss: !!def.boss,
        affix,
        dist: 0,
        x: start.x,
        y: start.y,
        angle: start.angle,
        slowPct: 0,
        slowUntil: 0,
        flash: 0,
        alive: true,
        leaked: false
      };
      this.enemies.push(enemy);
      this.emit('spawn', { enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y });
    }

    updateEnemies(dt) {
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        if (enemy.flash > 0) enemy.flash = Math.max(0, enemy.flash - dt);
        if (enemy.slowUntil > 0 && this.time >= enemy.slowUntil) {
          enemy.slowPct = 0;
          enemy.slowUntil = 0;
        }
        const slow = this.time < enemy.slowUntil ? enemy.slowPct : 0;
        if (enemy.affix === 'regen' && enemy.hp < enemy.maxHp) {
          enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * 0.02 * dt);
        }
        let speed = enemy.speed;
        if (enemy.affix === 'frenzy' && enemy.hp < enemy.maxHp * 0.5) speed *= 1.3;
        enemy.dist += speed * (1 - slow) * dt;
        if (enemy.dist >= this.context.pathLength) {
          this.leakEnemy(enemy);
          continue;
        }
        const p = this.context.pointAtDistance(enemy.dist);
        const ahead = this.context.pointAtDistance(Math.min(this.context.pathLength, enemy.dist + 3));
        enemy.x = p.x;
        enemy.y = p.y;
        enemy.angle = Math.atan2(ahead.y - p.y, ahead.x - p.x);
      }
    }

    leakEnemy(enemy) {
      if (!enemy.alive) return;
      enemy.alive = false;
      enemy.leaked = true;
      this.leaked += 1;
      this.lives = Math.max(0, this.lives - enemy.life);
      this.emit('leak', {
        enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y,
        livesLost: enemy.life, lives: this.lives
      });
      if (this.lives <= 0 && this.phase !== 'defeat') {
        this.phase = 'defeat';
        this.emit('defeat', {
          score: this.score, wavesCleared: this.wavesCleared,
          totalKills: this.totalKills, leaked: this.leaked
        });
      }
    }

    pickTarget(tower, stats) {
      let best = null;
      let bestScore = -Infinity;
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const d = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
        if (d > stats.range + enemy.radius * 0.4) continue;
        let score = enemy.dist;
        // 霜晶塔更愿意先冻住还没被减速的敌人
        if (tower.type === 'frost' && this.time < enemy.slowUntil) score -= 600;
        if (score > bestScore) {
          bestScore = score;
          best = enemy;
        }
      }
      return best;
    }

    updateTowers(dt) {
      for (const tower of this.towers) {
        if (tower.cooldown > 0) tower.cooldown = Math.max(0, tower.cooldown - dt);
        const stats = this.getTowerRuntimeStats(tower.type, tower.level);
        const target = this.pickTarget(tower, stats);
        if (!target) continue;
        const want = Math.atan2(target.y - tower.y, target.x - tower.x);
        tower.angle += angleDelta(tower.angle, want) * Math.min(1, dt * 16);
        if (tower.cooldown <= 0) {
          tower.cooldown = stats.cooldown;
          this.fireTower(tower, stats, target);
        }
      }
    }

    fireTower(tower, stats, target) {
      this.emit('shoot', {
        towerId: tower.id, towerType: tower.type, x: tower.x, y: tower.y
      });
      if (tower.type === 'tesla') {
        this.fireTesla(tower, stats, target);
        return;
      }
      const angle = Math.atan2(target.y - tower.y, target.x - tower.x);
      this.projectiles.push({
        id: this.nextProjectileId++,
        type: tower.type,
        towerId: tower.id,
        x: tower.x + Math.cos(angle) * 22,
        y: tower.y + Math.sin(angle) * 22,
        target,
        speed: stats.projectileSpeed,
        damage: stats.damage,
        splash: stats.splash || 0,
        slow: stats.slow || 0,
        slowDuration: stats.slowDuration || 0,
        angle,
        age: 0,
        dead: false
      });
    }

    updateProjectiles(dt) {
      for (const p of this.projectiles) {
        if (p.dead) continue;
        p.age += dt;
        const target = p.target;
        if (!target || !target.alive) {
          if (p.splash > 0) {
            this.explodeProjectile(p, target ? { x: target.x, y: target.y } : { x: p.x, y: p.y });
          }
          p.dead = true;
          continue;
        }
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const dist = Math.hypot(dx, dy);
        const step = p.speed * dt;
        p.angle = Math.atan2(dy, dx);
        if (dist <= step + target.radius * 0.45) {
          p.x = target.x;
          p.y = target.y;
          this.impactProjectile(p, target);
          p.dead = true;
          continue;
        }
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
        if (p.age > 5) p.dead = true;
      }
      this.projectiles = this.projectiles.filter(p => !p.dead);
    }

    impactProjectile(p, target) {
      if (p.splash > 0) {
        this.explodeProjectile(p, { x: target.x, y: target.y });
        return;
      }
      this.applyDamage(target, p.damage, { source: p.type });
      if (p.slow > 0 && target.alive) {
        this.applySlow(target, p.slow, p.slowDuration);
      }
    }

    explodeProjectile(p, center) {
      this.emit('explosion', {
        x: center.x, y: center.y, radius: p.splash, source: p.type
      });
      for (const enemy of this.enemies) {
        if (!enemy.alive) continue;
        const d = Math.hypot(enemy.x - center.x, enemy.y - center.y);
        if (d > p.splash + enemy.radius * 0.5) continue;
        const damage = p.damage * (enemy === p.target ? 1 : 0.72);
        this.applyDamage(enemy, damage, { source: p.type });
        if (p.slow > 0 && enemy.alive) {
          this.applySlow(enemy, p.slow, p.slowDuration);
        }
      }
    }

    fireTesla(tower, stats, target) {
      const points = [{ x: tower.x, y: tower.y - 22 }];
      const hit = new Set();
      let current = target;
      let damage = stats.damage;
      let hops = 0;
      while (current && hops < stats.chains) {
        hit.add(current.id);
        points.push({ x: current.x, y: current.y });
        const pos = { x: current.x, y: current.y };
        this.applyDamage(current, damage, { source: 'tesla' });
        hops++;
        if (hops >= stats.chains) break;
        let next = null;
        let bestDist = Infinity;
        for (const enemy of this.enemies) {
          if (!enemy.alive || hit.has(enemy.id)) continue;
          const d = Math.hypot(enemy.x - pos.x, enemy.y - pos.y);
          if (d <= CHAIN_RANGE && d < bestDist) {
            bestDist = d;
            next = enemy;
          }
        }
        current = next;
        damage *= CHAIN_FALLOFF;
      }
      this.lightnings.push({ points, life: 0.18, maxLife: 0.18 });
    }

    applySlow(enemy, pct, duration) {
      if (!enemy.alive) return;
      if (enemy.affix === 'coldblood') pct *= 0.5;
      if (this.time >= enemy.slowUntil || pct >= enemy.slowPct) {
        enemy.slowPct = pct;
        enemy.slowUntil = this.time + duration;
      } else {
        enemy.slowUntil = Math.max(enemy.slowUntil, this.time + duration);
      }
    }

    applyDamage(enemy, amount, meta) {
      if (!enemy.alive) return 0;
      const reduced = enemy.affix === 'warded' ? amount * 0.85 : amount;
      const damage = Math.max(1, Math.round(reduced - (enemy.armor || 0)));
      enemy.hp -= damage;
      enemy.flash = 0.1;
      this.emit('hit', {
        enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y,
        radius: enemy.radius, damage, source: (meta && meta.source) || 'unknown',
        hp: enemy.hp, maxHp: enemy.maxHp
      });
      if (enemy.hp <= 0) {
        this.killEnemy(enemy, meta);
      }
      return damage;
    }

    killEnemy(enemy, meta) {
      if (!enemy.alive) return;
      enemy.alive = false;
      const reward = Math.round(enemy.reward * (1 + 0.15 * (this.blessings.bounty || 0)));
      this.gold += reward;
      this.score += reward;
      this.totalKills += 1;
      if (enemy.boss) this.bossKills += 1;
      this.emit('kill', {
        enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y,
        radius: enemy.radius, reward, boss: !!enemy.boss,
        source: (meta && meta.source) || 'unknown'
      });
    }

    finalizeWave() {
      if (this.phase !== 'wave') return;
      if (this.spawnCursor < this.spawnEvents.length) return;
      if (this.enemies.some(e => e.alive)) return;

      const index = this.waveIndex;
      const bonus = this.context.getClearBonus(index);
      this.lastClearBonus = bonus;
      this.gold += bonus;
      this.score += 40 + index * 10;
      this.wavesCleared += 1;
      this.emit('waveClear', { index, bonus, score: this.score });

      if (this.wavesCleared >= this.getMaxWaves()) {
        this.phase = 'victory';
        const finalBonus = this.lives * 50;
        this.score += finalBonus;
        this.emit('victory', {
          score: this.score, lives: this.lives, finalBonus,
          wavesCleared: this.wavesCleared, totalKills: this.totalKills
        });
      } else {
        this.waveIndex = this.wavesCleared;
        this.phase = 'intermission';
        this.intermissionTotal = this.context.intermissionTime;
        this.intermissionLeft = this.context.intermissionTime;
        this.spawnEvents = [];
        const generated = this.wavesCleared - this.context.waves.length;
        if (this.mode === 'endless' && generated > 0 && generated % ENDLESS_BOSS_EVERY === 0) {
          const offers = this.rollBlessingOffers();
          if (offers) this.pendingBlessing = offers;
        }
      }
    }
  }

  return {
    TAU, WORLD, PATH_POINTS, PATH_SEGMENTS, PATH_LENGTH, BUILDABLE, BUILDABLE_BY_INDEX,
    TOWERS, TOWER_ORDER, ENEMIES, ENEMY_ORDER, WAVES, MAX_LEVEL,
    THEMES, LEVELS, LEVEL_CONTEXTS, DEFAULT_LEVEL_ID, getLevelContext,
    ENDLESS_HP_GROWTH, ENDLESS_COUNT_GROWTH, ENDLESS_BOSS_EVERY, getEndlessWaveData,
    BLESSINGS, BLESSING_BY_ID, getBlessing,
    ENEMY_AFFIXES, ENEMY_AFFIX_BY_ID, getAffix,
    STARTING_GOLD, STARTING_LIVES, INTERMISSION_TIME, EARLY_CALL_BONUS_PER_SEC,
    SELL_RATE, CHAIN_RANGE, CHAIN_FALLOFF,
    pointAtDistance, distanceToPath, tileIndexFromPoint, isBuildable,
    getTowerStats, getUpgradeCost, getTowerInvested, getSellValue,
    getWaveHpMul, getWaveEvents, getWavePreview, getWaveTotal, getClearBonus,
    angleDelta, Engine
  };
});

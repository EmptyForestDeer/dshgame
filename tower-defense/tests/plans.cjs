'use strict';

// 经测试验证的通关布防方案，同时供 tests 与 tools/balance-report.cjs 使用。
const plans = {
  forest: [
    ['build', 'arrow', 25], ['build', 'frost', 27], ['build', 'cannon', 52], ['up', 'arrow', 25],
    ['build', 'arrow', 43], ['up', 'frost', 27], ['build', 'tesla', 58], ['up', 'cannon', 52],
    ['build', 'cannon', 79], ['up', 'arrow', 25], ['up', 'frost', 27], ['up', 'cannon', 52],
    ['up', 'arrow', 43], ['up', 'tesla', 58], ['build', 'arrow', 42], ['up', 'cannon', 79],
    ['up', 'arrow', 42], ['up', 'tesla', 58], ['up', 'cannon', 79], ['up', 'arrow', 42],
  ],
  tide: [
    ['build', 'arrow', 26], ['build', 'frost', 27], ['build', 'cannon', 29], ['up', 'arrow', 26],
    ['build', 'arrow', 30], ['up', 'frost', 27], ['build', 'tesla', 44], ['up', 'cannon', 29],
    ['build', 'cannon', 45], ['up', 'arrow', 26], ['up', 'frost', 27], ['up', 'cannon', 29],
    ['up', 'arrow', 30], ['up', 'tesla', 44], ['build', 'arrow', 63], ['up', 'cannon', 45],
    ['up', 'arrow', 63], ['up', 'tesla', 44], ['up', 'cannon', 45], ['up', 'arrow', 63],
    ['build', 'cannon', 62], ['up', 'cannon', 62], ['up', 'cannon', 62], ['up', 'arrow', 30],
  ],
  volcano: [
    ['build', 'arrow', 61], ['build', 'frost', 63], ['build', 'cannon', 51], ['up', 'arrow', 61],
    ['build', 'arrow', 39], ['up', 'frost', 63], ['build', 'tesla', 44], ['up', 'cannon', 51],
    ['build', 'cannon', 46], ['up', 'arrow', 61], ['up', 'frost', 63], ['up', 'cannon', 51],
    ['up', 'arrow', 39], ['up', 'tesla', 44], ['build', 'arrow', 54], ['up', 'cannon', 46],
    ['up', 'arrow', 54], ['up', 'tesla', 44], ['up', 'cannon', 46], ['up', 'arrow', 54],
    ['build', 'cannon', 32], ['up', 'cannon', 32], ['up', 'cannon', 32], ['up', 'arrow', 39],
  ],
  moon: [
    ['build', 'arrow', 26], ['build', 'frost', 27], ['build', 'cannon', 41], ['up', 'arrow', 26],
    ['build', 'arrow', 53], ['up', 'frost', 27], ['build', 'tesla', 55], ['up', 'cannon', 41],
    ['build', 'cannon', 58], ['up', 'arrow', 26], ['up', 'frost', 27], ['up', 'cannon', 41],
    ['up', 'arrow', 53], ['up', 'tesla', 55], ['build', 'arrow', 56], ['up', 'cannon', 58],
    ['up', 'arrow', 56], ['up', 'tesla', 55], ['up', 'cannon', 58], ['up', 'arrow', 56],
    ['build', 'cannon', 70], ['up', 'cannon', 70], ['up', 'cannon', 70], ['up', 'arrow', 53],
  ],
  glacier: [
    ['build', 'arrow', 38], ['build', 'frost', 26], ['build', 'cannon', 28], ['up', 'arrow', 38],
    ['build', 'arrow', 43], ['up', 'frost', 26], ['build', 'tesla', 55], ['up', 'cannon', 28],
    ['build', 'cannon', 67], ['up', 'arrow', 38], ['up', 'frost', 26], ['up', 'cannon', 28],
    ['up', 'arrow', 43], ['up', 'tesla', 55], ['build', 'arrow', 57], ['up', 'cannon', 67],
    ['up', 'arrow', 57], ['up', 'tesla', 55], ['up', 'cannon', 67], ['up', 'arrow', 57],
    ['build', 'cannon', 45], ['up', 'cannon', 45], ['up', 'cannon', 45], ['up', 'arrow', 43],
    ['build', 'arrow', 29], ['up', 'arrow', 29], ['up', 'arrow', 29],
  ],
  sky: [
    ['build', 'arrow', 26], ['build', 'frost', 24], ['build', 'cannon', 40], ['up', 'arrow', 26],
    ['build', 'arrow', 52], ['up', 'frost', 24], ['build', 'tesla', 54], ['up', 'cannon', 40],
    ['build', 'cannon', 56], ['up', 'arrow', 26], ['up', 'frost', 24], ['up', 'cannon', 40],
    ['up', 'arrow', 52], ['up', 'tesla', 54], ['build', 'arrow', 58], ['up', 'cannon', 56],
    ['up', 'arrow', 58], ['up', 'tesla', 54], ['up', 'cannon', 56], ['up', 'arrow', 58],
    ['build', 'cannon', 46], ['up', 'cannon', 46], ['up', 'cannon', 46], ['up', 'arrow', 52],
    ['build', 'arrow', 64], ['up', 'arrow', 64], ['up', 'arrow', 64],
  ]
};

module.exports = { plans };

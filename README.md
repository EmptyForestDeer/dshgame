# 星野守卫 · 塔防

本仓库只包含一款纯前端的浏览器塔防游戏：**星野守卫**。纯 HTML + CSS + Canvas + 原生 JavaScript，零依赖、无需构建、离线可玩。

- **6 张独立地图**：星雾林地、潮汐浅湾、熔火裂谷、月蚀古堡、霜渊极境、苍穹星桥
- **战役模式 + 无尽模式**：逐波守关击退最终首领，或挑战无限敌潮刷新最高波次
- 四种防御塔、三级升级、六套主题与六位不同的最终首领
- 本机保存每张地图的战役最高分、通关状态与无尽纪录
- 自动存档与「继续战斗」；结算后可「沿用上局布防」一键重建上局防线
- 无尽模式每 5 轮首领后三选一「轮回祝福」：11 种可叠层加成，每局走向不同
- 无尽波次轮换 6 种敌人词缀：疾行、坚甲、再生、星盾、冰抗、狂怒

![星野守卫 · 关卡选择](tower-defense/select-preview.png)

## 开始游戏

直接用浏览器打开 [`tower-defense/index.html`](tower-defense/index.html) 即可，或起一个本地静态服务器：

```powershell
python -m http.server 8080 --directory tower-defense
# 然后打开 http://localhost:8080
```

玩法、操作、地图、无尽规则、测试与开发说明见 [`tower-defense/README.md`](tower-defense/README.md)。

## 项目结构

```text
tower-defense/
├── index.html          # 关卡与模式选择页（入口）
├── game.html           # 游戏页面
├── levels.css          # 选关页样式
├── select.js           # 关卡/模式卡片、路线缩略图与纪录
├── style.css           # 游戏界面样式
├── logic.js            # 纯规则引擎：地图、波次、无尽生成、战斗、经济
├── game.js             # 渲染、输入、界面、音效与主循环
├── tests/logic.test.cjs
├── tests/plans.cjs     # 通关测试与平衡报告共用的布防方案
├── tools/balance-report.cjs # 平衡基线报告
├── package.json
├── favicon.svg
├── preview.png
├── blessing-preview.png
├── select-preview.png
└── endless-preview.png
```

## 测试

```powershell
cd tower-defense
node --test tests/logic.test.cjs
# 或者
npm test
# 平衡基线报告
npm run balance
```

## 开源许可

本项目采用 [MIT License](LICENSE) 开源：你可以自由使用、复制、修改、合并、发布、分发、再授权和/或销售本软件的副本，只需保留版权声明和许可声明。

## 引用本项目

如果这个项目对你的研究、文章或其他作品有帮助，欢迎引用：

- 在 GitHub 仓库页面点击 **Cite this repository**（由 [`CITATION.cff`](CITATION.cff) 提供），可导出 APA、BibTeX 等格式。
- 或直接使用 BibTeX：

```bibtex
@misc{EmptyForestDeer_dshgame_2026,
  author       = {EmptyForestDeer},
  title        = {星野守卫 · 塔防 (Starwatch TD)},
  year         = {2026},
  version      = {1.3.0},
  url          = {https://github.com/EmptyForestDeer/dshgame},
  note         = {MIT License}
}
```

本仓库已开启为 GitHub 模板仓库：其他开发者可以点击 **Use this template** 创建自己的副本，也可以直接 **Fork**。使用 `tower-defense/logic.js` 等纯规则模块时，请保留项目的版权与许可声明。

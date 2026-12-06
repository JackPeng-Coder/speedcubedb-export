# SpeedCubeDB 公式全集 · 离线导出

> 对 [SpeedCubeDB](https://www.speedcubedb.com/) 全站算法套系的静态备份：保留 **魔方 → 套系 → 子集 → 子分组 → case** 的原始层级，包含示意图、标准公式与全部备选公式，并导出为 PDF。

生成日期：**2026-12-06**

## 内容概览

- **9 个魔方项目**：3x3、2x2、4x4、5x5、6x6、Square-1、Megaminx、Pyraminx、Skewb
- **45 个套系 / 185 个子集 / 223 个页面**
- **6,099 个 case**
- **21,948 条公式**（标准公式 + 全部备选公式）
- **6,099 张示意图**（SVG/PNG 原样提取）
- **统一配色**：所有套系使用同一套色板；章节青绿、分组蓝、Setup 琥珀、公式深灰、票数/步数浅灰
- **字体**：Bahnschrift（标题/数字）、MiSans（正文/中文）、Cascadia Mono（公式）、Monaspace Neon（标签/数据）

已生成 **45 册分套系 PDF** + **1 个合并版**（276 页，不含 1LLL），入口见 [pdf/README.md](pdf/README.md)。

## 统计

| 魔方 | 套系 | 子集 | Case | 公式 | 示意图 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3x3 | 18 | 120 | 4,972 | 19,032 | 4,972 |
| 2x2 | 5 | 0 | 133 | 1,018 | 133 |
| 4x4 | 2 | 0 | 25 | 184 | 25 |
| 5x5 | 2 | 0 | 31 | 77 | 31 |
| 6x6 | 2 | 0 | 36 | 42 | 36 |
| Square-1 | 7 | 3 | 361 | 388 | 361 |
| Megaminx | 6 | 62 | 368 | 512 | 368 |
| Pyraminx | 2 | 0 | 42 | 202 | 42 |
| Skewb | 1 | 0 | 131 | 493 | 131 |
| **合计** | **45** | **185** | **6,099** | **21,948** | **6,099** |

## 目录结构

```text
data/
  index.json          # 完整层级索引（魔方 → 套系 → 子集），含统计与文件路径
  pages/              # 每个套系/子集一个 JSON，保留子分组与 case 顺序
  cases.csv           # 每个 case 一行，含 setup、方向、标准公式与 Top 1 备选
  algorithms.csv      # 每条公式一行（标准 + 全部备选，含方向/票数/步数）
images/               # 与 data/pages 对应的示意图（SVG/PNG）
pdf/                  # 分册 PDF、合并版 PDF、manifest.json、README.md
scripts/              # 抓取、清洗、CSV、PDF、校验脚本
```

## 快速使用

- **看 PDF**：打开 [pdf/README.md](pdf/README.md)，按魔方/套系选择分册；或直接打开合并版。
- **查数据**：从 [data/index.json](data/index.json) 开始；每个 case 的完整备选在 `data/pages/**/*.json`。
- **做表格**：`data/cases.csv` 与 `data/algorithms.csv` 可直接用 Excel 打开（UTF-8 BOM）。

## 重新生成

```bash
npm install
npx playwright install chromium   # 如果本机没有可用的 Chromium

npm run scrape       # 抓取全部页面、公式与示意图（支持断点续跑）
npm run normalize    # 去重（忽略括号差异），同步统计
npm run export:csv   # 生成 CSV
npm run build        # 交互式：选择魔方/套系/子集、每例公式数、分册或合并
npm run verify       # 校验数据、图片与 PDF 页数
```

全量非交互生成：

```bash
npm run build:all
```

常用参数：

```bash
# 只导出 3x3 的 OLL 与 PLL，每个 case 4 条公式，只生成分册
node scripts/build-pdf.mjs --puzzles=3x3 --categories=3x3/OLL,3x3/PLL --formulas=4 --mode=split --yes

# 只导出 ZBLL 的 U/L 子集，并生成合并版
node scripts/build-pdf.mjs --puzzles=3x3 --categories=3x3/ZBLL --subsets=3x3/ZBLLU,3x3/ZBLLL --mode=combined --yes

# 查看所有可选的套系
node scripts/build-pdf.mjs --list
```

## 关于公式范围

- **Setup**：每个 case 标题下会显示原站提供的 setup 打乱公式；没有则为空。
- **标准公式**：取自页面上的 “Standard Alg”，只保留在 JSON/CSV 中，**PDF 不再显示**。部分套系（如 ZBLL、1LLL、Megaminx、SQ1、Pyraminx）站点本身不标注标准公式；此时 JSON 中 `standard` 为空。
- **PDF 公式**：每个 case 按社区票数从高到低列出 **4 条备选公式**（默认 4，可用 `--formulas` 调整），不再混入标准公式；不足 4 条时列出全部。**F2L / Advanced F2L 按四个方向（Front Right / Front Left / Back Left / Back Right）各列最多 4 条**；Pyraminx L4E 等有方向标签的套系按实际方向数展示。
- **合并版**：按要求排除 1LLL；1LLL 保留为单独分册（3,400 个 case）。
- **完整备选**：页面内列表 + 站点 “More Algorithms” 接口返回的全部条目，按社区票数排序；完整列表始终保存在 JSON/CSV，PDF 只取前几条。
- **示意图**：3x3/2x2/4x4/5x5/6x6/Square-1 为站点渲染的 SVG，Megaminx/Pyraminx 为 PNG。**Skewb 的 Sarah’s Advanced 原站没有 2D 图；本项目用原站 3D 查看器的 case 起始状态渲染为平面等距 PNG（实验性生成）**。
- **1LLL 20–27**：原站未发布这 8 个子集，本项目按原站实际存在的 49 个子集导出。
- **Megaminx PLL “Skip”**：原站该子集有 0 个 case，保留在索引中。

## 版权与免责声明

- 数据与图片来源：**speedcubedb.com**，作者 **Gil Zussman**。原站内容版权归原作者所有。
- 本项目是**非官方离线备份**，与 SpeedCubeDB 无隶属关系，仅供学习与个人查阅。
- 若原作者认为本仓库不宜公开，请通过 Issue 联系，我会立即删除或调整。

## 致谢

感谢 SpeedCubeDB 提供的公开算法数据库，以及所有提交公式与投票的社区玩家。

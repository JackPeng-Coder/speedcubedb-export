# data/ 数据说明

本目录是 SpeedCubeDB 的完整算法数据导出，生成日期 2026-12-06。

## 层级

`data/index.json` 保存完整层级：

```text
puzzle（魔方）
└─ category（套系，如 OLL/ZBLL）
   └─ subset（子集，如 ZBLL U/1LLL 12；没有子集的套系直接是页面）
      └─ subgroups（子分组，如 Sune/Dot Case）
         └─ cases（case，如 OLL 1）
            ├─ algorithms（标准 + 备选）
            └─ orientations（F2L 等有方向标签的套系）
```

## 页面 JSON

每个可导出的套系/子集对应一个文件：`data/pages/{puzzle}/{pageId}.json`。

```jsonc
{
  "puzzle": { "slug": "3x3", "name": "3x3" },
  "category": { "id": "OLL", "name": "OLL" },
  "subset": null,
  "pageId": "OLL",
  "name": "OLL",
  "description": "Orientation of the Last Layer...",
  "statistics": { "cases": 57, "subgroups": 14, "algorithms": 2155 },
  "subgroups": [
    {
      "name": "Dot Case",
      "cases": [
        {
          "name": "OLL 1",
          "url": "https://www.speedcubedb.com/a/3x3/OLL/OLL%201",
          "image": { "type": "svg", "path": "images/3x3/OLL/001_OLL_1.svg" },
          "setup": "F R' F' R U2' F R' F' R2' U2' R'",
          "standard": "F (R U R' U') F' f (R U R' U') f'",
          "algorithms": [
            { "alg": "R U2 R2 F R F' U2 R' F R F'", "votes": 151, "etm": 11, "stm": 11, "faceMoves": "3GEN (R U F)", "order": 0 }
          ]
        }
      ]
    }
  ]
}
```

- `setup` 是原站的 setup 打乱公式（没有则为空字符串）。
- `algorithms` 是**全部备选公式**（已去重，不含标准公式）。`votes` 为社区票数，`etm/stm` 为步数，`faceMoves` 为转动集合。
- `orientations` 只在有方向标签的套系出现（F2L、Advanced F2L、部分 Pyraminx L4E）。每项包含 `index`、`name`（如 Front Right）和该方向自己的 `algorithms`（该方向的全部公式，不限于 4 条）。`algorithms` 是这些方向公式的扁平合集。
- `order` 是该公式在站点/接口中的原始顺序；PDF 展示时按票数、步数排序。
- 图片路径相对于仓库根目录。
- Skewb 的 131 张图为实验性生成：脚本读取原站 3D 查看器的 case 起始状态，渲染为平面等距 PNG；可用 `npm run images:skewb` 重新生成。

## CSV

- `cases.csv`：每个 case 一行，含 setup、方向名称、方向数量、标准公式、备选数量、Top 1 备选。
- `algorithms.csv`：每条公式一行，含方向（多方向时用 `; ` 分隔）、角色（standard/alternative）、排名、票数与步数。

## 统计

- Case：6,099
- 公式：21,948
- 示意图：6,099
- 页面 JSON：223

# AGENTS.md

本文件记录本仓库的开发约定，供人和 AI 协作者共同遵守。

## 分支模型

- **`main` 是主分支**，也是仓库的默认分支。它代表当前已发布的稳定版本，不直接在上面开发。
- **`dev` 是开发分支**。所有功能开发、bug 修复、数据更新都提交到 `dev`。
- 发布流程：`dev` 验证通过 → 合并到 `main` → 打 tag → 再发布小程序。

```
dev  ──●──●──●──●──●──●──▶  日常开发
              │
              └──merge──▶ main（主分支）──▶ tag v1.0.0 ──▶ 发布小程序
```

## 发布顺序

**先发布版本，再发布小程序。** 顺序不能颠倒：

1. 在 `dev` 上完成开发，`node tools/validate.js` 通过
2. 合并 `dev` → `main`
3. 在 `main` 上打 tag（如 `v1.0.0`）并推送
4. 用微信开发者工具上传小程序，版本号与 tag 对应

这样小程序线上版本永远能对应到一个确定的 git tag，出问题可以回溯。

## 数据更新

菜谱数据来自上游 [HowToCook](https://github.com/Anduin2017/HowToCook)，**不要手工改 `miniprogram/data/` 和图片目录**，它们都是生成物。

上游更新时：

```bash
node tools/sync-upstream.js    # 拉取上游 + 重新生成数据与图片
node tools/validate.js         # 校验
git add -A && git commit       # 提交到 dev
```

## 生成物与源文件

以下目录/文件由脚本生成，**不要手工编辑**：

| 路径 | 生成脚本 |
| --- | --- |
| `miniprogram/data/index.js` | `tools/build-data.js` |
| `miniprogram/pkg-recipe/data/bodies.js` | `tools/build-data.js` |
| `miniprogram/images/thumbs/` | `tools/build-data.js` |
| `miniprogram/pkg-recipe/images/steps/` | `tools/build-data.js` |

生成物需要提交进仓库，因为小程序要能直接导入运行，不依赖构建步骤。

## 提交前检查

```bash
node tools/validate.js
```

会检查页面文件完整性、组件引用、事件绑定、data 字段、WXML 闭合、CSS 变量、以及主包/分包体积是否超限。**校验不通过不要提交。**

## 包体积红线

微信限制：主包 2MB、单个分包 2MB、总计 20MB。当前主包约 1.25MB、分包约 1.32MB，余量不大。

新增图片或数据前先想清楚放主包还是分包。当前策略：主包只放索引和封面，正文与步骤图放 `pkg-recipe` 分包。

## 代码风格

- 页面逻辑用 `Page({})`，组件用 `Component({})`，不引入框架
- 样式用 `app.wxss` 里定义的 CSS 变量（`--brand`、`--text` 等），不要写死颜色
- 中文注释，说明「为什么」而不是「做了什么」

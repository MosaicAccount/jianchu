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

1. 在 `dev` 上完成开发，`npm run check` 通过
2. 合并 `dev` → `main`
3. 在 `main` 上打 tag（如 `v1.0.0`）并推送
4. 用微信开发者工具上传小程序，版本号与 tag 对应

这样小程序线上版本永远能对应到一个确定的 git tag，出问题可以回溯。

## 数据更新

菜谱数据来自上游 [HowToCook](https://github.com/Anduin2017/HowToCook)，**不要手工改 `miniprogram/data/` 和图片目录**，它们都是生成物。

上游更新时：

```bash
node tools/sync-upstream.js    # 拉取上游 + 重新生成数据与图片
npm run check                  # 校验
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
npm run check
```

等价于依次跑两个脚本：

- `node tools/validate.js` — 页面文件完整性、组件引用、事件绑定、data 字段、WXML 闭合、CSS 变量、主包/分包体积
- `node tools/check-first-paint.js` — 首屏渲染：`backgroundColorContent` 是否配置、四个 tab 页的 `data` 初值是否非空、`onLoad`/`onShow` 是否有多余的 `setData`

**校验不通过不要提交。**

## 首屏渲染约定

切 tab 时白屏闪一下，是「容器背景默认白色」+「首帧空数据」两件事叠加的结果。
改页面时守住这两条：

1. **每个 tab 页的 `.json` 都要配 `backgroundColorContent`**，取值对齐该页顶部渐变的起始色。
   不配就退回 `app.json` 的 `#FFFDF8`，和页面顶部的暖色渐变仍有色差。
2. **首屏数据在模块加载时算好，直接作为 `data` 初值**，不要留空数组等 `onLoad` 里 `setData`。
   `onShow` 只在数据真的变了时才 `setData`（收藏态同步这类）。

随机页的首屏计划同理：直接给最终结果，老虎机动画只留给用户主动点「换一批」时用。

## 包体积红线

微信限制：主包 2MB、单个分包 2MB、总计 20MB。当前主包约 1.26MB、分包约 1.32MB，余量不大。

新增图片或数据前先想清楚放主包还是分包。当前策略：主包只放索引和封面，正文与步骤图放 `pkg-recipe` 分包。

**主包余量只够再加约 129 张封面**（平均 5.9KB/张）。现在 374 道里有 199 道没封面，
上游一旦全部补齐，主包会涨到 2.4MB 直接超限。主包逼近 1.8MB 时就要做图片外置。

## 图片路径

**不要在页面里硬编码图片路径。** 统一走 `app.js` 的两个函数：

```js
app.thumbUrl(recipe.img)   // 封面，无图返回空串，调用方据此走 emoji 兜底
app.stepUrl(x.f)           // 步骤图
```

目录常量是 `THUMB_DIR` / `STEP_DIR`。将来换 CDN 或云存储只改这两个函数，
不用翻遍所有页面。

## 代码风格

- 页面逻辑用 `Page({})`，组件用 `Component({})`，不引入框架
- 样式用 `app.wxss` 里定义的 CSS 变量（`--brand`、`--text` 等），不要写死颜色
- 中文注释，说明「为什么」而不是「做了什么」

## 菜谱卡片的样式只有一个源头

同一道菜会出现在列表页（`components/recipe-card`）和随机页的「每天」分组里。
行内样式——112rpx 缩略图、30rpx 两行标题、一行「难度 + 耗时」、分类小胶囊——统一在
`app.wxss` 的「菜谱卡片行」段，类名前缀 `rr-`，两处都直接用，不再各写一套。
外层容器各自负责（列表卡片是白底投影，随机页是一行分隔线 + 右侧操作位）。

引用这些全局类的自定义组件必须开 `styleIsolation: 'apply-shared'`，
否则组件默认的样式隔离会让 `app.wxss` 的类完全不生效，卡片会掉成裸文字。

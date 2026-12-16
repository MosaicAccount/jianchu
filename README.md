# 简厨

一个把 [HowToCook](https://github.com/Anduin2017/HowToCook)（程序员做饭指南）搬进微信小程序的菜谱应用。

给自己和几个朋友用的小工具：**374 道菜谱，离线可用，打开即看**。

## 功能

| 功能 | 说明 |
| --- | --- |
| 菜谱浏览 | 按 10 个分类浏览，支持难度、耗时筛选 |
| 搜索 | 菜名、食材、难度、菜谱类型四个维度，可叠加筛选 |
| 随机挑选 | 一次随机 1~7 天，每天道数各自可调（周一 2 道、周三 4 道）；满意的单道菜可锁定，换一批时只重抽没锁定的；满意的结果可手动「保存为食单」 |
| 食单 | 收藏页切换查看多份命名食单：随机结果按天分组保存，也可在详情页或食单页自由组合菜谱；本地存储，不依赖登录 |
| 菜谱详情 | 原料、用量计算、分步操作（可勾选打勾）、成品与步骤图 |
| 收藏 | 本地存储，不依赖登录 |

## 快速开始

### 1. 准备菜谱数据

数据不是手工维护的，而是从 HowToCook 仓库解析生成：

```bash
# 克隆数据源（只需一次）
git clone --depth 1 https://github.com/Anduin2017/HowToCook.git /tmp/howtocook

# 生成小程序数据与图片
HOWTOCOOK_DIR=/tmp/howtocook node tools/build-data.js
```

产物：

```
miniprogram/data/index.js               主包 · 菜谱索引（列表/搜索/随机用）
miniprogram/pkg-recipe/data/bodies.js   分包 · 菜谱正文
miniprogram/images/thumbs/              主包 · 封面缩略图
miniprogram/pkg-recipe/images/steps/    分包 · 步骤图
```

### 2. 打开小程序

用[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)导入本目录即可。

`project.config.json` 里的 `appid` 已配置为正式的小程序 AppID。
如果 fork 本项目自己发布，替换成你自己的 AppID；只想本地看效果，改回 `touristappid`（游客模式）。

### 3. 校验

```bash
npm run check          # 静态校验 + 首屏渲染校验
```

`node tools/validate.js` 检查页面文件完整性、组件引用、事件绑定、data 字段、
WXML 闭合、CSS 变量、以及主包/分包体积是否超限。

`node tools/check-first-paint.js` 用一套最小的小程序运行时模拟直接跑四个 tab 页，
断言首帧数据非空、`onLoad` 不再 `setData`、`onShow` 在数据没变时不重绘——
这几条是「切 tab 白屏闪一下」的回归防线，详见下面「为什么切 tab 会白屏」。

## 分支与发布

- **`main`** — 主分支（默认分支），代表当前已发布的稳定版本
- **`dev`** — 开发分支，所有改动提交到这里

发布顺序：**先发版本，再发小程序**。

```bash
# 1. 在 dev 上开发并校验
npm run check

# 2. 合并到 main
git checkout main && git merge dev

# 3. 打 tag
git tag v1.0.0 && git push origin main --tags

# 4. 用微信开发者工具上传小程序，版本号与 tag 对应
```

这样线上小程序版本永远能对应到一个确定的 git tag。

## 上游数据更新

菜谱数据来自 HowToCook，上游更新后用一条命令同步：

```bash
node tools/sync-upstream.js    # 拉取上游 + 重新生成数据与图片
npm run check                  # 校验
git add -A && git commit       # 提交到 dev
```

脚本会把上游仓库克隆到 `.cache/HowToCook`（已 gitignore），
之后每次只做增量拉取。加 `--check` 可以只看上游有没有更新、不写入。

图片有缓存：源图没变就复用已有缩略图，源图变了会自动重新生成，
上游删掉的菜谱对应的旧图片也会被清理掉。

## 项目结构

```
miniprogram/
├── app.js / app.json / app.wxss     应用入口、路由、设计变量
├── data/index.js                    菜谱索引（自动生成）
├── images/
│   ├── tab/                         tabBar 图标
│   └── thumbs/                      封面缩略图（自动生成）
├── components/recipe-card/          菜谱卡片组件
├── pages/
│   ├── home/                        首页 · 分类浏览
│   ├── search/                      搜索页
│   ├── random/                      随机页（手动保存为食单）
│   ├── favorites/                   收藏 / 食单列表
│   ├── menu/                        食单详情（分组、移除、改名、删除）
│   └── menu-pick/                   向食单添加菜谱
├── utils/menus.js                   食单本地存储
├── pkg-recipe/                      分包
│   ├── data/bodies.js               菜谱正文（自动生成）
│   ├── images/steps/                步骤图（自动生成）
│   └── pages/detail/                菜谱详情页
└── utils/                           耗时格式化、筛选定义、食单存储等

tools/
├── build-data.js                    数据构建脚本
├── validate.js                      静态校验脚本
└── check-first-paint.js             首屏渲染校验（切 tab 白屏的回归防线）
```

## 几个设计决定

**为什么用分包？**
微信主包上限 2MB。374 道菜谱的正文 + 342 张图片远超这个限制，
所以主包只放「索引 + 封面」，正文和步骤图放进 `pkg-recipe` 分包，
首页预加载该分包，用户点进详情时基本无等待。

**为什么图片要压缩？**
原仓库图片共 108MB。构建脚本用 ImageMagick 统一压到
封面 200px / 步骤图 180px、质量 55-60，最终主包 1.25MB、分包 1.32MB。

**为什么没有后端？**
数据是静态的，全部打包进小程序，不需要服务器、不需要云开发、
不需要登录，断网也能用。菜谱更新时重新跑一次构建脚本即可。

**为什么切 tab 会白屏？**
第一次切到某个 tab 时，微信要新建一个 WebView 来渲染那个页面。webview 模式下
页面背景分三层，从下到上依次是：窗口背景（`backgroundColor`）、页面容器背景
（`backgroundColorContent`）、`page` 选择器的背景。容器背景**默认是白色**，
在页面 WXSS 生效之前就会先按白色绘制一帧，这就是那一下白闪。

叠加的第二个因素是首帧数据：`data` 初值如果是空数组，首帧渲染出来就是一张空页面，
等 `onLoad` / `onShow` 里的 `setData` 回来才填上内容，于是又重绘一次。

对应的两条修法：

1. `app.json` 的 `window` 和四个 tab 页的 `.json` 都配上 `backgroundColorContent`，
   取值对齐各页顶部渐变的起始色（`#FFF6EE` / `#FFF3E8`），首帧颜色直接连续
2. 首屏数据在**模块加载时**就算好，直接作为 `data` 初值；`onLoad` 不再 `setData`，
   `onShow` 在数据没变化时也不 `setData`。随机页的首屏计划同理——直接给最终结果，
   老虎机动画只留给用户主动点「换一批」时用

`tools/check-first-paint.js` 把这两条固化成了断言，改动页面时跑一下就知道有没有退化。

**包体积还有多少余量？**
主包 1.26MB / 2MB（余 760KB），分包 1.32MB / 2MB（余 680KB）。
封面平均 5.9KB/张，主包余量只够再加约 129 张——现在 374 道里有 199 道
没封面，如果上游哪天全部补齐，主包会涨到 2.4MB 直接超限。
所以**主包大约能撑到 500 道菜**，逼近 1.8MB 时就要考虑图片外置。

**将来换 CDN / 云存储要改哪里？**
图片路径已收敛到 `app.js` 的 `thumbUrl()` / `stepUrl()` 两个函数，
目录常量是 `THUMB_DIR` / `STEP_DIR`。页面里不再出现硬编码路径，
换图床只改这两个函数即可，不用翻遍所有页面。

**收藏会不会因为数据更新丢失？**
菜谱 id 是「分类/菜名」，上游改名或换分类后 id 就变了，旧收藏会指向
不存在的菜谱。收藏页会提示「有 N 道收藏的菜谱已下架或改名」并提供清理，
不静默丢弃。收藏页底部还展示当前数据版本（`v1 · 58c1b9a · 共 374 道`），
出问题时能一眼看出用户装的是哪一版。

**没有封面的菜谱怎么办？**
374 道里有 199 道原仓库没配图。列表和详情页用分类 emoji +
暖色渐变兜底，不会出现破图或空白。

## 数据来源与许可

菜谱内容来自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)，
该项目以 [Unlicense](https://github.com/Anduin2017/HowToCook/blob/master/LICENSE) 发布（公有领域）。

本项目代码以 MIT 许可发布。

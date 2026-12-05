# 简厨

一个把 [HowToCook](https://github.com/Anduin2017/HowToCook)（程序员做饭指南）搬进微信小程序的菜谱应用。

给自己和几个朋友用的小工具：**374 道菜谱，离线可用，打开即看**。

## 功能

| 功能 | 说明 |
| --- | --- |
| 菜谱浏览 | 按 10 个分类浏览，支持难度、耗时筛选 |
| 搜索 | 菜名、食材、难度、菜谱类型四个维度，可叠加筛选 |
| 随机挑选 | 一次随机 1~7 天的菜，可限定分类/难度/耗时范围；满意的结果可固定，换一批时只重抽没固定的 |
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

`project.config.json` 里的 `appid` 是 `touristappid`（游客模式），
自己发布时替换成你的小程序 AppID。

### 3. 校验

```bash
node tools/validate.js
```

会检查页面文件完整性、组件引用、事件绑定、data 字段、WXML 闭合、
CSS 变量、以及主包/分包体积是否超限。

## 分支与发布

- **`main`** — 主分支（默认分支），代表当前已发布的稳定版本
- **`dev`** — 开发分支，所有改动提交到这里

发布顺序：**先发版本，再发小程序**。

```bash
# 1. 在 dev 上开发并校验
node tools/validate.js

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
node tools/validate.js         # 校验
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
│   ├── random/                      随机页
│   └── favorites/                   收藏页
├── pkg-recipe/                      分包
│   ├── data/bodies.js               菜谱正文（自动生成）
│   ├── images/steps/                步骤图（自动生成）
│   └── pages/detail/                菜谱详情页
└── utils/util.js                    耗时格式化、难度文案等

tools/
├── build-data.js                    数据构建脚本
└── validate.js                      静态校验脚本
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

**没有封面的菜谱怎么办？**
374 道里有 199 道原仓库没配图。列表和详情页用分类 emoji +
暖色渐变兜底，不会出现破图或空白。

## 数据来源与许可

菜谱内容来自 [Anduin2017/HowToCook](https://github.com/Anduin2017/HowToCook)，
该项目以 [Unlicense](https://github.com/Anduin2017/HowToCook/blob/master/LICENSE) 发布（公有领域）。

本项目代码以 MIT 许可发布。

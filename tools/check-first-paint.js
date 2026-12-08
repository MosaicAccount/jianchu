#!/usr/bin/env node
/**
 * 简厨 · 首屏渲染校验
 *
 * 背景：切 tab 时页面会白屏闪一下。根因有三层，这个脚本盯住其中两层：
 *
 *   1. 页面容器背景色（backgroundColorContent）默认是白色，
 *      页面 WXSS 生效前会先按白色绘制一帧 —— 由 validate.js 之外的这里检查
 *   2. 页面 data 初值为空，首帧渲染空页面，等 onLoad/onShow 的 setData
 *      回来才填上内容，形成「空 → 有」的二次重绘
 *
 * 这里用一套最小的小程序运行时模拟（App / Page / wx），直接 require 页面文件，
 * 断言 data 初值非空、onLoad 不再 setData、onShow 在数据没变时不 setData。
 *
 * 用法：node tools/check-first-paint.js
 */

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const MP = path.join(ROOT, 'miniprogram')

// ---------- 最小运行时模拟 ----------

const storage = {}
global.wx = {
  getStorageSync: (k) => storage[k],
  setStorageSync: (k, v) => { storage[k] = v },
  setNavigationBarTitle: () => {},
  showToast: () => {},
  vibrateShort: () => {},
  navigateTo: () => {},
  switchTab: () => {},
}

let appInstance = null
global.App = (cfg) => { appInstance = cfg }
require(path.join(MP, 'app.js'))
global.getApp = () => appInstance
appInstance.onLaunch()

let captured = null
global.Page = (cfg) => { captured = cfg }

function loadPage(rel) {
  captured = null
  const file = path.join(MP, rel)
  delete require.cache[require.resolve(file)]
  require(file)
  if (!captured) throw new Error(`Page() 未被调用：${rel}`)
  return captured
}

/** 造一个最小可用的页面实例：data + setData + 方法绑定 */
function instantiate(cfg) {
  const inst = Object.create(cfg)
  inst.data = JSON.parse(JSON.stringify(cfg.data))
  inst.setData = function (patch, cb) {
    Object.assign(this.data, patch)
    if (cb) cb()
  }
  return inst
}

/** 包一层 setData 计数器 */
function countSetData(inst) {
  const counter = { n: 0 }
  const orig = inst.setData
  inst.setData = function (...args) {
    counter.n++
    return orig.apply(this, args)
  }
  return counter
}

// ---------- 断言 ----------

const results = []
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail })

// ---------- 1. 页面容器背景色 ----------

const appJson = JSON.parse(fs.readFileSync(path.join(MP, 'app.json'), 'utf8'))
check(
  'app.json 配置了 backgroundColorContent',
  !!appJson.window.backgroundColorContent,
  appJson.window.backgroundColorContent || '缺失'
)

const TAB_PAGES = ['pages/home/home', 'pages/search/search', 'pages/random/random', 'pages/favorites/favorites']
for (const p of TAB_PAGES) {
  const j = JSON.parse(fs.readFileSync(path.join(MP, `${p}.json`), 'utf8'))
  check(
    `${p} 覆盖了 backgroundColorContent`,
    !!j.backgroundColorContent,
    j.backgroundColorContent || '缺失（会退回 app.json 的值）'
  )
}

// ---------- 2. 首页首帧 ----------

{
  const cfg = loadPage('pages/home/home.js')
  const d = cfg.data
  check('home: list 首帧非空', d.list.length > 0, `list=${d.list.length}`)
  check('home: categories 首帧非空', d.categories.length > 1, `cats=${d.categories.length}`)
  check('home: total 与 list 自洽', d.total >= d.list.length, `total=${d.total}`)
  check('home: hasMore 正确', d.hasMore === (d.total > d.list.length), `hasMore=${d.hasMore}`)
  check('home: 卡片带 catName', d.list.every((r) => r.catName !== undefined))
  check('home: 卡片带 catEmoji', d.list.every((r) => !!r.catEmoji))
  check('home: _filtered 已就绪', cfg._filtered.length === d.total, `_filtered=${cfg._filtered.length}`)
  check('home: _page 已前进', cfg._page === 1, `_page=${cfg._page}`)

  const inst = instantiate(cfg)
  const c = countSetData(inst)
  cfg.onLoad.call(inst)
  check('home: onLoad 不再 setData', c.n === 0, `setData x${c.n}`)

  const before = inst.data.list.length
  cfg.onReachBottom.call(inst)
  check('home: 上拉能加载更多', inst.data.list.length > before, `${before} -> ${inst.data.list.length}`)

  cfg.onSelectCat.call(inst, { currentTarget: { dataset: { id: 'meat_dish' } } })
  check('home: 切分类后列表非空', inst.data.list.length > 0, `list=${inst.data.list.length}`)
  check('home: 切分类后全部命中', inst.data.list.every((r) => r.c === 'meat_dish'))
}

// ---------- 3. 搜索页首帧 ----------

{
  const cfg = loadPage('pages/search/search.js')
  const d = cfg.data
  check('search: list 首帧非空', d.list.length > 0, `list=${d.list.length}`)
  check('search: categories 首帧非空', d.categories.length > 1, `cats=${d.categories.length}`)
  check('search: total 正确', d.total === appInstance.globalData.recipes.length, `total=${d.total}`)
  check('search: filtering 首帧为 false', d.filtering === false)

  const inst = instantiate(cfg)
  const c = countSetData(inst)
  cfg.onLoad.call(inst)
  check('search: onLoad 不再 setData', c.n === 0, `setData x${c.n}`)

  c.n = 0
  cfg.onShow.call(inst)
  check('search: onShow 首屏不重复搜索', c.n === 0, `setData x${c.n}`)

  cfg.onConfirm.call(inst, { detail: { value: '鸡蛋' } })
  check('search: 搜「鸡蛋」有结果', inst.data.list.length > 0, `list=${inst.data.list.length}`)
  check('search: 搜「鸡蛋」filtering=true', inst.data.filtering === true)
  check('search: 搜「鸡蛋」有食材命中', Object.keys(inst.data.ingHits).length > 0,
    `hits=${Object.keys(inst.data.ingHits).length}`)

  // 回归：输入防抖期间切分类，必须用输入框里的新词。
  // 旧实现用还没落定的 submitted 先搜一次，素菜 + 旧词「牛肉」= 0 条，
  // 300ms 后定时器才用「鸡蛋」搜出结果，用户就看到「先空后好」。
  {
    const realSetTimeout = global.setTimeout
    const realClearTimeout = global.clearTimeout
    const pending = new Map()
    let seq = 0
    global.setTimeout = (fn) => { const id = ++seq; pending.set(id, fn); return id }
    global.clearTimeout = (id) => { pending.delete(id) }
    try {
      const r = instantiate(cfg)
      r.setData({ keyword: '牛肉', submitted: '牛肉' }, () => r.applySearch())
      r.onInput({ detail: { value: '鸡蛋' } })
      r.onSelectCat({ currentTarget: { dataset: { id: 'vegetable_dish' } } })
      check('search: 防抖中切分类用当前输入词', r.data.submitted === '鸡蛋',
        `submitted=${r.data.submitted}`)
      check('search: 防抖中切分类不会闪空列表', r.data.list.length > 0,
        `list=${r.data.list.length}`)
      check('search: 切分类后防抖已取消', pending.size === 0, `pending=${pending.size}`)
    } finally {
      global.setTimeout = realSetTimeout
      global.clearTimeout = realClearTimeout
    }
  }
}

// ---------- 4. 收藏页首帧 ----------

{
  const recipes = appInstance.globalData.recipes
  storage['jianchu:favorites'] = [recipes[0].id, recipes[5].id, 'not/exist']
  appInstance.loadFavorites()

  const cfg = loadPage('pages/favorites/favorites.js')
  const d = cfg.data
  check('favorites: list 首帧非空', d.list.length === 2, `list=${d.list.length}`)
  check('favorites: missingCount 正确', d.missingCount === 1, `missing=${d.missingCount}`)
  check('favorites: 卡片带 catName', d.list.every((r) => r.catName !== undefined))

  const inst = instantiate(cfg)
  const c = countSetData(inst)
  cfg.onLoad.call(inst)
  check('favorites: onLoad 不再 setData', c.n === 0, `setData x${c.n}`)

  c.n = 0
  cfg.onShow.call(inst)
  check('favorites: onShow 无变化不 setData', c.n === 0, `setData x${c.n}`)

  cfg.onPruneMissing.call(inst)
  check('favorites: 清理后 missingCount=0', inst.data.missingCount === 0)
  check('favorites: 清理后保留 2 条', inst.data.list.length === 2, `list=${inst.data.list.length}`)
}

// ---------- 5. 随机页首帧 ----------

{
  const cfg = loadPage('pages/random/random.js')
  const d = cfg.data
  check('random: plan 首帧非空', d.plan.length > 0, `plan=${d.plan.length}`)
  check('random: 每天至少 1 道', d.plan.every((t) => t.dishes.length >= 1))
  check('random: 首帧无重复菜', (() => {
    const ids = d.plan.reduce((a, t) => a.concat(t.dishes.map((x) => x.id)), [])
    return new Set(ids).size === ids.length
  })())
  check('random: totalDishes 正确',
    d.totalDishes === d.plan.reduce((n, t) => n + t.dishes.length, 0), `total=${d.totalDishes}`)
  check('random: poolSize 非空', d.poolSize > 0, `pool=${d.poolSize}`)
  check('random: 首帧不处于 rolling', d.rolling === false)
  check('random: 菜品有 thumb 字段', d.plan[0].dishes[0].thumb !== undefined)
  check('random: 菜品有 levelText', !!d.plan[0].dishes[0].levelText, d.plan[0].dishes[0].levelText)

  const inst = instantiate(cfg)
  const c = countSetData(inst)
  cfg.onLoad.call(inst)
  check('random: onLoad 不再 setData', c.n === 0, `setData x${c.n}`)

  c.n = 0
  cfg.onShow.call(inst)
  check('random: onShow 无变化不 setData', c.n === 0, `setData x${c.n}`)

  // 收藏状态变了，onShow 应该同步
  const id = inst.data.plan[0].dishes[0].id
  appInstance.toggleFavorite(id)
  c.n = 0
  cfg.onShow.call(inst)
  check('random: 收藏变化时 onShow 同步', c.n === 1, `setData x${c.n}`)
  check('random: 收藏态已更新', inst.data.plan[0].dishes[0].fav === true)

  // 加一道菜（animate 用同步假定时器跑完）
  const realSetInterval = global.setInterval
  const realClearInterval = global.clearInterval
  global.setInterval = (fn) => { fn(); fn(); return 1 }
  global.clearInterval = () => {}
  const day1Before = inst.data.plan[0].dishes.length
  cfg.onAddDish.call(inst, { currentTarget: { dataset: { day: 1 } } })
  check('random: 加一道菜生效', inst.data.plan[0].dishes.length === day1Before + 1,
    `${day1Before} -> ${inst.data.plan[0].dishes.length}`)
  global.setInterval = realSetInterval
  global.clearInterval = realClearInterval

  cfg.onSelectCat.call(inst, { currentTarget: { dataset: { id: 'meat_dish' } } })
  check('random: 切分类后 poolSize 变化',
    inst.data.poolSize > 0 && inst.data.poolSize < appInstance.globalData.recipes.length,
    `pool=${inst.data.poolSize}`)

  // 两个实例的状态必须互相独立：INITIAL 是模块级的，
  // 若 _plan 直接引用它，多个实例会共享同一份数组。
  const a = instantiate(cfg)
  const b = instantiate(cfg)
  cfg.onLoad.call(a)
  cfg.onLoad.call(b)
  check('random: 实例间 _plan 不共享引用', a._plan !== b._plan)
  check('random: 实例间菜品对象不共享', a._plan[0].dishes[0] !== b._plan[0].dishes[0])
}

// ---------- 输出 ----------

const failed = results.filter((r) => !r.ok)
console.log('简厨 · 首屏渲染校验')
console.log('')
for (const r of results) {
  console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.detail ? '  (' + r.detail + ')' : ''}`)
}
console.log('')
if (failed.length) {
  console.log(`✗ ${failed.length} / ${results.length} 项未通过`)
  process.exit(1)
} else {
  console.log(`✓ 全部 ${results.length} 项通过`)
}

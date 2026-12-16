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
// showModal 支持排队预设返回值，测试里用来模拟用户确认/取消和输入名称
const modalQueue = []
function queueModal(result) {
  modalQueue.push(result)
}
global.wx = {
  getStorageSync: (k) => storage[k],
  setStorageSync: (k, v) => { storage[k] = v },
  setNavigationBarTitle: () => {},
  showToast: () => {},
  vibrateShort: () => {},
  navigateTo: () => {},
  navigateBack: () => {},
  switchTab: () => {},
  showModal: (opts) => {
    const result = modalQueue.shift() || { confirm: false }
    if (opts.success) opts.success(result)
  },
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
  delete storage['jianchu:searches']
  const cfg = loadPage('pages/search/search.js')
  const d = cfg.data
  check('search: 首帧为搜索前页（不铺全量列表）',
    d.list.length === 0 && d.filtering === false, `list=${d.list.length}, filtering=${d.filtering}`)
  check('search: categories 首帧非空', d.categories.length > 1, `cats=${d.categories.length}`)
  check('search: 食材入口首帧非空', d.hotIngredients.length > 0, `ing=${d.hotIngredients.length}`)
  check('search: 食材入口都带命中数', d.hotIngredients.every((x) => x.count > 0))
  check('search: 快捷入口首帧非空', d.quickIntents.length > 0, `intents=${d.quickIntents.length}`)
  check('search: 快捷入口都带命中数', d.quickIntents.every((x) => x.count > 0))
  check('search: 最近搜索首帧为数组', Array.isArray(d.recentSearches))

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
  check('search: 搜「鸡蛋」也命中食材匹配的菜',
    inst.data.list.some((r) => r.n.indexOf('鸡蛋') < 0 &&
      (r.ing || []).concat(r.opt || []).some((x) => x.indexOf('鸡蛋') > -1)))
  check('search: 搜「鸡蛋」记入最近搜索',
    inst.data.recentSearches[0] === '鸡蛋' && storage['jianchu:searches'][0] === '鸡蛋')
  check('search: 结果带高亮词', inst.data.searchTerms.indexOf('鸡蛋') > -1,
    inst.data.searchTerms.join(','))
  check('search: 菜名已命中的结果不重复提示原因',
    inst.data.list.filter((r) => r.n.indexOf('鸡蛋') > -1).every((r) => !r.reason))
  check('search: 仅配料命中的结果带配料原因',
    inst.data.list.some((r) => r.n.indexOf('鸡蛋') < 0 && r.reason && r.reason.kind === 'ing' &&
      r.reason.tags.some((x) => x.indexOf('鸡蛋') > -1)))

  // 同义词：搜「番茄」要能搜到写成「西红柿」的菜谱
  cfg.onConfirm.call(inst, { detail: { value: '番茄' } })
  check('search: 搜「番茄」扩展出「西红柿」',
    inst.data.searchTerms.indexOf('番茄') > -1 && inst.data.searchTerms.indexOf('西红柿') > -1,
    inst.data.searchTerms.join(','))
  check('search: 搜「番茄」能命中写成西红柿的菜',
    inst.data.list.some((r) => r.n.indexOf('西红柿') > -1 ||
      (r.ing || []).concat(r.opt || []).some((x) => x.indexOf('西红柿') > -1)))

  // 清空关键词回到搜索前页，而不是重新铺全量列表
  cfg.onClear.call(inst)
  check('search: 清空关键词回到搜索前页',
    inst.data.filtering === false && inst.data.list.length === 0)
  check('search: 清空关键词保留历史', inst.data.recentSearches[0] === '番茄',
    inst.data.recentSearches.join('/'))

  // 回归：搜「西兰花」时，菜名里没有西兰花的「照烧鸡腿饭」必须说明是配料命中
  cfg.onConfirm.call(inst, { detail: { value: '西兰花' } })
  {
    const broccoli = inst.data.list.find((r) => r.n === '照烧鸡腿饭')
    check('search: 照烧鸡腿饭带配料命中原因',
      !!broccoli && !!broccoli.reason && broccoli.reason.kind === 'ing' &&
      broccoli.reason.tags.indexOf('西兰花') > -1,
      broccoli ? JSON.stringify(broccoli.reason) : '未找到')
    check('search: 菜名含西兰花的蒜蓉西兰花不提示原因',
      inst.data.list.filter((r) => r.n.indexOf('西兰花') > -1).every((r) => !r.reason))
  }

  // 其他入口改了历史，onShow 应该同步
  storage['jianchu:searches'] = ['土豆']
  c.n = 0
  cfg.onShow.call(inst)
  check('search: 历史变化时 onShow 同步',
    c.n === 1 && inst.data.recentSearches[0] === '土豆', `setData x${c.n}`)

  // 搜索前页：点食材 / 点快捷入口 / 筛选弹层 / 清空历史
  {
    delete storage['jianchu:searches']
    const cfg2 = loadPage('pages/search/search.js')
    const s = instantiate(cfg2)
    cfg2.onLoad.call(s)
    const c2 = countSetData(s)
    cfg2.onTapIngredient.call(s, { currentTarget: { dataset: { kw: '番茄' } } })
    check('search: 点食材只触发一次 setData（避免空列表闪一下）',
      c2.n === 1, `setData x${c2.n}`)
    check('search: 点食材直接出结果',
      s.data.submitted === '番茄' && s.data.filtering === true && s.data.list.length > 0,
      `list=${s.data.list.length}`)
    check('search: 点食材记入最近搜索',
      s.data.recentSearches[0] === '番茄' && storage['jianchu:searches'][0] === '番茄')

    c2.n = 0
    cfg2.onTapIntent.call(s, { currentTarget: { dataset: { id: 'quick15' } } })
    check('search: 快捷入口只触发一次 setData',
      c2.n === 1, `setData x${c2.n}`)
    check('search: 快捷入口清掉关键词并出结果',
      s.data.submitted === '' && s.data.filtering === true && s.data.total > 0 && s.data.filterDirty === true,
      `total=${s.data.total}`)
    check('search: 快捷入口结果都满足耗时条件',
      s.data.list.every((r) => r.t <= 15))

    cfg2.onOpenFilter.call(s)
    check('search: 可打开筛选弹层', s.data.filterOpen === true)
    cfg2.onSelectCat.call(s, { currentTarget: { dataset: { id: 'vegetable_dish' } } })
    check('search: 弹层内切分类不关闭弹层且结果收窄',
      s.data.filterOpen === true && s.data.list.every((r) => r.c === 'vegetable_dish'),
      `list=${s.data.list.length}`)
    cfg2.onResetFilter.call(s)
    check('search: 重置筛选后回到搜索前页',
      s.data.filtering === false && s.data.filterOpen === false && s.data.list.length === 0)

    s.setData({ recentSearches: ['番茄', '土豆'] })
    storage['jianchu:searches'] = ['番茄', '土豆']
    cfg2.onClearHistory.call(s)
    check('search: 清空最近搜索',
      s.data.recentSearches.length === 0 && storage['jianchu:searches'].length === 0)
  }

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
  // 前面的收藏页测试留了两条收藏；随机抽到同一道菜时 toggle 会变成取消收藏，
  // 让后面的「收藏态已更新」断言偶发失败，这里先清空收藏做隔离
  storage['jianchu:favorites'] = []
  appInstance.loadFavorites()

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

// ---------- 6. 食单数据层 ----------

{
  delete storage['jianchu:menus']
  const menusStore = require(path.join(MP, 'utils/menus.js'))
  const recipes = appInstance.globalData.recipes

  const m1 = menusStore.createMenu('周末晚餐', [
    { title: '第 1 天', ids: [recipes[0].id, recipes[1].id] },
    { title: '第 2 天', ids: [recipes[2].id] },
  ])
  check('menus: 创建并写入存储', !!m1 && menusStore.loadMenus().length === 1)
  check('menus: 保留随机保存的分组', m1.groups.length === 2 && m1.groups[0].title === '第 1 天')

  const add = menusStore.addRecipeToMenu(m1.id, recipes[3].id)
  check('menus: 向按天食单补菜新增自由添加组',
    add.ok && add.menu.groups.length === 3 &&
    add.menu.groups[2].title === '自由添加' && add.menu.groups[2].ids.length === 1)

  const dup = menusStore.addRecipeToMenu(m1.id, recipes[3].id)
  check('menus: 重复加入被拒绝', !dup.ok && dup.reason === 'duplicate')
  check('menus: 菜品计数正确', menusStore.countDishes(menusStore.getMenu(m1.id)) === 4)

  const t1 = menusStore.toggleRecipeInMenu(m1.id, recipes[0].id)
  check('menus: 切换移出菜谱',
    t1.ok && t1.added === false && !menusStore.menuHasRecipe(menusStore.getMenu(m1.id), recipes[0].id))
  const t2 = menusStore.toggleRecipeInMenu(m1.id, recipes[0].id)
  check('menus: 切换重新加入', t2.ok && t2.added === true)

  const removed = menusStore.removeRecipeAt(m1.id, 0, 0)
  check('menus: 按位置移除一道菜',
    removed.ok && menusStore.getMenu(m1.id).groups[0].ids.length === 1)
  check('menus: 重命名生效',
    menusStore.renameMenu(m1.id, '本周晚餐') && menusStore.getMenu(m1.id).name === '本周晚餐')
  check('menus: 删除食单', menusStore.deleteMenu(m1.id) && menusStore.loadMenus().length === 0)
}

// ---------- 7. 随机页手动保存为食单（不自动记忆） ----------

let savedMenuId = ''
{
  delete storage['jianchu:menus']
  delete storage['jianchu:random-plan']

  const cfg = loadPage('pages/random/random.js')
  const inst = instantiate(cfg)
  cfg.onLoad.call(inst)
  check('random: 不再自动保存随机计划', storage['jianchu:random-plan'] === undefined)

  // 切到 3 天，跑完整滚动动画落定结果
  const realSetInterval = global.setInterval
  const realClearInterval = global.clearInterval
  global.setInterval = (fn) => { for (let i = 0; i < 12; i++) fn(); return 1 }
  global.clearInterval = () => {}
  try {
    inst.setData({ days: 3 })
    cfg.roll.call(inst, 'all')
  } finally {
    global.setInterval = realSetInterval
    global.clearInterval = realClearInterval
  }
  check('random: 3 天计划已落定', inst.data.plan.length === 3 && inst.data.rolling === false)

  // 打开自定义命名弹窗，取消不产生食单
  cfg.onSaveMenu.call(inst)
  check('random: 保存时打开自定义命名弹窗',
    inst.data.nameDialogOpen === true && inst.data.nameDialogValue === '3 天随机食单')
  cfg.onSaveMenuCancel.call(inst)
  check('random: 取消保存关闭弹窗且不产生食单',
    inst.data.nameDialogOpen === false && storage['jianchu:menus'] === undefined)

  cfg.onSaveMenu.call(inst)
  cfg.onSaveMenuConfirm.call(inst, { detail: { value: '三天晚餐' } })
  check('random: 确认保存后关闭弹窗', inst.data.nameDialogOpen === false)
  const menusStore = require(path.join(MP, 'utils/menus.js'))
  const saved = menusStore.loadMenus()
  check('random: 手动保存生成一份食单',
    saved.length === 1 && saved[0].name === '三天晚餐' && saved[0].groups.length === 3)
  check('random: 保存时保留每天分组',
    saved[0] && saved[0].groups[0].title === '第 1 天' && saved[0].groups[2].title === '第 3 天')
  check('random: 保存内容与当前随机菜单一致',
    JSON.stringify(saved[0].groups.map((g) => g.ids)) ===
    JSON.stringify(inst.data.plan.map((t) => t.dishes.map((d) => d.id))))
  check('random: 保存后仍不写自动存档', storage['jianchu:random-plan'] === undefined)
  savedMenuId = saved[0].id
}

// ---------- 8. 收藏页食单分区与食单详情页 ----------

{
  const menusStore = require(path.join(MP, 'utils/menus.js'))
  const cfg = loadPage('pages/favorites/favorites.js')
  check('favorites: 食单列表首屏非空', cfg.data.menus.length === 1, `menus=${cfg.data.menus.length}`)
  check('favorites: 首屏仍是收藏分区', cfg.data.activePane === 'fav')
  check('favorites: 食单卡片摘要正确',
    cfg.data.menus[0].name === '三天晚餐' && cfg.data.menus[0].count === 3 &&
    cfg.data.menus[0].groupCount === 3)

  const inst = instantiate(cfg)
  cfg.onLoad.call(inst)
  const c = countSetData(inst)
  cfg.onShow.call(inst)
  check('favorites: 食单无变化时 onShow 不 setData', c.n === 0, `setData x${c.n}`)

  cfg.onSwitchPane.call(inst, { currentTarget: { dataset: { pane: 'menu' } } })
  check('favorites: 可切到食单分区', inst.data.activePane === 'menu')

  cfg.onCreateMenu.call(inst)
  check('favorites: 新建食单打开自定义弹窗', inst.data.nameDialogOpen === true)
  cfg.onCreateMenuConfirm.call(inst, { detail: { value: '周末聚餐' } })
  check('favorites: 新建食单写入存储', menusStore.loadMenus().length === 2)
  check('favorites: 新建后关闭弹窗并刷新列表',
    inst.data.nameDialogOpen === false && inst.data.menus.length === 2)

  // 食单详情页读取与移除
  const menuCfg = loadPage('pages/menu/menu.js')
  const menuInst = instantiate(menuCfg)
  menuCfg.onLoad.call(menuInst, { id: encodeURIComponent(savedMenuId) })
  check('menu: 详情页分组与总数正确',
    menuInst.data.menuName === '三天晚餐' && menuInst.data.groups.length === 3 &&
    menuInst.data.total === 3)
  const firstDish = menuInst.data.groups[0].dishes[0]
  menuCfg.onRemoveDish.call(menuInst, {
    currentTarget: { dataset: { group: menuInst.data.groups[0].gi, idx: firstDish.idx } },
  })
  check('menu: 详情页可逐道移除', menuInst.data.total === 2 &&
    menusStore.countDishes(menusStore.getMenu(savedMenuId)) === 2)

  // 添加菜谱页：加入新菜、重复加入不增加
  const pickCfg = loadPage('pages/menu-pick/menu-pick.js')
  const pickInst = instantiate(pickCfg)
  pickCfg.onLoad.call(pickInst, { id: encodeURIComponent(savedMenuId) })
  check('menu-pick: 载入目标食单与已加入集合',
    pickInst.data.menuName === '三天晚餐' && pickInst.data.addedCount === 2)
  const fresh = appInstance.globalData.recipes.find((x) => !pickInst.data.addedIds[x.id])
  pickCfg.onAdd.call(pickInst, { currentTarget: { dataset: { id: fresh.id } } })
  check('menu-pick: 点添加加入食单',
    pickInst.data.addedIds[fresh.id] === true && pickInst.data.addedCount === 3 &&
    menusStore.countDishes(menusStore.getMenu(savedMenuId)) === 3)
  pickCfg.onAdd.call(pickInst, { currentTarget: { dataset: { id: fresh.id } } })
  check('menu-pick: 重复点添加不增加', pickInst.data.addedCount === 3)

  // 详情页「加入食单」弹层：切换某道菜在某份食单里的状态
  const detailCfg = loadPage('pkg-recipe/pages/detail/detail.js')
  const detailInst = instantiate(detailCfg)
  const targetRecipe = appInstance.globalData.recipes.find((x) => x.id !== fresh.id && !menusStore.menuHasRecipe(menusStore.getMenu(savedMenuId), x.id))
  detailInst.setData({ recipe: targetRecipe })
  detailCfg.onOpenMenuSheet.call(detailInst)
  check('detail: 打开加入食单弹层并列出食单',
    detailInst.data.menuSheetOpen === true && detailInst.data.menuChoices.length === 2)
  const choice = detailInst.data.menuChoices.find((m) => m.id === savedMenuId)
  detailCfg.onToggleMenu.call(detailInst, { currentTarget: { dataset: { id: savedMenuId } } })
  const afterChoice = detailInst.data.menuChoices.find((m) => m.id === savedMenuId)
  check('detail: 点选切换加入状态', afterChoice.has === !choice.has)
  detailCfg.onToggleMenu.call(detailInst, { currentTarget: { dataset: { id: savedMenuId } } })
  const reverted = detailInst.data.menuChoices.find((m) => m.id === savedMenuId)
  check('detail: 再点一次恢复原状态', reverted.has === choice.has)

  // 详情页新建食单：自定义命名弹窗，确认后创建并自动加入当前菜
  detailCfg.onNewMenu.call(detailInst)
  check('detail: 新建食单打开自定义弹窗', detailInst.data.nameDialogOpen === true)
  detailCfg.onNewMenuConfirm.call(detailInst, { detail: { value: '周末晚餐' } })
  check('detail: 新建食单并自动加入当前菜',
    detailInst.data.nameDialogOpen === false &&
    detailInst.data.menuChoices.some((m) => m.name === '周末晚餐' && m.has === true) &&
    menusStore.loadMenus().length === 3)

  // 食单重命名弹窗预填当前名称
  menuCfg.onRename.call(menuInst)
  check('menu: 重命名打开自定义弹窗并预填名称',
    menuInst.data.nameDialogOpen === true && menuInst.data.nameDialogValue === '三天晚餐')
  menuCfg.onRenameConfirm.call(menuInst, { detail: { value: '本周晚餐' } })
  check('menu: 确认重命名后关闭弹窗并更新',
    menuInst.data.nameDialogOpen === false && menuInst.data.menuName === '本周晚餐')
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

/**
 * 随机页 · 今天吃什么
 *
 * 交互设计：
 *  - 一次可以随机 1~7 天的菜，每天的道数各自可调（周一 2 道、周三 4 道）
 *  - 满意的单道菜点「锁定」，换一批时只重抽没锁定的，避免全盘推倒重来
 *  - 「全部重来」清空锁定，保留每天的道数，只把菜换掉
 *  - 抽取时先快速滚动候选菜名（老虎机效果），再定格到结果
 *  - 支持按分类 / 难度 / 耗时限定随机范围，避免随机到做不了的菜
 *  - 满意的结果点「保存为食单」，按天分组存进食单；随机页本身不自动记忆
 */

const app = getApp()
const { duration, levelText, durationBucket } = require('../../utils/util')
const {
  DIFFICULTY_FILTERS, TIME_FILTERS, DEFAULT_FILTER, isFilterDirty, describeFilter,
} = require('../../utils/filters')
const menusStore = require('../../utils/menus')

const MIN_DAYS = 1
const MAX_DAYS = 7
const MIN_DISHES = 1
const MAX_DISHES = 6

const DAY_OPTIONS = []
for (let d = MIN_DAYS; d <= MAX_DAYS; d++) DAY_OPTIONS.push(d)

/** Fisher–Yates 洗牌，返回新数组，不改动入参 */
function shuffle(list) {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = a[i]
    a[i] = a[j]
    a[j] = t
  }
  return a
}

/** 深拷贝一份计划，避免多个页面实例共享模块级 INITIAL 里的同一份数组 */
function clonePlan(plan) {
  return plan.map((t) => ({
    day: t.day,
    dishes: t.dishes.map((d) => ({ ...d })),
  }))
}

/** 菜谱 → 视图模型 */
function makeVm(recipe, pinned, catMap) {
  const cat = catMap[recipe.c] || {}
  return {
    id: recipe.id,
    n: recipe.n,
    img: recipe.img || '',
    thumb: app.thumbUrl(recipe.img),
    catName: cat.name || '',
    catEmoji: cat.emoji || '🍽',
    d: recipe.d,
    timeText: duration(recipe.t),
    levelText: levelText(recipe.d),
    pinned: !!pinned,
    fav: app.isFavorite(recipe.id),
    rollName: '',
  }
}

/** 按筛选条件取候选池 */
function filterPool(activeCat, difficulty, timeBucket) {
  return app.globalData.recipes.filter((r) => {
    if (activeCat !== 'all' && r.c !== activeCat) return false
    if (difficulty && r.d !== difficulty) return false
    if (timeBucket !== 'all' && durationBucket(r.t) !== timeBucket) return false
    return true
  })
}

/** 计划里所有菜摊平成一维，很多统计都要用 */
function flatPlan(plan) {
  const out = []
  ;(plan || []).forEach((t) => { out.push.apply(out, t.dishes) })
  return out
}

/** 主按钮文案：按「道」说清楚会换几道 */
function rollLabelText(pinnedCount, total) {
  if (total <= 1) return '换一道'
  const left = total - pinnedCount
  if (left <= 0) return '全部已锁定'
  return pinnedCount ? `换掉未锁定的 ${left} 道` : '换一批'
}

function buildHintText(pool, plan) {
  if (!pool.length) return ''
  const all = flatPlan(plan)
  if (pool.length < all.length) {
    return `符合条件的菜谱只有 ${pool.length} 道，结果会重复`
  }
  const poolIds = {}
  pool.forEach((r) => { poolIds[r.id] = true })
  const outside = all.filter((d) => d.pinned && !poolIds[d.id]).length
  if (outside) return `有 ${outside} 道锁定的菜不在当前筛选范围内`
  return ''
}

/**
 * 首屏计划在模块加载时直接抽好，不走老虎机动画。
 *
 * 随机页是 tab 页，第一次切过来才注入模块。若 data.plan 初值为空、
 * 再在 onLoad 里跑 12 帧滚动动画，用户会先看到一帧空页面，
 * 然后才看到菜名滚动——切 tab 时的白屏闪烁就是这么来的。
 * 首帧直接给最终结果，动画只留给用户主动点「换一批」时用。
 */
function buildInitialPlan(pool, days, catMap) {
  const plan = []
  const used = {}
  for (let i = 0; i < days; i++) {
    const dishes = []
    for (let k = 0; k < MIN_DISHES; k++) {
      const fresh = pool.filter((r) => !used[r.id])
      const from = fresh.length ? fresh : pool
      const pick = from[Math.floor(Math.random() * from.length)]
      used[pick.id] = true
      dishes.push(makeVm(pick, false, catMap))
    }
    plan.push({ day: i + 1, dishes })
  }
  return plan
}

function buildInitial() {
  const cats = app.globalData.categories
  const catMap = {}
  cats.forEach((c) => { catMap[c.id] = c })

  const pool = filterPool('all', 0, 'all')
  const plan = pool.length ? buildInitialPlan(pool, MIN_DAYS, catMap) : []
  const totalDishes = flatPlan(plan).length

  return {
    categories: [{ id: 'all', name: '全部', emoji: '🍽' }].concat(cats),
    catMap,
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    days: MIN_DAYS,
    pool,
    plan,
    poolSize: pool.length,
    totalDishes,
    pinnedCount: 0,
    rollLabel: rollLabelText(0, totalDishes),
    filterSummary: '全部菜谱',
    filterDirty: false,
    hint: buildHintText(pool, plan),
  }
}

const INITIAL = buildInitial()

Page({
  data: {
    categories: INITIAL.categories,
    // 显式列出而不是展开 DEFAULT_FILTER：tools/validate.js 静态解析 data 顶层键，
    // 展开写法会让它认不出这些字段，校验告警会整片失效
    activeCat: INITIAL.activeCat,
    difficulty: INITIAL.difficulty,
    timeBucket: INITIAL.timeBucket,
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,

    // 天数选择
    dayOptions: DAY_OPTIONS,
    days: INITIAL.days,
    minDishes: MIN_DISHES,
    maxDishes: MAX_DISHES,

    // 当前计划：[{ day, dishes: [vm] }]
    plan: INITIAL.plan,
    // 老虎机滚动中
    rolling: false,
    // 已锁定的菜数（按道计，不是按天）
    pinnedCount: INITIAL.pinnedCount,
    // 计划里的总菜数
    totalDishes: INITIAL.totalDishes,
    // 主按钮文案
    rollLabel: INITIAL.rollLabel,
    // 候选池大小
    poolSize: INITIAL.poolSize,
    // 筛选弹层是否展开
    filterOpen: false,
    // 收起态那一行显示的筛选摘要
    filterSummary: INITIAL.filterSummary,
    // 是否有非默认筛选（决定摘要行是否高亮）
    filterDirty: INITIAL.filterDirty,
    // 池子不够 / 锁定项超出筛选范围时的提示
    hint: INITIAL.hint,
    // 保存为食单的命名弹窗
    nameDialogOpen: false,
    nameDialogValue: '',
  },

  // 实例私有状态。这里只声明类型，真正的值在 onLoad 里挂到实例上，
  // 避免多个页面实例共享模块级的同一份数组（tab 页虽然只有一个实例，
  // 但 reLaunch 重建后仍会复用这份原型上的引用，容易埋坑）。
  _pool: null,
  _plan: null,
  _catMap: null,
  _rollTimer: null,
  _slots: null,
  // 上一批的 id，用于尽量避免连续两次抽到同一批菜
  _lastIds: null,

  onLoad() {
    // 首屏计划已作为 data 初值，这里只把状态挂到实例上并同步标题，不 setData。
    // 克隆一份：INITIAL 是模块级的，直接引用会让多个页面实例共享同一份数组。
    this._catMap = INITIAL.catMap
    this._pool = INITIAL.pool
    this._plan = clonePlan(INITIAL.plan)
    this._lastIds = flatPlan(this._plan).map((d) => d.id)
    this.syncTitle()
  },

  onUnload() {
    if (this._rollTimer) clearInterval(this._rollTimer)
  },

  onShow() {
    // 从详情页回来时同步收藏态；滚动动画期间不动，避免打断。
    // 首次进入时收藏态已随 data 初值算好，这里没有变化就不 setData，
    // 否则首帧渲染完会立刻再整页重绘一次，正是切 tab 时闪一下的来源。
    if (this.data.rolling || !this._plan.length) return

    let changed = false
    const next = this._plan.map((t) => ({
      ...t,
      dishes: t.dishes.map((d) => {
        const fav = app.isFavorite(d.id)
        if (fav === d.fav) return d
        changed = true
        return { ...d, fav }
      }),
    }))
    if (!changed) return

    this._plan = next
    this.setData({ plan: this._plan })
  },

  // ---------- 候选池 ----------

  rebuildPool() {
    const { activeCat, difficulty, timeBucket } = this.data
    this._pool = filterPool(activeCat, difficulty, timeBucket)
    const state = { activeCat, difficulty, timeBucket }
    this.setData({
      poolSize: this._pool.length,
      filterSummary: describeFilter(state, this.data.categories) || '全部菜谱',
      filterDirty: isFilterDirty(state),
    })
  },

  // ---------- 视图模型 ----------

  makeVm(recipe, pinned) {
    return makeVm(recipe, pinned, this._catMap)
  },

  /** 计划里所有菜摊平成一维，很多统计都要用 */
  flat(plan) {
    return flatPlan(plan)
  },

  // ---------- 抽取 ----------

  /**
   * 重新生成计划
   * @param {'none'|'pinned'|'all'} keep
   *   none   —— 全部重抽，但保留每天的道数（「全部重来」）
   *   pinned —— 保留已锁定的菜，其余重抽（「换一批」）
   *   all    —— 保留现有结果，只补足 / 裁掉天数（改天数时用）
   */
  roll(keep) {
    const days = this.data.days
    const pool = this._pool

    if (!pool.length) {
      this._plan = []
      this.setData({
        plan: [], pinnedCount: 0, totalDishes: 0,
        rolling: false, hint: '', rollLabel: this.rollLabel(0, 0),
      })
      return
    }

    // 1. 先定结构：每天几道，哪些菜留下
    const target = []
    for (let i = 0; i < days; i++) {
      const oldDay = this._plan[i]
      if (!oldDay) {
        // 新增的一天，默认 1 道
        target.push({ day: i + 1, dishes: [null] })
        continue
      }
      const dishes = oldDay.dishes.map((d) => {
        const keepIt = keep === 'all' || (keep === 'pinned' && d.pinned)
        return keepIt ? d : null
      })
      target.push({ day: i + 1, dishes })
    }

    // 2. 统计要抽几道，并排除已占用的
    const used = {}
    target.forEach((t) => t.dishes.forEach((d) => { if (d) used[d.id] = true }))
    const need = target.reduce((n, t) => n + t.dishes.filter((x) => !x).length, 0)

    // 3. 抽
    const candidates = pool.filter((r) => !used[r.id])
    const picks = this.draw(candidates, need, pool)

    // 4. 填回占位
    let k = 0
    target.forEach((t) => {
      t.dishes = t.dishes.map((d) => {
        if (d) return d
        const vm = this.makeVm(picks[k++], false)
        vm.isNew = true
        return vm
      })
    })

    this._lastIds = this.flat(target).map((d) => d.id)
    this.animate(target)
  },

  /** 从候选里抽 need 道，尽量不重复、尽量避开上一批 */
  draw(candidates, need, pool) {
    if (need <= 0) return []

    if (candidates.length >= need) {
      // 池子够：优先用上一批没出现过的，避免连着两次抽到同一批菜
      const fresh = candidates.filter((r) => this._lastIds.indexOf(r.id) < 0)
      const from = fresh.length >= need ? fresh : candidates
      return shuffle(from).slice(0, need)
    }

    // 池子不够：先取完候选，再循环补足。结果会重复，由 hint 提示用户
    const base = candidates.length ? candidates : pool
    const out = shuffle(base)
    let i = 0
    while (out.length < need) {
      out.push(base[i % base.length])
      i++
    }
    return out.slice(0, need)
  },

  /** 老虎机动画：新抽到的菜滚动菜名，锁定的菜保持不动 */
  animate(plan) {
    if (this._rollTimer) {
      clearInterval(this._rollTimer)
      this._rollTimer = null
    }

    const hasNew = plan.some((t) => t.dishes.some((d) => d.isNew))
    if (!hasNew) {
      this.commit(plan)
      return
    }

    this._slots = plan
    this.setData({ rolling: true })
    let ticks = 0
    const total = 12
    this._rollTimer = setInterval(() => {
      ticks++
      const done = ticks >= total
      const view = plan.map((t) => ({
        ...t,
        dishes: t.dishes.map((d) => {
          if (!d.isNew || done) return d
          return { ...d, rollName: this._pool[Math.floor(Math.random() * this._pool.length)].n }
        }),
      }))
      this.setData({ plan: view })
      if (done) {
        clearInterval(this._rollTimer)
        this._rollTimer = null
        this.commit(plan)
      }
    }, 70)
  },

  /** 动画结束，落定最终结果 */
  commit(plan) {
    this._slots = null
    this._plan = plan.map((t) => ({
      day: t.day,
      dishes: t.dishes.map((d) => {
        const vm = { ...d }
        delete vm.isNew
        vm.rollName = ''
        return vm
      }),
    }))

    const all = this.flat(this._plan)
    const pinnedCount = all.filter((d) => d.pinned).length
    this.setData({
      plan: this._plan,
      rolling: false,
      pinnedCount,
      totalDishes: all.length,
      rollLabel: this.rollLabel(pinnedCount, all.length),
      hint: this.buildHint(),
    })
  },

  /** 主按钮文案：按「道」说清楚会换几道 */
  rollLabel(pinnedCount, total) {
    return rollLabelText(pinnedCount, total)
  },

  buildHint() {
    return buildHintText(this._pool, this._plan)
  },

  syncTitle() {
    const days = this.data.days
    wx.setNavigationBarTitle({ title: days > 1 ? `${days} 天吃什么` : '今天吃什么' })
  },

  // ---------- 交互 ----------

  onSelectDays(e) {
    if (this.data.rolling) return
    const days = Number(e.currentTarget.dataset.days)
    if (!days || days === this.data.days) return
    if (days < MIN_DAYS || days > MAX_DAYS) return

    this.setData({ days }, () => {
      this.roll('all')
      this.syncTitle()
    })
  },

  /** 某天加一道菜 */
  onAddDish(e) {
    if (this.data.rolling) return
    const day = Number(e.currentTarget.dataset.day)
    const i = day - 1
    const t = this._plan[i]
    if (!t) return

    if (t.dishes.length >= MAX_DISHES) {
      wx.showToast({ title: `每天最多 ${MAX_DISHES} 道`, icon: 'none' })
      return
    }
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }

    const used = {}
    this.flat(this._plan).forEach((d) => { used[d.id] = true })
    const candidates = this._pool.filter((r) => !used[r.id])
    const picks = this.draw(candidates, 1, this._pool)
    const vm = this.makeVm(picks[0], false)
    vm.isNew = true

    const next = this._plan.map((x, idx) => (
      idx === i ? { ...x, dishes: x.dishes.concat([vm]) } : x
    ))
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    this.animate(next)
  },

  /** 某天减一道菜 */
  onRemoveDish(e) {
    if (this.data.rolling) return
    const day = Number(e.currentTarget.dataset.day)
    const i = day - 1
    const t = this._plan[i]
    if (!t) return

    if (t.dishes.length <= MIN_DISHES) {
      wx.showToast({ title: '每天至少 1 道', icon: 'none' })
      return
    }

    // 优先移除没锁定的，避免误删用户已经锁定好的菜
    const dishes = t.dishes.slice()
    let removeAt = dishes.length - 1
    for (let k = dishes.length - 1; k >= 0; k--) {
      if (!dishes[k].pinned) { removeAt = k; break }
    }
    dishes.splice(removeAt, 1)

    const next = this._plan.map((x, idx) => (idx === i ? { ...x, dishes } : x))
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    this.commit(next)
  },

  onRoll() {
    if (this.data.rolling) return
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }
    const all = this.flat(this._plan)
    if (all.length && this.data.pinnedCount >= all.length) {
      wx.showToast({ title: '已全部锁定', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    this.roll('pinned')
  },

  onRerollAll() {
    if (this.data.rolling) return
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    // 保留每天的道数，只把菜换掉
    this.roll('none')
  },

  onTogglePin(e) {
    if (this.data.rolling) return
    const day = Number(e.currentTarget.dataset.day)
    const idx = Number(e.currentTarget.dataset.idx)
    const t = this._plan[day - 1]
    if (!t || !t.dishes[idx]) return

    const pinned = !t.dishes[idx].pinned
    this._plan = this._plan.map((x, di) => {
      if (di !== day - 1) return x
      return {
        ...x,
        dishes: x.dishes.map((d, k) => (k === idx ? { ...d, pinned } : d)),
      }
    })

    const all = this.flat(this._plan)
    const pinnedCount = all.filter((d) => d.pinned).length
    this.setData({
      plan: this._plan,
      pinnedCount,
      rollLabel: this.rollLabel(pinnedCount, all.length),
      hint: this.buildHint(),
    })
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    wx.showToast({ title: pinned ? '已锁定，换一批时保留' : '已取消锁定', icon: 'none' })
  },

  onToggleFav(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const nowFav = app.toggleFavorite(id)

    const patch = (d) => (d.id === id ? { ...d, fav: nowFav } : d)
    this._plan = this._plan.map((t) => ({ ...t, dishes: t.dishes.map(patch) }))
    // 滚动动画期间 _plan 还没落到视图上，同步改一份，避免 commit 时被旧状态覆盖
    if (this._slots) {
      this._slots = this._slots.map((t) => ({ ...t, dishes: t.dishes.map(patch) }))
    }
    this.setData({ plan: this._plan })
    wx.showToast({ title: nowFav ? '已收藏' : '已取消收藏', icon: 'none' })
  },

  /** 打开保存食单弹窗，默认填一个可改的名字 */
  onSaveMenu() {
    if (this.data.rolling) return
    const all = this.flat(this._plan)
    if (!all.length) {
      wx.showToast({ title: '当前没有可保存的菜单', icon: 'none' })
      return
    }
    const days = this.data.days
    const defaultName = days > 1 ? `${days} 天随机食单` : '今日随机食单'
    this.setData({ nameDialogOpen: true, nameDialogValue: defaultName })
  },

  onSaveMenuCancel() {
    this.setData({ nameDialogOpen: false })
  },

  onSaveMenuConfirm(e) {
    const name = ((e.detail && e.detail.value) || '').trim()
    if (!name) return
    const days = this.data.days
    const groups = this._plan.map((t) => ({
      title: days > 1 ? `第 ${t.day} 天` : '今天',
      ids: t.dishes.map((d) => d.id),
    }))
    const menu = menusStore.createMenu(name, groups)
    this.setData({ nameDialogOpen: false })
    if (!menu) {
      wx.showToast({ title: '保存失败，请重试', icon: 'none' })
      return
    }
    wx.showToast({ title: '已保存到食单', icon: 'none' })
  },

  onOpenDetail(e) {
    if (this.data.rolling) return
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(id)}` })
  },

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.setData({ activeCat: id }, () => {
      this.rebuildPool()
      this.roll('pinned')
    })
  },

  onSelectDifficulty(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (id === this.data.difficulty) return
    this.setData({ difficulty: id }, () => {
      this.rebuildPool()
      this.roll('pinned')
    })
  },

  onSelectTime(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.timeBucket) return
    this.setData({ timeBucket: id }, () => {
      this.rebuildPool()
      this.roll('pinned')
    })
  },

  onOpenFilter() {
    if (this.data.rolling) return
    this.setData({ filterOpen: true })
  },

  onCloseFilter() {
    this.setData({ filterOpen: false })
  },

  /** 弹层内滚动不该带动页面，catchtouchmove 需要一个空处理函数 */
  noop() {},

  onResetFilter() {
    this.setData({ ...DEFAULT_FILTER, filterOpen: false }, () => {
      this.rebuildPool()
      this.roll('none')
    })
  },

  onShareAppMessage() {
    const days = this.data.days
    const first = this._plan[0] && this._plan[0].dishes[0]
    return {
      title: days > 1
        ? `简厨食单 · ${days} 天吃什么`
        : (first ? `简厨食单 · 今天吃「${first.n}」` : '简厨食单 · 今天吃什么'),
      path: '/pages/random/random',
    }
  },
})

/**
 * 随机页 · 今天吃什么
 *
 * 交互设计：
 *  - 一次可以随机 1~7 天的菜，每天的道数各自可调（周一 2 道、周三 4 道）
 *  - 满意的单道菜点 📌 固定，换一批时只重抽没固定的，避免全盘推倒重来
 *  - 「全部重来」清空固定，保留每天的道数，只把菜换掉
 *  - 抽取时先快速滚动候选菜名（老虎机效果），再定格到结果
 *  - 支持按分类 / 难度 / 耗时限定随机范围，避免随机到做不了的菜
 */

const app = getApp()
const { duration, levelText, durationBucket } = require('../../utils/util')

const MIN_DAYS = 1
const MAX_DAYS = 7
const MIN_DISHES = 1
const MAX_DISHES = 6

const DAY_OPTIONS = []
for (let d = MIN_DAYS; d <= MAX_DAYS; d++) DAY_OPTIONS.push(d)

const DIFFICULTY_FILTERS = [
  { id: 0, label: '不限' },
  { id: 1, label: '★' },
  { id: 2, label: '★★' },
  { id: 3, label: '★★★' },
  { id: 4, label: '★★★★' },
  { id: 5, label: '★★★★★' },
]

const TIME_FILTERS = [
  { id: 'all', label: '不限耗时' },
  { id: 'quick', label: '15 分钟内' },
  { id: 'normal', label: '30 分钟内' },
  { id: 'slow', label: '1 小时内' },
]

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

Page({
  data: {
    categories: [],
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,

    // 天数选择
    dayOptions: DAY_OPTIONS,
    days: MIN_DAYS,
    minDishes: MIN_DISHES,
    maxDishes: MAX_DISHES,

    // 当前计划：[{ day, dishes: [vm] }]
    plan: [],
    // 老虎机滚动中
    rolling: false,
    // 已固定的菜数（按道计，不是按天）
    pinnedCount: 0,
    // 计划里的总菜数
    totalDishes: 0,
    // 主按钮文案
    rollLabel: '换一道',
    // 候选池大小
    poolSize: 0,
    // 池子不够 / 固定项超出筛选范围时的提示
    hint: '',
  },

  _pool: [],
  _plan: [],
  _catMap: {},
  _rollTimer: null,
  _slots: null,
  // 上一批的 id，用于尽量避免连续两次抽到同一批菜
  _lastIds: [],

  onLoad() {
    const cats = app.globalData.categories
    const catMap = {}
    cats.forEach((c) => { catMap[c.id] = c })
    this._catMap = catMap

    this.setData({
      categories: [{ id: 'all', name: '全部', emoji: '🍽' }].concat(cats),
    })
    this.rebuildPool()
    this.roll('none')
    this.syncTitle()
  },

  onUnload() {
    if (this._rollTimer) clearInterval(this._rollTimer)
  },

  onShow() {
    // 从详情页回来时同步收藏态；滚动动画期间不动，避免打断
    if (this.data.rolling || !this._plan.length) return
    this._plan = this._plan.map((t) => ({
      ...t,
      dishes: t.dishes.map((d) => ({ ...d, fav: app.isFavorite(d.id) })),
    }))
    this.setData({ plan: this._plan })
  },

  // ---------- 候选池 ----------

  rebuildPool() {
    const { activeCat, difficulty, timeBucket } = this.data
    this._pool = app.globalData.recipes.filter((r) => {
      if (activeCat !== 'all' && r.c !== activeCat) return false
      if (difficulty && r.d !== difficulty) return false
      if (timeBucket !== 'all' && durationBucket(r.t) !== timeBucket) return false
      return true
    })
    this.setData({ poolSize: this._pool.length })
  },

  // ---------- 视图模型 ----------

  makeVm(recipe, pinned) {
    const cat = this._catMap[recipe.c] || {}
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
  },

  /** 计划里所有菜摊平成一维，很多统计都要用 */
  flat(plan) {
    const out = []
    ;(plan || []).forEach((t) => { out.push.apply(out, t.dishes) })
    return out
  },

  // ---------- 抽取 ----------

  /**
   * 重新生成计划
   * @param {'none'|'pinned'|'all'} keep
   *   none   —— 全部重抽，但保留每天的道数（「全部重来」）
   *   pinned —— 保留已固定的菜，其余重抽（「换一批」）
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

  /** 老虎机动画：新抽到的菜滚动菜名，固定的菜保持不动 */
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
    if (total <= 1) return '换一道'
    const left = total - pinnedCount
    if (left <= 0) return '全部已固定'
    return pinnedCount ? `换掉没固定的 ${left} 道` : '换一批'
  },

  buildHint() {
    const pool = this._pool
    if (!pool.length) return ''
    const all = this.flat(this._plan)
    if (pool.length < all.length) {
      return `符合条件的菜谱只有 ${pool.length} 道，结果会重复`
    }
    const poolIds = {}
    pool.forEach((r) => { poolIds[r.id] = true })
    const outside = all.filter((d) => d.pinned && !poolIds[d.id]).length
    if (outside) return `有 ${outside} 道固定的菜不在当前筛选范围内`
    return ''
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

    // 优先移除没固定的，避免误删用户已经固定好的菜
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
      wx.showToast({ title: '全部已固定，点「全部重来」', icon: 'none' })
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
    wx.showToast({ title: pinned ? '已固定，换一批时保留' : '已取消固定', icon: 'none' })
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

  onResetFilter() {
    this.setData({ activeCat: 'all', difficulty: 0, timeBucket: 'all' }, () => {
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

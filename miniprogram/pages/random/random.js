/**
 * 随机页 · 今天吃什么
 *
 * 交互设计：
 *  - 一次可以随机 1~7 天的菜，解决「这周吃什么」而不只是「今天吃什么」
 *  - 满意的结果点「固定」，换一批时只重抽没固定的，避免全盘推倒重来
 *  - 「全部重来」清空固定，整批重新随机
 *  - 抽取时先快速滚动候选菜名（老虎机效果），再定格到结果
 *  - 支持按分类 / 难度 / 耗时限定随机范围，避免随机到做不了的菜
 */

const app = getApp()
const { duration, levelText, durationBucket } = require('../../utils/util')

const MIN_DAYS = 1
const MAX_DAYS = 7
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

    // 当前计划，每项对应一天（视图模型）
    plan: [],
    // 老虎机滚动中
    rolling: false,
    // 已固定的天数
    pinnedCount: 0,
    // 主按钮文案（随固定数量变化）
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
    this._plan = this._plan.map((vm) => ({ ...vm, fav: app.isFavorite(vm.id) }))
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

  makeVm(recipe, day, pinned) {
    const cat = this._catMap[recipe.c] || {}
    return {
      day,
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

  // ---------- 抽取 ----------

  /**
   * 重新生成计划
   * @param {'none'|'pinned'|'all'} keep
   *   none   —— 全部重抽（「全部重来」）
   *   pinned —— 保留已固定的，其余重抽（「换一批」）
   *   all    —— 保留现有结果，只补足 / 裁掉天数（改天数时用）
   */
  roll(keep) {
    const days = this.data.days
    const pool = this._pool

    if (!pool.length) {
      this._plan = []
      this.setData({ plan: [], pinnedCount: 0, rolling: false, hint: '', rollLabel: this.rollLabel(0) })
      return
    }

    const slots = new Array(days).fill(null)
    const used = {}
    for (let i = 0; i < Math.min(days, this._plan.length); i++) {
      const old = this._plan[i]
      if (!old) continue
      if (keep === 'all' || (keep === 'pinned' && old.pinned)) {
        slots[i] = old
        used[old.id] = true
      }
    }

    const need = slots.filter((x) => !x).length
    const candidates = pool.filter((r) => !used[r.id])
    const picks = this.draw(candidates, need, pool)

    let k = 0
    for (let i = 0; i < days; i++) {
      if (slots[i]) {
        // 天数变化后序号可能变了，重新标一遍
        slots[i] = { ...slots[i], day: i + 1 }
      } else {
        slots[i] = this.makeVm(picks[k++], i + 1, false)
        slots[i].isNew = true
      }
    }

    this._lastIds = slots.map((s) => s.id)
    this.animate(slots)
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

  /** 老虎机动画：新抽到的位置滚动菜名，固定的位置保持不动 */
  animate(slots) {
    if (this._rollTimer) {
      clearInterval(this._rollTimer)
      this._rollTimer = null
    }

    if (!slots.some((s) => s.isNew)) {
      this.commit(slots)
      return
    }

    this._slots = slots
    this.setData({ rolling: true })
    let ticks = 0
    const total = 12
    this._rollTimer = setInterval(() => {
      ticks++
      const done = ticks >= total
      const view = slots.map((s) => {
        const vm = { ...s }
        if (s.isNew && !done) {
          vm.rollName = this._pool[Math.floor(Math.random() * this._pool.length)].n
        }
        return vm
      })
      this.setData({ plan: view })
      if (done) {
        clearInterval(this._rollTimer)
        this._rollTimer = null
        this.commit(slots)
      }
    }, 70)
  },

  /** 动画结束，落定最终结果 */
  commit(slots) {
    this._slots = null
    this._plan = slots.map((s) => {
      const vm = { ...s }
      delete vm.isNew
      vm.rollName = ''
      return vm
    })
    const pinnedCount = this._plan.filter((x) => x.pinned).length
    this.setData({
      plan: this._plan,
      rolling: false,
      pinnedCount,
      rollLabel: this.rollLabel(pinnedCount),
      hint: this.buildHint(),
    })
  },

  /** 主按钮文案：单天是「换一道」，多天按剩余未固定天数说清楚会换几道 */
  rollLabel(pinnedCount) {
    const days = this.data.days
    if (days <= 1) return '换一道'
    const left = days - pinnedCount
    if (left <= 0) return '全部已固定'
    return pinnedCount ? `换掉没固定的 ${left} 天` : '换一批'
  },

  buildHint() {
    const days = this.data.days
    const pool = this._pool
    if (!pool.length) return ''
    if (pool.length < days) {
      return `符合条件的菜谱只有 ${pool.length} 道，结果会重复`
    }
    const poolIds = {}
    pool.forEach((r) => { poolIds[r.id] = true })
    const outside = this._plan.filter((x) => x.pinned && !poolIds[x.id]).length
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
      // 只剩一天时「固定」没有意义，顺手清掉，否则「换一道」会卡住不动
      if (days === 1) {
        this._plan = this._plan.map((x) => ({ ...x, pinned: false }))
        this.setData({ pinnedCount: 0 })
      }
      this.roll('all')
      this.syncTitle()
    })
  },

  onRoll() {
    if (this.data.rolling) return
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }
    if (this.data.days > 1 && this.data.pinnedCount >= this.data.days) {
      wx.showToast({ title: '全部已固定，点「全部重来」', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    // 单天时没有固定概念，直接整道重抽
    this.roll(this.data.days > 1 ? 'pinned' : 'none')
  },

  onRerollAll() {
    if (this.data.rolling) return
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    this.roll('none')
  },

  onTogglePin(e) {
    if (this.data.rolling) return
    const day = Number(e.currentTarget.dataset.day)
    const i = day - 1
    const vm = this._plan[i]
    if (!vm) return

    const pinned = !vm.pinned
    this._plan = this._plan.map((x, idx) => (idx === i ? { ...x, pinned } : x))
    const pinnedCount = this._plan.filter((x) => x.pinned).length
    this.setData({
      plan: this._plan,
      pinnedCount,
      rollLabel: this.rollLabel(pinnedCount),
      hint: this.buildHint(),
    })
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    wx.showToast({ title: pinned ? '已固定，换一批时保留' : '已取消固定', icon: 'none' })
  },

  onToggleFav(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const nowFav = app.toggleFavorite(id)
    this._plan = this._plan.map((x) => (x.id === id ? { ...x, fav: nowFav } : x))
    // 滚动动画期间 _plan 还没落到视图上，同步改一份，避免 commit 时被旧状态覆盖
    if (this._slots) {
      this._slots = this._slots.map((x) => (x.id === id ? { ...x, fav: nowFav } : x))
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
    const first = this._plan[0]
    return {
      title: days > 1
        ? `简厨 · ${days} 天吃什么`
        : (first ? `简厨 · 今天吃「${first.n}」` : '简厨 · 今天吃什么'),
      path: '/pages/random/random',
    }
  },
})

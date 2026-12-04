/**
 * 随机页 · 今天吃什么
 *
 * 交互设计：
 *  - 点击「换一道」时先快速滚动候选菜名（老虎机效果），再定格到结果
 *  - 支持按分类 / 难度 / 耗时限定随机范围，避免随机到做不了的菜
 *  - 结果卡片可直接进入详情，也可收藏
 */

const app = getApp()
const { duration, levelText } = require('../../utils/util')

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

const { durationBucket } = require('../../utils/util')

Page({
  data: {
    categories: [],
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,

    // 当前展示的菜谱
    current: null,
    // 滚动中的候选名（老虎机）
    rolling: false,
    rollName: '',
    // 候选池大小
    poolSize: 0,
    // 收藏态
    isFav: false,
    // 已抽过的 id，避免连续重复
    timeText: '',
    levelText: '',
  },

  _pool: [],
  _lastId: null,
  _rollTimer: null,

  onLoad() {
    this.setData({
      categories: [{ id: 'all', name: '全部', emoji: '🍽' }].concat(app.globalData.categories),
    })
    this.rebuildPool()
    this.pick(true)
  },

  onUnload() {
    if (this._rollTimer) clearInterval(this._rollTimer)
  },

  onShow() {
    if (this.data.current) {
      this.setData({ isFav: app.isFavorite(this.data.current.id) })
    }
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

  // ---------- 抽取 ----------

  pick(immediate) {
    const pool = this._pool
    if (!pool.length) {
      this.setData({ current: null, rolling: false })
      return
    }

    // 尽量避开上一道，池子够大时才有意义
    let candidates = pool
    if (pool.length > 1 && this._lastId) {
      candidates = pool.filter((r) => r.id !== this._lastId)
      if (!candidates.length) candidates = pool
    }
    const target = candidates[Math.floor(Math.random() * candidates.length)]

    if (immediate) {
      this.showResult(target)
      return
    }

    // 老虎机滚动
    this.setData({ rolling: true })
    let ticks = 0
    const total = 12
    if (this._rollTimer) clearInterval(this._rollTimer)
    this._rollTimer = setInterval(() => {
      ticks++
      const rnd = pool[Math.floor(Math.random() * pool.length)]
      this.setData({ rollName: rnd.n })
      if (ticks >= total) {
        clearInterval(this._rollTimer)
        this._rollTimer = null
        this.showResult(target)
      }
    }, 70)
  },

  showResult(r) {
    this._lastId = r.id
    const cat = app.globalData.categories.find((c) => c.id === r.c) || {}
    this.setData({
      current: {
        ...r,
        catName: cat.name || '',
        catEmoji: cat.emoji || '🍽',
      },
      rolling: false,
      rollName: '',
      timeText: duration(r.t),
      levelText: levelText(r.d),
      isFav: app.isFavorite(r.id),
    })
  },

  // ---------- 交互 ----------

  onRoll() {
    if (this.data.rolling) return
    if (!this._pool.length) {
      wx.showToast({ title: '当前条件下没有菜谱', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    this.pick(false)
  },

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.setData({ activeCat: id }, () => {
      this.rebuildPool()
      this.pick(true)
    })
  },

  onSelectDifficulty(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (id === this.data.difficulty) return
    this.setData({ difficulty: id }, () => {
      this.rebuildPool()
      this.pick(true)
    })
  },

  onSelectTime(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.timeBucket) return
    this.setData({ timeBucket: id }, () => {
      this.rebuildPool()
      this.pick(true)
    })
  },

  onToggleFav() {
    const cur = this.data.current
    if (!cur) return
    const nowFav = app.toggleFavorite(cur.id)
    this.setData({ isFav: nowFav })
    wx.showToast({ title: nowFav ? '已收藏' : '已取消收藏', icon: 'none' })
  },

  onOpenDetail() {
    const cur = this.data.current
    if (!cur) return
    wx.navigateTo({ url: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(cur.id)}` })
  },

  onShareAppMessage() {
    const cur = this.data.current
    return {
      title: cur ? `简厨 · 今天吃「${cur.n}」` : '简厨 · 今天吃什么',
      path: '/pages/random/random',
    }
  },
})

/**
 * 首页 · 菜谱浏览
 *
 * 结构：品牌头部 → 分类横向滑动 → 筛选条（难度/耗时）→ 菜谱列表
 * 列表用分页加载，避免一次性渲染 374 个节点。
 */

const app = getApp()
const { durationBucket } = require('../../utils/util')

const PAGE_SIZE = 20

const DIFFICULTY_FILTERS = [
  { id: 0, label: '全部难度' },
  { id: 1, label: '★ 很简单' },
  { id: 2, label: '★★ 简单' },
  { id: 3, label: '★★★ 适中' },
  { id: 4, label: '★★★★ 有点难' },
  { id: 5, label: '★★★★★ 有挑战' },
]

const TIME_FILTERS = [
  { id: 'all', label: '不限耗时' },
  { id: 'quick', label: '15 分钟内' },
  { id: 'normal', label: '30 分钟内' },
  { id: 'slow', label: '1 小时内' },
]

Page({
  data: {
    categories: [],
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,
    list: [],
    total: 0,
    hasMore: false,
    loadingMore: false,
    // 分类 emoji 映射，供卡片兜底图使用
    catMap: {},
  },

  // 当前筛选后的完整结果（不放进 data，避免 setData 传输大数组）
  _filtered: [],
  _page: 0,

  onLoad() {
    const catMap = {}
    app.globalData.categories.forEach((c) => { catMap[c.id] = c })

    this.setData({
      categories: [{ id: 'all', name: '全部', emoji: '🍽', count: app.globalData.recipes.length }]
        .concat(app.globalData.categories),
      catMap,
    })
    this.applyFilter()
  },

  onShow() {
    // 从详情页返回时刷新收藏态（本页暂不展示收藏，保留钩子）
  },

  // ---------- 筛选 ----------

  applyFilter() {
    const { activeCat, difficulty, timeBucket } = this.data
    const all = app.globalData.recipes

    const filtered = all.filter((r) => {
      if (activeCat !== 'all' && r.c !== activeCat) return false
      if (difficulty && r.d !== difficulty) return false
      if (timeBucket !== 'all' && durationBucket(r.t) !== timeBucket) return false
      return true
    })

    this._filtered = filtered
    this._page = 0
    this.setData({ total: filtered.length })
    this.loadMore(true)
  },

  loadMore(reset) {
    const page = reset ? 0 : this._page
    const start = page * PAGE_SIZE
    const slice = this._filtered.slice(start, start + PAGE_SIZE)

    const decorated = slice.map((r) => this.decorate(r))
    const list = reset ? decorated : this.data.list.concat(decorated)

    this._page = page + 1
    this.setData({
      list,
      hasMore: this._filtered.length > list.length,
    })
  },

  decorate(r) {
    const cat = this.data.catMap[r.c] || {}
    return {
      ...r,
      catName: cat.name || '',
      catEmoji: cat.emoji || '🍽',
    }
  },

  onReachBottom() {
    if (!this.data.hasMore || this.data.loadingMore) return
    this.setData({ loadingMore: true })
    this.loadMore(false)
    this.setData({ loadingMore: false })
  },

  // ---------- 交互 ----------

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.setData({ activeCat: id }, () => this.applyFilter())
  },

  onSelectDifficulty(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (id === this.data.difficulty) return
    this.setData({ difficulty: id }, () => this.applyFilter())
  },

  onSelectTime(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.timeBucket) return
    this.setData({ timeBucket: id }, () => this.applyFilter())
  },

  onResetFilter() {
    this.setData({ activeCat: 'all', difficulty: 0, timeBucket: 'all' }, () => this.applyFilter())
  },

  onGoSearch() {
    wx.switchTab({ url: '/pages/search/search' })
  },

  onGoRandom() {
    wx.switchTab({ url: '/pages/random/random' })
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 今天做点什么好？', path: '/pages/home/home' }
  },
})

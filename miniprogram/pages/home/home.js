/**
 * 首页 · 菜谱浏览
 *
 * 结构：品牌头部 → 分类横向滑动 → 筛选条（难度/耗时）→ 菜谱列表
 * 列表用分页加载，避免一次性渲染 374 个节点。
 */

const app = getApp()
const { durationBucket } = require('../../utils/util')
const { DIFFICULTY_FILTERS, TIME_FILTERS, DEFAULT_FILTER } = require('../../utils/filters')

const PAGE_SIZE = 20

/** 给菜谱补上分类名与 emoji，列表卡片要用 */
function decorateRecipe(r, catMap) {
  const cat = catMap[r.c] || {}
  return {
    ...r,
    catName: cat.name || '',
    catEmoji: cat.emoji || '🍽',
  }
}

/**
 * 首屏数据在模块加载时就算好。
 *
 * 页面 data 的初值会随页面初始化一起发给视图层，是首帧渲染的唯一数据源。
 * 初值若是空数组，首帧就是一张空页面，等 onLoad 里的 setData 回来才填上内容，
 * 切 tab 时看到的那一下白屏闪烁，主要就是这次「空 → 有」的重绘。
 * 这里把默认筛选（全部）的第一页直接算出来，首帧即有内容。
 */
function buildInitial() {
  const cats = app.globalData.categories
  const catMap = {}
  cats.forEach((c) => { catMap[c.id] = c })

  const filtered = app.globalData.recipes
  const list = filtered.slice(0, PAGE_SIZE).map((r) => decorateRecipe(r, catMap))

  return {
    categories: [{ id: 'all', name: '全部', emoji: '🍽', count: filtered.length }].concat(cats),
    catMap,
    filtered,
    list,
    total: filtered.length,
    hasMore: filtered.length > list.length,
  }
}

const INITIAL = buildInitial()

Page({
  data: {
    categories: INITIAL.categories,
    // 显式列出而不是展开 DEFAULT_FILTER：tools/validate.js 静态解析 data 顶层键，
    // 展开写法会让它认不出这些字段，校验告警会整片失效
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,
    list: INITIAL.list,
    total: INITIAL.total,
    hasMore: INITIAL.hasMore,
    loadingMore: false,
    // 分类 emoji 映射，供卡片兜底图使用
    catMap: INITIAL.catMap,
  },

  // 当前筛选后的完整结果（不放进 data，避免 setData 传输大数组）
  _filtered: INITIAL.filtered,
  _page: 1,

  onLoad() {
    // 首屏数据已在模块加载时算好并作为 data 初值，这里不再 setData，
    // 避免首帧渲染完成后再整页重绘一次（切 tab 时的白屏闪烁来源之一）。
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
    return decorateRecipe(r, this.data.catMap)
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
    this.setData({ ...DEFAULT_FILTER }, () => this.applyFilter())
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

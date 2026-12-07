/**
 * 搜索页 · 菜名 / 食材 / 难度 / 类型
 *
 * 搜索策略：
 *  - 关键词同时匹配「菜名」和「食材」，菜名命中权重更高
 *  - 难度、分类作为可叠加的结构化筛选
 *  - 结果按相关度排序：菜名完全匹配 > 菜名前缀 > 菜名包含 > 食材包含
 */

const app = getApp()
const { durationBucket, duration } = require('../../utils/util')

const PAGE_SIZE = 20

const DIFFICULTY_FILTERS = [
  { id: 0, label: '全部' },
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

const HOT_KEYWORDS = ['鸡蛋', '土豆', '豆腐', '牛肉', '面条', '米饭', '虾', '排骨']

Page({
  data: {
    keyword: '',
    // 已提交的关键词（用于高亮与结果说明）
    submitted: '',
    categories: [],
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,
    hotKeywords: HOT_KEYWORDS,
    list: [],
    total: 0,
    hasMore: false,
    // 是否处于「有筛选条件」状态
    filtering: false,
    catMap: {},
    // 食材命中提示：{ 菜谱id: [命中的食材] }
    ingHits: {},
  },

  _filtered: [],
  _page: 0,
  _timer: null,

  onLoad() {
    const catMap = {}
    app.globalData.categories.forEach((c) => { catMap[c.id] = c })
    this.setData({
      categories: [{ id: 'all', name: '全部', emoji: '🍽' }].concat(app.globalData.categories),
      catMap,
    })
  },

  onShow() {
    // 首次进入且无关键词时，展示全部菜谱作为「随便看看」
    if (!this.data.submitted && !this.data.list.length) {
      this.applySearch()
    }
  },

  // ---------- 输入 ----------

  onInput(e) {
    const keyword = e.detail.value
    this.setData({ keyword })
    // 输入防抖，300ms 后自动搜索
    if (this._timer) clearTimeout(this._timer)
    this._timer = setTimeout(() => {
      this.setData({ submitted: keyword.trim() }, () => this.applySearch())
    }, 300)
  },

  onConfirm(e) {
    if (this._timer) clearTimeout(this._timer)
    const kw = (e.detail.value || this.data.keyword || '').trim()
    this.setData({ keyword: kw, submitted: kw }, () => this.applySearch())
  },

  onClear() {
    if (this._timer) clearTimeout(this._timer)
    this.setData({ keyword: '', submitted: '' }, () => this.applySearch())
  },

  onTapHot(e) {
    const kw = e.currentTarget.dataset.kw
    this.setData({ keyword: kw, submitted: kw }, () => this.applySearch())
  },

  // ---------- 搜索核心 ----------

  applySearch() {
    const { submitted, activeCat, difficulty, timeBucket } = this.data
    const kw = submitted.toLowerCase()
    const all = app.globalData.recipes

    const scored = []
    const ingHits = {}

    for (const r of all) {
      // 结构化筛选
      if (activeCat !== 'all' && r.c !== activeCat) continue
      if (difficulty && r.d !== difficulty) continue
      if (timeBucket !== 'all' && durationBucket(r.t) !== timeBucket) continue

      if (!kw) {
        scored.push({ r, score: 0 })
        continue
      }

      const name = r.n.toLowerCase()
      let score = 0
      if (name === kw) score = 1000
      else if (name.startsWith(kw)) score = 800
      else if (name.includes(kw)) score = 600

      // 食材命中
      const hits = []
      for (const ing of r.ing) {
        if (ing.toLowerCase().includes(kw)) {
          hits.push(ing)
        }
      }
      for (const ing of r.opt) {
        if (ing.toLowerCase().includes(kw)) {
          hits.push(ing)
        }
      }
      if (hits.length) {
        // 食材命中权重低于菜名，命中越多越靠前
        score = Math.max(score, 300 + Math.min(hits.length, 5) * 20)
        ingHits[r.id] = hits.slice(0, 3)
      }

      // 简介兜底匹配（权重最低）
      if (!score && r.s && r.s.toLowerCase().includes(kw)) score = 100

      if (score > 0) scored.push({ r, score })
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.r.n.localeCompare(b.r.n, 'zh')
    })

    this._filtered = scored.map((x) => x.r)
    this._page = 0
    this.setData({
      total: this._filtered.length,
      ingHits,
      filtering: !!(kw || activeCat !== 'all' || difficulty || timeBucket !== 'all'),
    })
    this.loadMore(true)
  },

  loadMore(reset) {
    const page = reset ? 0 : this._page
    const start = page * PAGE_SIZE
    const slice = this._filtered.slice(start, start + PAGE_SIZE)
    const decorated = slice.map((r) => {
      const cat = this.data.catMap[r.c] || {}
      return {
        ...r,
        catName: cat.name || '',
        catEmoji: cat.emoji || '🍽',
      }
    })
    const list = reset ? decorated : this.data.list.concat(decorated)
    this._page = page + 1
    this.setData({ list, hasMore: this._filtered.length > list.length })
  },

  onReachBottom() {
    if (this.data.hasMore) this.loadMore(false)
  },

  // ---------- 筛选交互 ----------

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.setData({ activeCat: id }, () => this.applySearch())
  },

  onSelectDifficulty(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (id === this.data.difficulty) return
    this.setData({ difficulty: id }, () => this.applySearch())
  },

  onSelectTime(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.timeBucket) return
    this.setData({ timeBucket: id }, () => this.applySearch())
  },

  onResetAll() {
    if (this._timer) clearTimeout(this._timer)
    this.setData({
      keyword: '', submitted: '', activeCat: 'all', difficulty: 0, timeBucket: 'all',
    }, () => this.applySearch())
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 搜一道想吃的菜', path: '/pages/search/search' }
  },
})

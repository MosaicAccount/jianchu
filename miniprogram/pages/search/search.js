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
 * 搜索页首次进入展示全部菜谱作为「随便看看」，这份数据同样要作为 data 初值，
 * 否则首帧是空列表，等 onShow 里的 setData 回来才填上，切 tab 时会闪一下。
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
    keyword: '',
    // 已提交的关键词（用于高亮与结果说明）
    submitted: '',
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
    // 是否处于「有筛选条件」状态
    filtering: false,
    catMap: INITIAL.catMap,
    // 食材命中提示：{ 菜谱id: [命中的食材] }
    ingHits: {},
  },

  _filtered: INITIAL.filtered,
  _page: 1,
  _timer: null,

  onLoad() {
    // 首屏数据已作为 data 初值，这里不再 setData，避免首帧后再整页重绘一次。
  },

  onShow() {
    // 首次进入且无关键词时，展示全部菜谱作为「随便看看」。
    // 首屏数据已由 data 初值提供，这里只兜底「列表被清空过」的情况。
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
      this._timer = null
      this.setData({ submitted: keyword.trim() }, () => this.applySearch())
    }, 300)
  },

  onConfirm(e) {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    const kw = (e.detail.value || this.data.keyword || '').trim()
    this.setData({ keyword: kw, submitted: kw }, () => this.applySearch())
  },

  onClear() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
    this.setData({ keyword: '', submitted: '' }, () => this.applySearch())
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
    const decorated = slice.map((r) => decorateRecipe(r, this.data.catMap))
    const list = reset ? decorated : this.data.list.concat(decorated)
    this._page = page + 1
    this.setData({ list, hasMore: this._filtered.length > list.length })
  },

  onReachBottom() {
    if (this.data.hasMore) this.loadMore(false)
  },

  // ---------- 筛选交互 ----------

  /**
   * 筛选条件变更的统一入口：先把还在防抖里的输入落定，再搜索。
   *
   * 输入用了 300ms 防抖，keyword 是「用户正在输入的」，submitted 才是「真正生效的」。
   * 两者不一致时切分类，就会用「新分类 + 旧词」先搜一次：比如把「牛肉」改成「鸡蛋」
   * 后立刻切到素菜，素菜里没有牛肉，会先闪一下空列表，等定时器到了才切回「鸡蛋」
   * 恢复——用户看到的就是「啥也没有，过一会又好了」。所以筛选一律用当前输入框里的词。
   */
  commitFilter(patch) {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
      // 重置会显式传 submitted，尊重它；其余筛选沿用输入框当前内容
      if (patch.submitted === undefined) {
        patch.submitted = (this.data.keyword || '').trim()
      }
    }
    this.setData(patch, () => this.applySearch())
  },

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.commitFilter({ activeCat: id })
  },

  onSelectDifficulty(e) {
    const id = Number(e.currentTarget.dataset.id)
    if (id === this.data.difficulty) return
    this.commitFilter({ difficulty: id })
  },

  onSelectTime(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.timeBucket) return
    this.commitFilter({ timeBucket: id })
  },

  onResetAll() {
    this.commitFilter({ keyword: '', submitted: '', ...DEFAULT_FILTER })
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 搜一道想吃的菜', path: '/pages/search/search' }
  },
})

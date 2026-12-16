/**
 * 搜索页 · 找菜
 *
 * 分工：菜谱页负责「逛」（按分类 / 难度 / 耗时浏览全部），搜索页负责「找」。
 * 所以默认态不再是全量菜谱列表，而是「搜索前页」——最近搜索、按食材找菜、快捷意图；
 * 只有输入关键词或点选意图后才进入结果态，结果里的筛选也收进一行按钮 + 半屏弹层，
 * 不再和菜谱页一样常驻三行胶囊。
 *
 * 搜索策略：
 *  - 关键词同时匹配「菜名」和「食材」，菜名命中权重更高
 *  - 同义食材合并（番茄 / 西红柿），由 utils/ingredients.js 统一维护
 *  - 结果按相关度排序：菜名完全匹配 > 菜名前缀 > 菜名包含 > 食材包含
 */

const app = getApp()
const { durationBucket, duration, levelText, highlight } = require('../../utils/util')
const {
  DIFFICULTY_FILTERS, TIME_FILTERS, DEFAULT_FILTER, isFilterDirty, describeFilter,
} = require('../../utils/filters')
const { expandKeyword, buildHotIngredients } = require('../../utils/ingredients')

const PAGE_SIZE = 20
const HISTORY_KEY = 'jianchu:searches'
const MAX_HISTORY = 8

/**
 * 快捷意图：把常见场景翻译成筛选条件，字段与筛选弹层保持一致。
 * 数量在模块加载时按当前数据算，上游菜谱更新后不用手改文案里的数字。
 */
const QUICK_INTENTS = [
  { id: 'quick15', emoji: '⚡', label: '15 分钟内', desc: '到点就能开饭', patch: { timeBucket: 'quick' } },
  { id: 'easy', emoji: '🌱', label: '新手零失败', desc: '★ 很简单的入门菜', patch: { difficulty: 1 } },
  { id: 'vegquick', emoji: '🥬', label: '快手素菜', desc: '15 分钟搞定的素菜', patch: { activeCat: 'vegetable_dish', timeBucket: 'quick' } },
  { id: 'meat', emoji: '🍖', label: '下饭荤菜', desc: '解馋的硬菜', patch: { activeCat: 'meat_dish' } },
]

/**
 * 给菜谱补上列表行要用的展示字段。
 *
 * 结果行直接内联 rr-* 结构，不再走 recipe-card 自定义组件：
 * 自定义组件在列表数据替换时会先卸载再挂载，预览里会出现一帧「卡片全空」。
 */
function decorateRecipe(r, catMap, terms, reason) {
  const cat = catMap[r.c] || {}
  const segs = terms && terms.length ? highlight(r.n, terms) : [{ t: r.n, hit: false }]
  return {
    ...r,
    catName: cat.name || '',
    catEmoji: cat.emoji || '🍽',
    thumb: app.thumbUrl(r.img),
    timeText: duration(r.t),
    levelText: levelText(r.d),
    nameSegs: segs.map((seg, i) => ({ ...seg, key: i })),
    // 菜名本身看不出命中原因时（配料命中 / 简介提到），给用户一句解释
    reason: reason || null,
  }
}

/** 在给定筛选条件下的命中数（用于快捷入口角标） */
function countByFilter(recipes, filter) {
  return recipes.filter((r) => {
    if (filter.activeCat && filter.activeCat !== 'all' && r.c !== filter.activeCat) return false
    if (filter.difficulty && r.d !== filter.difficulty) return false
    if (filter.timeBucket && filter.timeBucket !== 'all' && durationBucket(r.t) !== filter.timeBucket) return false
    return true
  }).length
}

// ---------- 搜索历史（本地存储） ----------

function loadHistory() {
  try {
    const list = wx.getStorageSync(HISTORY_KEY)
    if (!Array.isArray(list)) return []
    return list.filter((x) => typeof x === 'string' && x.trim()).slice(0, MAX_HISTORY)
  } catch (e) {
    return []
  }
}

function saveHistory(list) {
  try {
    wx.setStorageSync(HISTORY_KEY, list)
  } catch (e) {
    console.warn('搜索历史保存失败', e)
  }
}

/** 把关键词记入历史：去重、最近的排最前、最多保留 MAX_HISTORY 条 */
function pushHistory(history, keyword) {
  const kw = (keyword || '').trim()
  if (!kw) return history
  const next = [kw].concat(history.filter((x) => x !== kw)).slice(0, MAX_HISTORY)
  saveHistory(next)
  return next
}

/**
 * 首屏数据在模块加载时就算好。
 *
 * 搜索页首帧是「搜索前页」：食材入口、快捷入口、最近搜索就是首帧内容，
 * 不是一张空列表等 onShow 里 setData 再填。切 tab 时的白屏闪烁来源之一
 * 就是「空 → 有」的二次重绘，这里同样不留空。
 */
function buildInitial() {
  const recipes = app.globalData.recipes
  const cats = app.globalData.categories
  const catMap = {}
  cats.forEach((c) => { catMap[c.id] = c })

  return {
    categories: [{ id: 'all', name: '全部', emoji: '🍽', count: recipes.length }].concat(cats),
    catMap,
    hotIngredients: buildHotIngredients(recipes),
    quickIntents: QUICK_INTENTS.map((it) => ({
      id: it.id,
      emoji: it.emoji,
      label: it.label,
      desc: it.desc,
      count: countByFilter(recipes, it.patch),
    })),
    recentSearches: loadHistory(),
  }
}

const INITIAL = buildInitial()

Page({
  data: {
    keyword: '',
    // 已提交的关键词（用于结果说明与实际搜索）
    submitted: '',
    hotIngredients: INITIAL.hotIngredients,
    quickIntents: INITIAL.quickIntents,
    recentSearches: INITIAL.recentSearches,
    categories: INITIAL.categories,
    // 显式列出而不是展开 DEFAULT_FILTER：tools/validate.js 静态解析 data 顶层键，
    // 展开写法会让它认不出这些字段，校验告警会整片失效
    activeCat: 'all',
    difficulty: 0,
    timeBucket: 'all',
    difficultyFilters: DIFFICULTY_FILTERS,
    timeFilters: TIME_FILTERS,
    filterOpen: false,
    filterSummary: '',
    filterDirty: false,
    list: [],
    total: 0,
    hasMore: false,
    // 是否处于结果态：有关键词或任一非默认筛选时为 true，否则展示搜索前页
    filtering: false,
    catMap: INITIAL.catMap,
    // 展开同义词后的搜索词，传给卡片做菜名高亮
    searchTerms: [],
  },

  // 当前筛选后的完整结果（不放进 data，避免 setData 传输大数组）
  _filtered: [],
  // 命中原因：{ 菜谱id: { kind: 'ing' | 'summary', tags } }
  _reasons: {},
  _page: 0,
  _timer: null,

  onLoad() {
    // 首屏数据已作为 data 初值，这里不再 setData，避免首帧后再整页重绘一次。
  },

  onShow() {
    // 搜索历史可能被其他入口改动；只有真的变了才同步，避免首帧后多余重绘。
    const recent = loadHistory()
    if (recent.join('\n') !== this.data.recentSearches.join('\n')) {
      this.setData({ recentSearches: recent })
    }
  },

  // ---------- 输入 ----------

  cancelTimer() {
    if (this._timer) {
      clearTimeout(this._timer)
      this._timer = null
    }
  },

  onInput(e) {
    const keyword = e.detail.value
    if (!keyword.trim()) {
      // 清空输入立即回到搜索前页，不等防抖结束
      this.cancelTimer()
      this.updateAndSearch({ keyword, submitted: '' })
      return
    }
    this.setData({ keyword })
    // 输入防抖，300ms 后自动搜索；防抖期间不写历史，避免记下一串半截词
    this.cancelTimer()
    this._timer = setTimeout(() => {
      this._timer = null
      this.updateAndSearch({ submitted: keyword.trim() })
    }, 300)
  },

  onConfirm(e) {
    this.cancelTimer()
    const kw = (e.detail.value || this.data.keyword || '').trim()
    const recentSearches = kw ? pushHistory(this.data.recentSearches, kw) : this.data.recentSearches
    this.updateAndSearch({ keyword: kw, submitted: kw, recentSearches })
  },

  onClear() {
    this.cancelTimer()
    this.updateAndSearch({ keyword: '', submitted: '' })
  },

  // ---------- 搜索前页交互 ----------

  onTapRecent(e) {
    const kw = e.currentTarget.dataset.kw
    if (!kw) return
    this.cancelTimer()
    const recentSearches = pushHistory(this.data.recentSearches, kw)
    this.updateAndSearch({ keyword: kw, submitted: kw, recentSearches })
  },

  onTapIngredient(e) {
    const kw = e.currentTarget.dataset.kw
    if (!kw) return
    this.cancelTimer()
    // 点食材是明确的搜索意图，也记入最近搜索
    const recentSearches = pushHistory(this.data.recentSearches, kw)
    this.updateAndSearch({ keyword: kw, submitted: kw, recentSearches })
  },

  onTapIntent(e) {
    const id = e.currentTarget.dataset.id
    const intent = QUICK_INTENTS.find((x) => x.id === id)
    if (!intent) return
    this.cancelTimer()
    // 快捷入口是一次全新的查找：清掉之前的关键词，换成入口对应的筛选条件
    this.updateAndSearch({
      keyword: '',
      submitted: '',
      ...DEFAULT_FILTER,
      ...intent.patch,
    })
  },

  onClearHistory() {
    saveHistory([])
    this.setData({ recentSearches: [] })
  },

  // ---------- 搜索核心 ----------

  /**
   * 状态变更 + 搜索的统一入口：业务字段和搜索结果合并成一次 setData。
   *
   * 之前「先 setData 改关键词 → 再 applySearch → 再 loadMore」会连续触发三次渲染：
   * 中间那一帧是「结果态 + 旧列表 / 空列表」，用户看到的就是点按钮时闪一下。
   * 现在先在内存里算完完整结果，只提交一次视图更新。
   */
  updateAndSearch(patch) {
    const cur = this.data
    const next = {
      submitted: patch.submitted !== undefined ? patch.submitted : cur.submitted,
      activeCat: patch.activeCat !== undefined ? patch.activeCat : cur.activeCat,
      difficulty: patch.difficulty !== undefined ? patch.difficulty : cur.difficulty,
      timeBucket: patch.timeBucket !== undefined ? patch.timeBucket : cur.timeBucket,
    }
    const wasFiltering = cur.filtering
    const result = this.computeResult(next)
    this.setData({ ...patch, ...result }, () => {
      // 搜索前页与结果态切换时回到顶部：否则从下面的入口点进去，
      // 新结果会停在原滚动位置，看起来像页面跳了一下
      if (wasFiltering !== result.filtering && wx.pageScrollTo) {
        wx.pageScrollTo({ scrollTop: 0, duration: 0 })
      }
    })
  },

  /** 按给定条件计算结果补丁（不直接 setData，供统一入口合并提交） */
  computeResult(state) {
    const kw = (state.submitted || '').trim().toLowerCase()
    const terms = expandKeyword(kw)
    const all = app.globalData.recipes
    const filterState = {
      activeCat: state.activeCat,
      difficulty: state.difficulty,
      timeBucket: state.timeBucket,
    }
    const dirty = isFilterDirty(filterState)

    if (!kw && !dirty) {
      // 没有任何条件：回到搜索前页，不再铺全量列表
      this._filtered = []
      this._reasons = {}
      this._page = 0
      return {
        list: [],
        total: 0,
        hasMore: false,
        searchTerms: [],
        filtering: false,
        filterDirty: false,
        filterSummary: '',
      }
    }

    const scored = []
    const reasons = {}

    for (const r of all) {
      // 结构化筛选
      if (filterState.activeCat !== 'all' && r.c !== filterState.activeCat) continue
      if (filterState.difficulty && r.d !== filterState.difficulty) continue
      if (filterState.timeBucket !== 'all' && durationBucket(r.t) !== filterState.timeBucket) continue

      if (!terms.length) {
        scored.push({ r, score: 0 })
        continue
      }

      const name = (r.n || '').toLowerCase()
      let nameScore = 0
      for (const term of terms) {
        if (name === term) nameScore = Math.max(nameScore, 1000)
        else if (name.startsWith(term)) nameScore = Math.max(nameScore, 800)
        else if (name.includes(term)) nameScore = Math.max(nameScore, 600)
      }
      let score = nameScore
      let reason = null

      // 食材命中：同义词展开后匹配，命中越多权重越高，但仍低于菜名命中
      const hits = []
      const ingAll = (r.ing || []).concat(r.opt || [])
      for (const ing of ingAll) {
        const s = String(ing).toLowerCase()
        if (terms.some((t) => s.includes(t)) && hits.indexOf(ing) < 0) hits.push(ing)
      }
      if (hits.length) {
        score = Math.max(score, 300 + Math.min(hits.length, 5) * 20)
        // 菜名里看不到关键词（例如搜「西兰花」搜出「照烧鸡腿饭」）时，
        // 必须告诉用户是哪样配料命中；菜名本身已高亮的结果不重复提示
        if (!nameScore) {
          reason = { kind: 'ing', tags: hits.slice(0, 3) }
        }
      }

      // 简介兜底匹配（权重最低），同样说明为什么会出现
      if (!score && r.s) {
        const s = r.s.toLowerCase()
        if (terms.some((t) => s.includes(t))) {
          score = 100
          reason = { kind: 'summary', tags: [] }
        }
      }

      if (score > 0) {
        scored.push({ r, score })
        if (reason) reasons[r.id] = reason
      }
    }

    // 有关键词时按相关度排；纯筛选（快捷入口）保持数据源顺序，结果更稳定
    if (terms.length) {
      scored.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return a.r.n.localeCompare(b.r.n, 'zh')
      })
    }

    this._filtered = scored.map((x) => x.r)
    this._reasons = reasons
    const catMap = this.data.catMap
    const first = this._filtered
      .slice(0, PAGE_SIZE)
      .map((r) => decorateRecipe(r, catMap, terms, reasons[r.id]))
    this._page = 1
    return {
      list: first,
      total: this._filtered.length,
      hasMore: this._filtered.length > first.length,
      searchTerms: terms,
      filtering: true,
      filterDirty: dirty,
      filterSummary: describeFilter(filterState, this.data.categories) || '全部',
    }
  },

  applySearch() {
    const result = this.computeResult({
      submitted: this.data.submitted,
      activeCat: this.data.activeCat,
      difficulty: this.data.difficulty,
      timeBucket: this.data.timeBucket,
    })
    this.setData(result)
  },

  /** 上拉加载下一页（追加到现有列表） */
  loadMore() {
    const start = this._page * PAGE_SIZE
    const slice = this._filtered.slice(start, start + PAGE_SIZE)
    if (!slice.length) {
      if (this.data.hasMore) this.setData({ hasMore: false })
      return
    }
    const catMap = this.data.catMap
    const reasons = this._reasons || {}
    const list = this.data.list.concat(
      slice.map((r) => decorateRecipe(r, catMap, this.data.searchTerms, reasons[r.id]))
    )
    this._page += 1
    this.setData({ list, hasMore: this._filtered.length > list.length })
  },

  onReachBottom() {
    if (this.data.filtering && this.data.hasMore) this.loadMore()
  },

  // ---------- 结果筛选（弹层） ----------

  onOpenFilter() {
    this.setData({ filterOpen: true })
  },

  onCloseFilter() {
    this.setData({ filterOpen: false })
  },

  /** 弹层内滚动不该带动页面，catchtouchmove 需要一个空处理函数 */
  noop() {},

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
    this.updateAndSearch(patch)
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
    const id = e.currentTarget.dataset.time
    if (id === this.data.timeBucket) return
    this.commitFilter({ timeBucket: id })
  },

  /** 只重置筛选条件，保留当前关键词；若没有关键词会自然回到搜索前页 */
  onResetFilter() {
    this.commitFilter({ ...DEFAULT_FILTER, filterOpen: false })
  },

  /** 清空所有条件：关键词与筛选一起重置，回到搜索前页 */
  onResetAll() {
    this.cancelTimer()
    this.updateAndSearch({
      keyword: '',
      submitted: '',
      ...DEFAULT_FILTER,
      filterOpen: false,
    })
  },

  onOpenDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(id)}` })
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 搜一道想吃的菜', path: '/pages/search/search' }
  },
})

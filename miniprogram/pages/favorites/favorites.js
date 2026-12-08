/**
 * 收藏页 · 本地存储的收藏菜谱
 */

const app = getApp()

/** 给菜谱补上分类名与 emoji，列表卡片要用 */
function decorateRecipe(r, catMap) {
  const cat = catMap[r.c] || {}
  return {
    ...r,
    catName: cat.name || '',
    catEmoji: cat.emoji || '🍽',
  }
}

/** 两份列表的菜谱 id 序列是否完全一致，用来判断要不要重绘 */
function sameIds(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id) return false
  }
  return true
}

/**
 * 首屏数据在模块加载时就算好。
 *
 * 收藏页是 tab 页，第一次切过来时才注入模块，此时本地存储已经可读，
 * 所以收藏列表可以直接作为 data 初值，首帧就有内容。
 * 若初值留空、等 onShow 再 setData，切 tab 时会先看到一帧空页面。
 */
function buildInitial() {
  const catMap = {}
  app.globalData.categories.forEach((c) => { catMap[c.id] = c })

  const g = app.globalData
  const commit = g.dataCommit ? g.dataCommit.slice(0, 7) : ''
  const favs = app.loadFavorites()
  const list = favs
    .map((id) => app.getRecipeById(id))
    .filter(Boolean)
    .map((r) => decorateRecipe(r, catMap))

  return {
    catMap,
    list,
    // 失效的不静默丢弃，提示用户，由他决定是否清理
    missingCount: favs.length - list.length,
    dataInfo: `菜谱数据 v${g.dataVersion}${commit ? ` · ${commit}` : ''} · 共 ${g.recipes.length} 道`,
  }
}

const INITIAL = buildInitial()

Page({
  data: {
    list: INITIAL.list,
    catMap: INITIAL.catMap,
    // 已失效的收藏数量（上游改名/下架导致 id 不存在）
    missingCount: INITIAL.missingCount,
    // 数据版本说明，展示在页面底部
    dataInfo: INITIAL.dataInfo,
  },

  onLoad() {
    // 首屏数据已作为 data 初值，这里不再 setData。
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const favs = app.loadFavorites()
    const list = favs
      .map((id) => app.getRecipeById(id))
      .filter(Boolean)
      .map((r) => decorateRecipe(r, this.data.catMap))
    // 失效的不静默丢弃，提示用户，由他决定是否清理
    const missingCount = favs.length - list.length

    // 首次进入时 data 初值就是这份数据，没有变化就不 setData，
    // 避免首帧渲染完立刻再整页重绘一次（切 tab 时闪一下的来源）。
    if (missingCount === this.data.missingCount && sameIds(list, this.data.list)) return

    this.setData({ list, missingCount })
  },

  onPruneMissing() {
    const n = app.pruneFavorites()
    this.refresh()
    wx.showToast({ title: n ? `已清理 ${n} 道` : '没有需要清理的', icon: 'none' })
  },

  onGoHome() {
    wx.switchTab({ url: '/pages/home/home' })
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 我的收藏菜谱', path: '/pages/favorites/favorites' }
  },
})

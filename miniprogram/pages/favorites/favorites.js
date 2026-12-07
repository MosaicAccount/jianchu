/**
 * 收藏页 · 本地存储的收藏菜谱
 */

const app = getApp()

Page({
  data: {
    list: [],
    catMap: {},
    // 已失效的收藏数量（上游改名/下架导致 id 不存在）
    missingCount: 0,
    // 数据版本说明，展示在页面底部
    dataInfo: '',
  },

  onLoad() {
    const catMap = {}
    app.globalData.categories.forEach((c) => { catMap[c.id] = c })
    const g = app.globalData
    const commit = g.dataCommit ? g.dataCommit.slice(0, 7) : ''
    this.setData({
      catMap,
      dataInfo: `菜谱数据 v${g.dataVersion}${commit ? ` · ${commit}` : ''} · 共 ${g.recipes.length} 道`,
    })
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const favs = app.loadFavorites()
    const list = favs
      .map((id) => app.getRecipeById(id))
      .filter(Boolean)
      .map((r) => {
        const cat = this.data.catMap[r.c] || {}
        return { ...r, catName: cat.name || '', catEmoji: cat.emoji || '🍽' }
      })
    // 失效的不静默丢弃，提示用户，由他决定是否清理
    this.setData({ list, missingCount: favs.length - list.length })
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

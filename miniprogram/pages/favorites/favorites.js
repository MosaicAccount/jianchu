/**
 * 收藏页 · 本地存储的收藏菜谱
 */

const app = getApp()

Page({
  data: {
    list: [],
    catMap: {},
  },

  onLoad() {
    const catMap = {}
    app.globalData.categories.forEach((c) => { catMap[c.id] = c })
    this.setData({ catMap })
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
    this.setData({ list })
  },

  onGoHome() {
    wx.switchTab({ url: '/pages/home/home' })
  },

  onShareAppMessage() {
    return { title: '简厨 · 我的收藏菜谱', path: '/pages/favorites/favorites' }
  },
})

/**
 * 简厨 · 应用入口
 *
 * 数据全部内置在小程序包内（HowToCook 仓库离线解析），
 * 因此无需网络请求、无需云开发，打开即用。
 */

const data = require('./data/index')

const FAV_KEY = 'jianchu:favorites'

App({
  globalData: {
    // 菜谱索引（主包，轻量）
    recipes: data.recipes,
    categories: data.categories,
    // 收藏的菜谱 id 集合
    favorites: [],
  },

  onLaunch() {
    this.loadFavorites()
  },

  // ---------- 收藏 ----------

  loadFavorites() {
    let list = []
    try {
      list = wx.getStorageSync(FAV_KEY) || []
    } catch (e) {
      list = []
    }
    if (!Array.isArray(list)) list = []
    this.globalData.favorites = list
    return list
  },

  saveFavorites(list) {
    this.globalData.favorites = list
    try {
      wx.setStorageSync(FAV_KEY, list)
    } catch (e) {
      console.warn('收藏保存失败', e)
    }
  },

  isFavorite(id) {
    return this.globalData.favorites.indexOf(id) > -1
  },

  /** 切换收藏，返回切换后的状态 */
  toggleFavorite(id) {
    const list = this.globalData.favorites.slice()
    const i = list.indexOf(id)
    if (i > -1) list.splice(i, 1)
    else list.unshift(id)
    this.saveFavorites(list)
    return i === -1
  },

  // ---------- 查询 ----------

  getRecipeById(id) {
    return this.globalData.recipes.find((r) => r.id === id) || null
  },

  getCategoryName(id) {
    const c = this.globalData.categories.find((x) => x.id === id)
    return c ? c.name : ''
  },
})

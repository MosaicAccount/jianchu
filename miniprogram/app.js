/**
 * 简厨食单 · 应用入口
 *
 * 数据全部内置在小程序包内（HowToCook 仓库离线解析），
 * 因此无需网络请求、无需云开发，打开即用。
 */

const data = require('./data/index')

const FAV_KEY = 'jianchu:favorites'

// 图片目录：封面在主包，步骤图在分包。
// 收敛成常量是为了将来换 CDN / 云存储时只改这里，不用翻遍所有页面。
const THUMB_DIR = '/images/thumbs'
const STEP_DIR = '/pkg-recipe/images/steps'

App({
  globalData: {
    // 菜谱索引（主包，轻量）
    recipes: data.recipes,
    categories: data.categories,
    // 收藏的菜谱 id 集合
    favorites: [],
    // 上次启动时发现已失效的收藏数量（上游改名/下架导致 id 不存在）
    missingFavorites: 0,
    // 数据版本信息，出问题时能一眼看出用户装的是哪一版
    dataVersion: data.version,
    dataCommit: data.commit,
  },

  onLaunch() {
    this.loadFavorites()
  },

  // ---------- 图片路径 ----------

  /** 封面图路径，无图返回空串（调用方据此走 emoji 兜底） */
  thumbUrl(img) {
    return img ? `${THUMB_DIR}/${img}` : ''
  },

  /** 步骤图路径 */
  stepUrl(file) {
    return file ? `${STEP_DIR}/${file}` : ''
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

  /**
   * 找出已失效的收藏。
   *
   * 菜谱 id 是「分类/菜名」，上游改名或换分类后 id 就变了，
   * 旧收藏会指向不存在的菜谱。这里不自动删除，交给用户决定，
   * 避免「收藏莫名其妙少了」的困惑。
   */
  getMissingFavorites() {
    return this.globalData.favorites.filter((id) => !this.getRecipeById(id))
  },

  /** 清理失效收藏，返回清理数量 */
  pruneFavorites() {
    const missing = this.getMissingFavorites()
    if (!missing.length) return 0
    const keep = this.globalData.favorites.filter((id) => this.getRecipeById(id))
    this.saveFavorites(keep)
    this.globalData.missingFavorites = 0
    return missing.length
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

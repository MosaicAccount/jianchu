/**
 * 菜谱详情页（分包）
 *
 * 正文数据在分包里，主包只保留轻量索引，保证首屏体积可控。
 * 页面结构：封面 → 标题/元信息 → 原料 → 计算 → 步骤 → 附加内容 → 图片
 */

const app = getApp()
const { duration, levelText } = require('../../../utils/util')
const menusStore = require('../../../utils/menus')

Page({
  data: {
    recipe: null,
    body: null,
    // 封面图路径，由 app.thumbUrl 统一生成
    cover: '',
    catName: '',
    catEmoji: '',
    timeText: '',
    levelText: '',
    isFav: false,
    // 加入食单弹层
    menuSheetOpen: false,
    menuChoices: [],
    // 弹层里新建食单的命名弹窗
    nameDialogOpen: false,
    nameDialogValue: '',
    // 步骤勾选状态
    checked: {},
    checkedCount: 0,
    stepCount: 0,
    // 图片预览列表
    gallery: [],
    notFound: false,
  },

  onLoad(query) {
    const id = decodeURIComponent(query.id || '')
    const recipe = app.getRecipeById(id)
    if (!recipe) {
      this.setData({ notFound: true })
      return
    }

    // 分包内按需加载正文
    let bodies = {}
    try {
      bodies = require('../../data/bodies')
    } catch (e) {
      console.warn('正文数据加载失败', e)
    }
    const body = bodies[id] || { ing: [], calc: [], steps: [], extra: [], imgs: [] }

    const cat = app.globalData.categories.find((c) => c.id === recipe.c) || {}

    // 统计步骤总数（含分组）
    let stepCount = 0
    body.steps.forEach((g) => { stepCount += g.items.length })

    // 图片：步骤图已随分包打包，无需网络
    const gallery = (body.imgs || []).map((x) => ({
      url: app.stepUrl(x.f),
      alt: x.a,
    }))

    this.setData({
      recipe,
      body,
      cover: app.thumbUrl(recipe.img),
      catName: cat.name || '',
      catEmoji: cat.emoji || '🍽',
      timeText: duration(recipe.t),
      levelText: levelText(recipe.d),
      isFav: app.isFavorite(recipe.id),
      stepCount,
      gallery,
    })

    wx.setNavigationBarTitle({ title: recipe.n })
  },

  onShow() {
    if (this.data.recipe) {
      this.setData({ isFav: app.isFavorite(this.data.recipe.id) })
    }
  },

  // ---------- 收藏 ----------

  onToggleFav() {
    const r = this.data.recipe
    if (!r) return
    const nowFav = app.toggleFavorite(r.id)
    this.setData({ isFav: nowFav })
    wx.showToast({ title: nowFav ? '已收藏' : '已取消收藏', icon: 'none' })
  },

  // ---------- 加入食单 ----------

  loadMenuChoices() {
    const id = this.data.recipe && this.data.recipe.id
    if (!id) return []
    const choices = menusStore.loadMenus().map((m) => ({
      id: m.id,
      name: m.name,
      count: menusStore.countDishes(m),
      has: menusStore.menuHasRecipe(m, id),
    }))
    this.setData({ menuChoices: choices })
    return choices
  },

  onOpenMenuSheet() {
    if (!this.data.recipe) return
    this.loadMenuChoices()
    this.setData({ menuSheetOpen: true })
  },

  onCloseMenuSheet() {
    this.setData({ menuSheetOpen: false })
  },

  /** 弹层内滚动不该带动页面，catchtouchmove 需要一个空处理函数 */
  noop() {},

  onToggleMenu(e) {
    const menuId = e.currentTarget.dataset.id
    const recipe = this.data.recipe
    if (!menuId || !recipe) return
    const choice = this.data.menuChoices.find((m) => m.id === menuId)
    const r = menusStore.toggleRecipeInMenu(menuId, recipe.id)
    if (!r.ok) {
      wx.showToast({ title: '操作失败，请重试', icon: 'none' })
      return
    }
    this.loadMenuChoices()
    const name = choice ? choice.name : ''
    wx.showToast({
      title: r.added ? `已加入「${name}」` : `已从「${name}」移除`,
      icon: 'none',
    })
  },

  onNewMenu() {
    if (!this.data.recipe) return
    this.setData({ nameDialogOpen: true, nameDialogValue: '' })
  },

  onNewMenuCancel() {
    this.setData({ nameDialogOpen: false })
  },

  onNewMenuConfirm(e) {
    const recipe = this.data.recipe
    const name = ((e.detail && e.detail.value) || '').trim()
    if (!recipe || !name) return
    const menu = menusStore.createMenu(name)
    this.setData({ nameDialogOpen: false })
    if (!menu) {
      wx.showToast({ title: '创建失败，请重试', icon: 'none' })
      return
    }
    menusStore.addRecipeToMenu(menu.id, recipe.id)
    this.loadMenuChoices()
    wx.showToast({ title: `已加入「${menu.name}」`, icon: 'none' })
  },

  // ---------- 步骤勾选 ----------

  onToggleStep(e) {
    const key = e.currentTarget.dataset.key
    const checked = { ...this.data.checked }
    if (checked[key]) delete checked[key]
    else checked[key] = true
    this.setData({
      checked,
      checkedCount: Object.keys(checked).length,
    })
  },

  onResetSteps() {
    this.setData({ checked: {}, checkedCount: 0 })
  },

  // ---------- 图片预览 ----------

  onPreview(e) {
    const idx = Number(e.currentTarget.dataset.idx)
    const urls = this.data.gallery.map((g) => g.url)
    if (!urls.length) return
    wx.previewImage({ current: urls[idx], urls })
  },

  /**
   * 转发给微信好友：带上菜谱 id，好友点开直接落到这道菜。
   * 封面用主包里的缩略图（代码包路径，无需网络域名）；无封面的菜不传 imageUrl，
   * 让微信退回默认截图，避免传空串导致分享卡片缺图。
   */
  onShareAppMessage() {
    const r = this.data.recipe
    if (!r) {
      return { title: '简厨食单 · 今天做点什么好？', path: '/pages/home/home' }
    }
    const share = {
      title: `简厨食单 · ${r.n}的做法`,
      path: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(r.id)}`,
    }
    if (this.data.cover) share.imageUrl = this.data.cover
    return share
  },
})

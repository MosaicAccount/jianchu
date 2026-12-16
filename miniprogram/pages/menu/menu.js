/**
 * 食单详情页
 *
 * 展示一份食单的分组与菜品，支持改名、删除、逐道移除，
 * 也可以进入「添加菜谱」页自由组合新菜。
 */

const app = getApp()
const { duration, levelText } = require('../../utils/util')
const menusStore = require('../../utils/menus')

/** 把食单里的菜谱 id 解析成渲染用视图模型，同时保留原始下标用于精确移除 */
function buildGroups(menu) {
  const catMap = {}
  app.globalData.categories.forEach((c) => { catMap[c.id] = c })

  const groups = []
  menu.groups.forEach((g, gi) => {
    const dishes = []
    g.ids.forEach((id, di) => {
      const r = app.getRecipeById(id)
      if (!r) return
      const cat = catMap[r.c] || {}
      dishes.push({
        id: r.id,
        idx: di,
        n: r.n,
        thumb: app.thumbUrl(r.img),
        catName: cat.name || '',
        catEmoji: cat.emoji || '🍽',
        d: r.d,
        timeText: duration(r.t),
        levelText: levelText(r.d),
      })
    })
    if (dishes.length) groups.push({ gi, title: g.title, dishes })
  })
  return groups
}

Page({
  data: {
    menuName: '',
    groups: [],
    total: 0,
    notFound: false,
    // 重命名弹窗
    nameDialogOpen: false,
    nameDialogValue: '',
  },

  _menuId: '',

  onLoad(query) {
    this._menuId = decodeURIComponent((query && query.id) || '')
    this.load()
  },

  onShow() {
    if (this._menuId) this.load()
  },

  load() {
    const menu = menusStore.getMenu(this._menuId)
    if (!menu) {
      this.setData({ notFound: true, menuName: '', groups: [], total: 0 })
      return
    }
    const groups = buildGroups(menu)
    let total = 0
    groups.forEach((g) => { total += g.dishes.length })
    this.setData({ notFound: false, menuName: menu.name, groups, total })
    wx.setNavigationBarTitle({ title: menu.name })
  },

  onOpenDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pkg-recipe/pages/detail/detail?id=${encodeURIComponent(id)}` })
  },

  onOpenPicker() {
    wx.navigateTo({ url: `/pages/menu-pick/menu-pick?id=${encodeURIComponent(this._menuId)}` })
  },

  onRemoveDish(e) {
    const group = Number(e.currentTarget.dataset.group)
    const idx = Number(e.currentTarget.dataset.idx)
    const r = menusStore.removeRecipeAt(this._menuId, group, idx)
    if (!r.ok) {
      wx.showToast({ title: '移除失败，请重试', icon: 'none' })
      return
    }
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    wx.showToast({ title: '已移除', icon: 'none' })
    this.load()
  },

  onRename() {
    this.setData({ nameDialogOpen: true, nameDialogValue: this.data.menuName })
  },

  onRenameCancel() {
    this.setData({ nameDialogOpen: false })
  },

  onRenameConfirm(e) {
    const name = ((e.detail && e.detail.value) || '').trim()
    if (!name) return
    const ok = menusStore.renameMenu(this._menuId, name)
    this.setData({ nameDialogOpen: false })
    if (ok) this.load()
    else wx.showToast({ title: '改名失败，请重试', icon: 'none' })
  },

  onDelete() {
    wx.showModal({
      title: '删除食单',
      content: `确定删除「${this.data.menuName}」吗？菜谱收藏不受影响。`,
      confirmText: '删除',
      confirmColor: '#D64545',
      success: (res) => {
        if (!res.confirm) return
        menusStore.deleteMenu(this._menuId)
        wx.showToast({ title: '已删除食单', icon: 'none' })
        wx.navigateBack()
      },
    })
  },

  onGoBack() {
    wx.navigateBack()
  },
})

/**
 * 收藏页 · 我的收藏 / 我的食单
 *
 * 两个分区共用这一页：顶部切「收藏」，看到收藏的菜谱；
 * 切「食单」，看到用户自己保存或组合出来的多份命名食单。
 */

const app = getApp()
const menusStore = require('../../utils/menus')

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

/** 食单列表卡片需要的摘要信息：菜数、分组数、前几道菜名 */
function buildMenuCards(menus) {
  return menus.map((m) => {
    const names = []
    let count = 0
    m.groups.forEach((g) => {
      g.ids.forEach((id) => {
        const r = app.getRecipeById(id)
        if (!r) return
        count++
        if (names.length < 3) names.push(r.n)
      })
    })
    return {
      id: m.id,
      name: m.name,
      count,
      groupCount: m.groups.filter((g) => g.ids.length).length,
      preview: names.join('、'),
    }
  })
}

/**
 * 首屏数据在模块加载时就算好。
 *
 * 收藏页是 tab 页，第一次切过来时才注入模块，此时本地存储已经可读，
 * 所以收藏列表和食单列表都可以直接作为 data 初值，首帧就有内容。
 * 若初值留空、等 onShow 再 setData，切 tab 时会先看到一帧空页面。
 */
function buildInitial() {
  const catMap = {}
  app.globalData.categories.forEach((c) => { catMap[c.id] = c })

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
    menus: buildMenuCards(menusStore.loadMenus()),
  }
}

const INITIAL = buildInitial()

Page({
  data: {
    // 当前分区：fav = 收藏，menu = 食单
    activePane: 'fav',
    list: INITIAL.list,
    catMap: INITIAL.catMap,
    // 已失效的收藏数量（上游改名/下架导致 id 不存在）
    missingCount: INITIAL.missingCount,
    // 食单卡片列表
    menus: INITIAL.menus,
    // 新建食单命名弹窗
    nameDialogOpen: false,
    nameDialogValue: '',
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
    const menus = buildMenuCards(menusStore.loadMenus())

    const favChanged = !(missingCount === this.data.missingCount && sameIds(list, this.data.list))
    const menuChanged = JSON.stringify(menus) !== JSON.stringify(this.data.menus)
    if (!favChanged && !menuChanged) return

    const patch = {}
    if (favChanged) {
      patch.list = list
      patch.missingCount = missingCount
    }
    if (menuChanged) patch.menus = menus
    this.setData(patch)
  },

  onPruneMissing() {
    const n = app.pruneFavorites()
    this.refresh()
    wx.showToast({ title: n ? `已清理 ${n} 道` : '没有需要清理的', icon: 'none' })
  },

  onSwitchPane(e) {
    const pane = e.currentTarget.dataset.pane
    if (!pane || pane === this.data.activePane) return
    this.setData({ activePane: pane })
  },

  onCreateMenu() {
    this.setData({ nameDialogOpen: true, nameDialogValue: '' })
  },

  onCreateMenuCancel() {
    this.setData({ nameDialogOpen: false })
  },

  onCreateMenuConfirm(e) {
    const name = ((e.detail && e.detail.value) || '').trim()
    if (!name) return
    const menu = menusStore.createMenu(name)
    this.setData({ nameDialogOpen: false })
    if (!menu) {
      wx.showToast({ title: '创建失败，请重试', icon: 'none' })
      return
    }
    this.refresh()
    wx.navigateTo({ url: `/pages/menu/menu?id=${encodeURIComponent(menu.id)}` })
  },

  onOpenMenu(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pages/menu/menu?id=${encodeURIComponent(id)}` })
  },

  onGoHome() {
    wx.switchTab({ url: '/pages/home/home' })
  },

  onShareAppMessage() {
    return { title: '简厨食单 · 我的收藏与食单', path: '/pages/favorites/favorites' }
  },
})

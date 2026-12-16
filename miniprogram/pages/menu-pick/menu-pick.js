/**
 * 添加菜谱到指定食单（自由组合入口）
 *
 * 支持按菜名 / 食材搜索、按分类筛选，点右侧按钮直接加入食单；
 * 已经加入的菜会标成「已加入」，避免重复添加。
 */

const app = getApp()
const { duration, levelText } = require('../../utils/util')
const menusStore = require('../../utils/menus')

const PAGE_SIZE = 30
const ALL = app.globalData.recipes

const CAT_MAP = {}
app.globalData.categories.forEach((c) => { CAT_MAP[c.id] = c })

function toVm(r) {
  const cat = CAT_MAP[r.c] || {}
  return {
    id: r.id,
    n: r.n,
    img: r.img || '',
    thumb: app.thumbUrl(r.img),
    catName: cat.name || '',
    catEmoji: cat.emoji || '🍽',
    d: r.d,
    timeText: duration(r.t),
    levelText: levelText(r.d),
  }
}

function filterRecipes(keyword, activeCat) {
  const kw = (keyword || '').trim().toLowerCase()
  return ALL.filter((r) => {
    if (activeCat !== 'all' && r.c !== activeCat) return false
    if (!kw) return true
    if (r.n.toLowerCase().indexOf(kw) > -1) return true
    if ((r.ing || []).some((x) => x.toLowerCase().indexOf(kw) > -1)) return true
    if ((r.opt || []).some((x) => x.toLowerCase().indexOf(kw) > -1)) return true
    return false
  })
}

const INITIAL_LIST = ALL.slice(0, PAGE_SIZE).map(toVm)

function markAdded(menu) {
  const added = {}
  let count = 0
  menu.groups.forEach((g) => {
    g.ids.forEach((id) => {
      if (added[id]) return
      added[id] = true
      count++
    })
  })
  return { added, count }
}

Page({
  data: {
    notFound: false,
    menuName: '',
    keyword: '',
    categories: [{ id: 'all', name: '全部', emoji: '🍽' }].concat(app.globalData.categories),
    activeCat: 'all',
    list: INITIAL_LIST,
    total: ALL.length,
    hasMore: ALL.length > PAGE_SIZE,
    addedIds: {},
    addedCount: 0,
  },

  _menuId: '',
  _filtered: ALL,
  _page: 1,

  onLoad(query) {
    this._menuId = decodeURIComponent((query && query.id) || '')
    const menu = menusStore.getMenu(this._menuId)
    if (!menu) {
      this.setData({ notFound: true })
      return
    }
    const marked = markAdded(menu)
    this.setData({
      menuName: menu.name,
      addedIds: marked.added,
      addedCount: marked.count,
    })
    wx.setNavigationBarTitle({ title: '添加到食单' })
  },

  onInput(e) {
    this.setData({ keyword: e.detail.value }, () => this.applyFilter())
  },

  onClear() {
    this.setData({ keyword: '' }, () => this.applyFilter())
  },

  onSelectCat(e) {
    const id = e.currentTarget.dataset.id
    if (id === this.data.activeCat) return
    this.setData({ activeCat: id }, () => this.applyFilter())
  },

  onReset() {
    this.setData({ keyword: '', activeCat: 'all' }, () => this.applyFilter())
  },

  applyFilter() {
    this._filtered = filterRecipes(this.data.keyword, this.data.activeCat)
    this._page = 0
    this.setData({ total: this._filtered.length })
    this.loadMore(true)
  },

  loadMore(reset) {
    const page = reset ? 0 : this._page
    const start = page * PAGE_SIZE
    const slice = this._filtered.slice(start, start + PAGE_SIZE)
    const list = reset ? slice.map(toVm) : this.data.list.concat(slice.map(toVm))
    this._page = page + 1
    this.setData({ list, hasMore: this._filtered.length > list.length })
  },

  onReachBottom() {
    if (this.data.hasMore) this.loadMore(false)
  },

  onAdd(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    if (this.data.addedIds[id]) {
      wx.showToast({ title: '已在食单中', icon: 'none' })
      return
    }
    const r = menusStore.addRecipeToMenu(this._menuId, id)
    if (!r.ok) {
      wx.showToast({ title: '加入失败，请重试', icon: 'none' })
      return
    }
    const marked = markAdded(r.menu)
    this.setData({ addedIds: marked.added, addedCount: marked.count })
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    wx.showToast({ title: '已加入食单', icon: 'none' })
  },
})

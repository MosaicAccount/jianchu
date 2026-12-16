/**
 * 简厨食单 · 食单（用户自建菜单）本地存储
 *
 * 数据全部存在本地，不依赖登录和服务器：
 *   [{ id, name, groups: [{ title, ids: [recipeId] }], createdAt, updatedAt }]
 *
 * 随机页保存时按天分组（groups 的 title 是「第 1 天」），
 * 手动新建的食单只有一个无标题分组，后续自由添加的菜都进这个组；
 * 往随机食单里补菜时另起「自由添加」分组，不打乱原来的按天安排。
 */

const MENU_KEY = 'jianchu:menus'
const SCHEMA_VERSION = 1

function now() {
  return Date.now()
}

function makeId() {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function normalizeGroups(groups) {
  const out = []
  ;(Array.isArray(groups) ? groups : []).forEach((g) => {
    if (!g) return
    const title = typeof g.title === 'string' ? g.title : ''
    const ids = (Array.isArray(g.ids) ? g.ids : []).filter((id) => typeof id === 'string' && id)
    if (ids.length) out.push({ title, ids })
  })
  if (!out.length) out.push({ title: '', ids: [] })
  return out
}

/** 清理空分组：只剩有菜的分组，一个都没有时保留一个空的无标题分组方便继续添加 */
function cleanupGroups(menu) {
  menu.groups = (menu.groups || []).filter((g) => g.ids.length)
  if (!menu.groups.length) menu.groups = [{ title: '', ids: [] }]
}

function normalizeMenus(raw) {
  if (!raw || raw.v !== SCHEMA_VERSION || !Array.isArray(raw.menus)) return []
  const out = []
  raw.menus.forEach((m) => {
    if (!m || typeof m.id !== 'string' || typeof m.name !== 'string') return
    out.push({
      id: m.id,
      name: m.name,
      groups: normalizeGroups(m.groups),
      createdAt: Number(m.createdAt) || 0,
      updatedAt: Number(m.updatedAt) || 0,
    })
  })
  return out
}

function loadMenus() {
  let raw
  try {
    raw = wx.getStorageSync(MENU_KEY)
  } catch (e) {
    return []
  }
  return normalizeMenus(raw)
}

function saveMenus(menus) {
  try {
    wx.setStorageSync(MENU_KEY, { v: SCHEMA_VERSION, menus })
    return true
  } catch (e) {
    console.warn('食单保存失败', e)
    return false
  }
}

function getMenu(menuId) {
  return loadMenus().find((m) => m.id === menuId) || null
}

function createMenu(name, groups) {
  const list = loadMenus()
  const t = now()
  const menu = {
    id: makeId(),
    name: (name || '').trim() || '未命名食单',
    groups: normalizeGroups(groups),
    createdAt: t,
    updatedAt: t,
  }
  list.unshift(menu)
  if (!saveMenus(list)) return null
  return menu
}

function renameMenu(menuId, name) {
  const list = loadMenus()
  const menu = list.find((m) => m.id === menuId)
  const next = (name || '').trim()
  if (!menu || !next) return false
  menu.name = next
  menu.updatedAt = now()
  return saveMenus(list)
}

function deleteMenu(menuId) {
  const list = loadMenus()
  const next = list.filter((m) => m.id !== menuId)
  if (next.length === list.length) return false
  return saveMenus(next)
}

function countDishes(menu) {
  return (menu.groups || []).reduce((n, g) => n + g.ids.length, 0)
}

function menuHasRecipe(menu, recipeId) {
  return (menu.groups || []).some((g) => g.ids.indexOf(recipeId) > -1)
}

/** 把菜加进食单：已有则不动；随机食单补菜时单独建「自由添加」组 */
function addRecipeToMenu(menuId, recipeId) {
  const list = loadMenus()
  const menu = list.find((m) => m.id === menuId)
  if (!menu) return { ok: false, reason: 'missing' }
  if (menuHasRecipe(menu, recipeId)) return { ok: false, reason: 'duplicate', menu }

  let target = menu.groups.find((g) => !g.title)
  if (!target) target = menu.groups.find((g) => g.title === '自由添加')
  if (!target) {
    target = { title: '自由添加', ids: [] }
    menu.groups.push(target)
  }
  target.ids.push(recipeId)
  menu.updatedAt = now()
  if (!saveMenus(list)) return { ok: false, reason: 'storage' }
  return { ok: true, added: true, menu }
}

/** 从食单里移除某道菜的全部出现位置（详情页的「已加入」开关用） */
function removeRecipeFromMenu(menuId, recipeId) {
  const list = loadMenus()
  const menu = list.find((m) => m.id === menuId)
  if (!menu) return { ok: false, reason: 'missing' }
  let removed = false
  menu.groups.forEach((g) => {
    const next = g.ids.filter((id) => id !== recipeId)
    if (next.length !== g.ids.length) removed = true
    g.ids = next
  })
  if (!removed) return { ok: false, reason: 'missing' }
  cleanupGroups(menu)
  menu.updatedAt = now()
  if (!saveMenus(list)) return { ok: false, reason: 'storage' }
  return { ok: true, removed: true, menu }
}

/** 移除指定位置的一道菜（食单详情页逐条移除用，避免重复菜被一次全删） */
function removeRecipeAt(menuId, groupIndex, dishIndex) {
  const list = loadMenus()
  const menu = list.find((m) => m.id === menuId)
  if (!menu) return { ok: false, reason: 'missing' }
  const group = menu.groups[groupIndex]
  if (!group || dishIndex < 0 || dishIndex >= group.ids.length) return { ok: false, reason: 'missing' }
  group.ids.splice(dishIndex, 1)
  cleanupGroups(menu)
  menu.updatedAt = now()
  if (!saveMenus(list)) return { ok: false, reason: 'storage' }
  return { ok: true, menu }
}

/** 切换某道菜是否在某份食单里，供详情页食单选择弹层使用 */
function toggleRecipeInMenu(menuId, recipeId) {
  const menu = getMenu(menuId)
  if (!menu) return { ok: false, reason: 'missing' }
  if (menuHasRecipe(menu, recipeId)) {
    const r = removeRecipeFromMenu(menuId, recipeId)
    return r.ok ? { ok: true, added: false, menu: r.menu } : r
  }
  const r = addRecipeToMenu(menuId, recipeId)
  return r.ok ? { ok: true, added: true, menu: r.menu } : r
}

module.exports = {
  MENU_KEY,
  loadMenus,
  saveMenus,
  getMenu,
  createMenu,
  renameMenu,
  deleteMenu,
  countDishes,
  menuHasRecipe,
  addRecipeToMenu,
  removeRecipeFromMenu,
  removeRecipeAt,
  toggleRecipeInMenu,
}

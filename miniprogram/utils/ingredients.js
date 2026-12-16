/**
 * 简厨食单 · 食材入口与同义词
 *
 * 食材入口不能直接按原始食材词频取头部：排在前面的几乎都是调料（盐、生抽、料酒），
 * 而且同义词分裂（番茄 / 西红柿）。这里维护一份主料白名单，同义词合并后统计命中菜谱数；
 * 上游数据更新时数量跟着重新算，入口列表本身不需要改。
 */

// 每组写法在搜索时互相等价
const SYNONYM_GROUPS = [
  ['番茄', '西红柿'],
  ['土豆', '马铃薯'],
  ['红薯', '地瓜'],
  ['花菜', '菜花'],
  ['卷心菜', '包菜', '圆白菜'],
  ['鸡胸肉', '鸡胸'],
]

// 搜索前页「按食材找菜」的候选主料：只收用户会主动拿来搜的食材
const HOT_INGREDIENTS = [
  { name: '鸡蛋', terms: ['鸡蛋'] },
  { name: '番茄', terms: ['番茄', '西红柿'] },
  { name: '土豆', terms: ['土豆', '马铃薯'] },
  { name: '青椒', terms: ['青椒'] },
  { name: '洋葱', terms: ['洋葱'] },
  { name: '胡萝卜', terms: ['胡萝卜'] },
  { name: '茄子', terms: ['茄子'] },
  { name: '黄瓜', terms: ['黄瓜'] },
  { name: '豆腐', terms: ['豆腐'] },
  { name: '五花肉', terms: ['五花肉'] },
  { name: '牛肉', terms: ['牛肉'] },
  { name: '排骨', terms: ['排骨'] },
  { name: '虾', terms: ['虾'] },
  { name: '鱼', terms: ['鱼'] },
  { name: '鸡肉', terms: ['鸡肉', '鸡腿', '鸡胸', '鸡翅'] },
  { name: '牛奶', terms: ['牛奶'] },
  { name: '香菇', terms: ['香菇', '蘑菇'] },
  { name: '白菜', terms: ['白菜'] },
  { name: '玉米', terms: ['玉米'] },
  { name: '豆芽', terms: ['豆芽'] },
]

/** 搜索词的同义词扩展：返回 [原词, ...等价写法]，已转小写 */
function expandKeyword(keyword) {
  const kw = String(keyword || '').trim().toLowerCase()
  if (!kw) return []

  const out = []
  const add = (x) => {
    const lower = String(x || '').toLowerCase()
    if (lower && out.indexOf(lower) < 0) out.push(lower)
  }
  add(kw)

  // 食材入口的展示名对应多个同义主料时（如「鸡肉」→ 鸡腿 / 鸡胸 / 鸡翅），一起纳入匹配
  HOT_INGREDIENTS.forEach((item) => {
    const name = item.name.toLowerCase()
    const terms = item.terms.map((x) => x.toLowerCase())
    if (name === kw || terms.indexOf(kw) > -1) terms.forEach(add)
  })

  SYNONYM_GROUPS.forEach((group) => {
    if (!group.some((x) => x.toLowerCase() === kw)) return
    group.forEach(add)
  })

  return out
}

/** 菜名或食材（含辅料）里是否命中任一写法 */
function matchesTerms(recipe, terms) {
  if (!terms.length) return false
  const name = String(recipe.n || '').toLowerCase()
  if (terms.some((t) => name.indexOf(t) > -1)) return true
  const ing = (recipe.ing || []).concat(recipe.opt || [])
  return ing.some((x) => {
    const s = String(x).toLowerCase()
    return terms.some((t) => s.indexOf(t) > -1)
  })
}

/** 按精选主料白名单统计命中菜谱数；命中为 0 的项不展示 */
function buildHotIngredients(recipes) {
  const list = recipes || []
  return HOT_INGREDIENTS.map((item) => ({
    name: item.name,
    count: list.filter((r) => matchesTerms(r, item.terms)).length,
  }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'))
}

module.exports = {
  HOT_INGREDIENTS,
  SYNONYM_GROUPS,
  expandKeyword,
  matchesTerms,
  buildHotIngredients,
}

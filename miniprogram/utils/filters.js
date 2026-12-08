/**
 * 简厨食单 · 筛选条件定义
 *
 * 首页、搜索页、随机页共用这一份。
 * 之前三个页面各写一套，文案和顺序都开始漂（有的写「不限」，有的写「全部难度」；
 * 有的难度只放星星，有的带中文说明），用户在不同 tab 看到的是三套东西。
 * 新增或调整筛选档位只改这里。
 */

/** 难度筛选。id 与菜谱数据里的 d 字段一致，0 表示不限 */
const DIFFICULTY_FILTERS = [
  { id: 0, label: '全部难度' },
  { id: 1, label: '★ 很简单' },
  { id: 2, label: '★★ 简单' },
  { id: 3, label: '★★★ 适中' },
  { id: 4, label: '★★★★ 有点难' },
  { id: 5, label: '★★★★★ 有挑战' },
]

/** 耗时筛选。id 对应 utils/util.js 里 durationBucket 的返回值 */
const TIME_FILTERS = [
  { id: 'all', label: '不限耗时' },
  { id: 'quick', label: '15 分钟内' },
  { id: 'normal', label: '30 分钟内' },
  { id: 'slow', label: '1 小时内' },
]

/** 默认筛选状态，重置时直接展开这一份，避免漏改字段 */
const DEFAULT_FILTER = {
  activeCat: 'all',
  difficulty: 0,
  timeBucket: 'all',
}

/** 是否处于「非默认筛选」状态 */
function isFilterDirty({ activeCat, difficulty, timeBucket }) {
  return activeCat !== 'all' || !!difficulty || timeBucket !== 'all'
}

/**
 * 筛选摘要：收起态用一行文字说明当前限定了什么。
 * 三项都是默认值时返回空串，由调用方决定显示引导语还是省略。
 */
function describeFilter({ activeCat, difficulty, timeBucket }, categories) {
  const parts = []
  if (activeCat !== 'all') {
    const cat = (categories || []).find((c) => c.id === activeCat)
    if (cat) parts.push(cat.name)
  }
  if (difficulty) {
    const d = DIFFICULTY_FILTERS.find((x) => x.id === difficulty)
    if (d) parts.push(d.label)
  }
  if (timeBucket !== 'all') {
    const t = TIME_FILTERS.find((x) => x.id === timeBucket)
    if (t) parts.push(t.label)
  }
  return parts.join(' · ')
}

module.exports = {
  DIFFICULTY_FILTERS,
  TIME_FILTERS,
  DEFAULT_FILTER,
  isFilterDirty,
  describeFilter,
}

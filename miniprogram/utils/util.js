/**
 * 简厨食单 · 通用工具
 */

/** 难度星级文本 */
function stars(level) {
  return '★'.repeat(level)
}

/** 难度描述 */
const LEVEL_TEXT = ['', '很简单', '简单', '适中', '有点难', '有挑战']

function levelText(level) {
  return LEVEL_TEXT[level] || '适中'
}

/** 分钟 → 人类可读耗时 */
function duration(mins) {
  if (mins == null || mins <= 0) return ''
  if (mins < 60) return `${mins} 分钟`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (m === 0) return `${h} 小时`
  return `${h} 小时 ${m} 分`
}

/** 耗时档位，用于筛选 */
function durationBucket(mins) {
  if (mins == null) return 'unknown'
  if (mins <= 15) return 'quick'
  if (mins <= 30) return 'normal'
  if (mins <= 60) return 'slow'
  return 'long'
}

/**
 * 高亮搜索关键词，返回 [{t, hit}] 片段数组。
 * keyword 支持传字符串或字符串数组（同义词展开后的多个词），相邻命中会合并成一段。
 */
function highlight(text, keyword) {
  const src = text || ''
  const terms = (Array.isArray(keyword) ? keyword : [keyword])
    .map((x) => (x == null ? '' : String(x).toLowerCase()))
    .filter(Boolean)
  if (!terms.length) return [{ t: src, hit: false }]

  const lower = src.toLowerCase()
  const marked = new Array(src.length).fill(false)
  terms.forEach((term) => {
    let from = 0
    while (from <= lower.length - term.length) {
      const idx = lower.indexOf(term, from)
      if (idx < 0) break
      for (let k = idx; k < idx + term.length; k++) marked[k] = true
      from = idx + term.length
    }
  })

  const out = []
  let i = 0
  while (i < src.length) {
    const hit = marked[i]
    let j = i + 1
    while (j < src.length && marked[j] === hit) j++
    out.push({ t: src.slice(i, j), hit })
    i = j
  }
  return out
}

/** 轻提示 */
function toast(title) {
  wx.showToast({ title, icon: 'none' })
}

module.exports = {
  stars,
  levelText,
  duration,
  durationBucket,
  highlight,
  toast,
}

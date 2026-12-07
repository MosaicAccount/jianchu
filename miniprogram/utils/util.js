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

/** 高亮搜索关键词，返回 [{t, hit}] 片段数组 */
function highlight(text, keyword) {
  if (!keyword) return [{ t: text, hit: false }]
  const lower = text.toLowerCase()
  const kw = keyword.toLowerCase()
  const out = []
  let i = 0
  while (i < text.length) {
    const idx = lower.indexOf(kw, i)
    if (idx < 0) {
      out.push({ t: text.slice(i), hit: false })
      break
    }
    if (idx > i) out.push({ t: text.slice(i, idx), hit: false })
    out.push({ t: text.slice(idx, idx + kw.length), hit: true })
    i = idx + kw.length
  }
  return out.filter((x) => x.t)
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

#!/usr/bin/env node
/**
 * 简厨 · 数据构建脚本
 *
 * 把 HowToCook 仓库的 Markdown 菜谱解析成小程序可直接 require 的结构化数据，
 * 并生成压缩后的封面缩略图。
 *
 * 用法：
 *   HOWTOCOOK_DIR=/path/to/HowToCook node tools/build-data.js
 *
 * 产物：
 *   miniprogram/data/index.js              主包：轻量索引（列表/搜索/随机）
 *   miniprogram/pkg-recipe/data/bodies.js  分包：菜谱正文
 *   miniprogram/images/thumbs/*.jpg        主包：封面缩略图
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const REPO = process.env.HOWTOCOOK_DIR || '/tmp/howtocook'
const ROOT = path.resolve(__dirname, '..')
const MP = path.join(ROOT, 'miniprogram')
const THUMB_DIR = path.join(MP, 'images', 'thumbs')
// 步骤图放在分包里：主包只放封面，避免主包超 2MB
const STEP_DIR = path.join(MP, 'pkg-recipe', 'images', 'steps')

// 分类元数据：id 与 HowToCook 的 dishes/ 子目录一一对应
const CATEGORIES = [
  { id: 'vegetable_dish', name: '素菜', emoji: '🥬' },
  { id: 'meat_dish', name: '荤菜', emoji: '🍖' },
  { id: 'aquatic', name: '水产', emoji: '🐟' },
  { id: 'breakfast', name: '早餐', emoji: '🍳' },
  { id: 'staple', name: '主食', emoji: '🍚' },
  { id: 'semi-finished', name: '半成品', emoji: '🥟' },
  { id: 'soup', name: '汤与粥', emoji: '🍲' },
  { id: 'drink', name: '饮料', emoji: '🥤' },
  { id: 'condiment', name: '酱料', emoji: '🧂' },
  { id: 'dessert', name: '甜品', emoji: '🍰' },
]

// 厨具/容器类词条，不作为「食材」参与搜索
const TOOL_WORDS = new Set([
  '锅', '炒锅', '平底锅', '不粘锅', '高压锅', '电饭煲', '蒸锅', '汤锅', '奶锅', '砂锅',
  '菜刀', '刀', '砧板', '案板', '锅铲', '炒勺', '筷子', '碗', '盘子', '碟子', '盆',
  '保鲜膜', '保鲜袋', '厨房纸', '锡纸', '油纸', '烤箱', '微波炉', '空气炸锅', '破壁机',
  '料理机', '搅拌机', '打蛋器', '电子秤', '量杯', '漏勺', '筛网', '擀面杖', '模具',
  '燃气灶', '电磁炉', '饮用水', '食用油', '洗涤剂', '抹布', '钢丝球', '牙签', '手套',
])

// ---------- 工具函数 ----------

/** 中文数字转阿拉伯数字（覆盖菜谱里出现的量级） */
function cnNum(s) {
  const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }
  if (!/[一二三四五六七八九十百]/.test(s)) return null
  let total = 0
  let section = 0
  let num = 0
  for (const ch of s) {
    if (digits[ch] !== undefined) {
      num = digits[ch]
    } else if (ch === '十') {
      section += (num || 1) * 10
      num = 0
    } else if (ch === '百') {
      section += (num || 1) * 100
      num = 0
    }
  }
  total = section + num
  return total || null
}

/** 从简介里解析预计耗时（分钟） */
function parseMinutes(text) {
  if (!text) return null
  const num = '([0-9]+(?:\\.[0-9]+)?|[一二三四五六七八九十百两]+|半)'
  const re = new RegExp(num + '\\s*(?:-|~|到|至)?\\s*(?:' + num + ')?\\s*(分钟|小时|个小时)', 'g')
  let best = null
  let m
  while ((m = re.exec(text)) !== null) {
    let v = m[1] === '半' ? 0.5 : parseFloat(m[1])
    if (Number.isNaN(v)) v = cnNum(m[1])
    if (v == null) continue
    // 区间取较大值，代表「最多需要多久」
    if (m[2]) {
      let v2 = m[2] === '半' ? 0.5 : parseFloat(m[2])
      if (Number.isNaN(v2)) v2 = cnNum(m[2])
      if (v2 != null && v2 > v) v = v2
    }
    let mins = m[3] === '分钟' ? v : v * 60
    mins = Math.round(mins)
    if (mins > 0 && mins <= 24 * 60 && (best === null || mins > best)) best = mins
  }
  return best
}

/** 去掉 Markdown 行内标记，得到纯文本 */
function plain(s) {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim()
}

/** 去掉括号补充说明，得到干净的食材名 */
function cleanIngredient(s) {
  return plain(s)
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[，,。；;：:].*$/, '')
    .replace(/\s+/g, '')
    .trim()
}

/**
 * 把「盐、生抽、老抽、蚝油」这类顿号合并的条目拆成独立食材。
 * 只按顿号拆，不按逗号拆（逗号后面常是补充说明）。
 */
function splitIngredient(s) {
  const clean = cleanIngredient(s)
  if (!clean) return []
  return clean
    .split('、')
    .map((x) => x.trim())
    .filter((x) => x && x.length <= 12)
}

// 明显是厨具/容器/包装的描述，整条丢弃
const TOOL_PATTERN = /容器|锅|碗|盆|纱布|筛网|保鲜膜|盖子|铲子|菜刀|砧板|模具|烤箱|微波炉|空气炸锅|破壁机|料理机|打蛋器|电子秤|量杯|漏勺|擀面杖|牙签|手套|洗涤剂|抹布|钢丝球/

/**
 * 把一条原料描述归一成可搜索的食材名。
 * 处理：品牌前缀、用量后缀、破折号替代说明、方括号标注、A或B 二选一。
 */
function normalizeIngredient(raw) {
  let s = plain(raw)
  s = s.replace(/\[[^\]]*\]/g, '')                 // [可选] 标注
  s = s.replace(/[（(][^）)]*[）)]/g, '')           // 括号补充
  s = s.replace(/[—–]{1,2}.*$/, '')                 // 破折号后是替代方案
  s = s.replace(/[0-9]+(?:\.[0-9]+)?\s*(?:g|kg|ml|L|克|千克|毫升|升|个|只|根|片|瓣|勺|袋|块|张|把|颗|粒|支|条|斤|两|寸|cm|毫米|mm)/gi, '')
  s = s.replace(/(?:或者|或).*$/, '')               // A或B 只取 A
  s = s.replace(/等.*$/, '')                        // 「等」泛指
  s = s.replace(/^[一二三四五六七八九十两半几][袋块张把颗粒支条个只根片瓣勺]/, '')
  s = s.replace(/^未过期的/, '')
  s = s.replace(/^[^，,]{1,8}牌子的?/, '')           // 品牌前缀
  s = s.split('+')[0]                               // 组合只取第一个
  s = s.replace(/[，,。；;：:、\s?？!！]/g, '')
  return s.trim()
}

/** 解析列表块（支持两级缩进），返回 [{t, l}] */
function parseList(lines) {
  const out = []
  for (const raw of lines) {
    const m = raw.match(/^(\s*)[-*+]\s+(.*)$/)
    if (!m) continue
    const text = plain(m[2])
    if (!text) continue
    out.push({ t: text, l: m[1].length >= 2 ? 1 : 0 })
  }
  return out
}

/** 解析有序步骤块，返回 [{t, l}] */
function parseSteps(lines) {
  const out = []
  for (const raw of lines) {
    const m = raw.match(/^(\s*)(\d+)[.)]\s+(.*)$/)
    if (!m) continue
    const text = plain(m[3])
    if (!text) continue
    out.push({ t: text, l: m[1].length >= 2 ? 1 : 0 })
  }
  return out
}

/** 按 `## 标题` 切分章节，返回 { 标题: [行...] } */
function splitSections(body) {
  const sections = {}
  let cur = null
  for (const line of body.split('\n')) {
    const h2 = line.match(/^##\s+(.+?)\s*$/)
    if (h2) {
      cur = h2[1]
      sections[cur] = []
      continue
    }
    if (cur) sections[cur].push(line)
  }
  return sections
}

/** 在章节内按 `### 标题` 分组 */
function splitSubsections(lines) {
  const groups = []
  let cur = { h: null, lines: [] }
  for (const line of lines) {
    const h3 = line.match(/^###\s+(.+?)\s*$/)
    if (h3) {
      if (cur.lines.length || cur.h) groups.push(cur)
      cur = { h: plain(h3[1]), lines: [] }
      continue
    }
    cur.lines.push(line)
  }
  if (cur.lines.length || cur.h) groups.push(cur)
  return groups
}

// ---------- 主流程 ----------

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else if (e.name.endsWith('.md')) acc.push(p)
  }
  return acc
}

function main() {
  if (!fs.existsSync(REPO)) {
    console.error(`找不到 HowToCook 仓库：${REPO}`)
    console.error('请先 git clone https://github.com/Anduin2017/HowToCook.git，并用 HOWTOCOOK_DIR 指定路径')
    process.exit(1)
  }

  const dishesDir = path.join(REPO, 'dishes')
  const files = walk(dishesDir).filter((f) => !f.includes(`${path.sep}template${path.sep}`))

  const index = []
  const bodies = {}
  const thumbJobs = []
  const stats = { noImage: 0, withImage: 0, noTime: 0, brokenRefs: 0 }

  for (const file of files) {
    const rel = path.relative(REPO, file).split(path.sep).join('/')
    const category = rel.split('/')[1]
    if (!CATEGORIES.some((c) => c.id === category)) continue

    const raw = fs.readFileSync(file, 'utf8')
    // 去掉 HTML 注释（模板说明），保留正文
    const text = raw.replace(/<!--[\s\S]*?-->/g, '')

    const lines = text.split('\n')
    const titleLine = lines.find((l) => /^#\s+/.test(l))
    if (!titleLine) continue
    const name = plain(titleLine.replace(/^#\s+/, '')).replace(/的做法$/, '').trim()

    const sections = splitSections(text)

    // 简介：标题之后、`预估烹饪难度` 之前的段落
    const headEnd = lines.findIndex((l) => /^##\s+/.test(l))
    const head = lines.slice(1, headEnd < 0 ? lines.length : headEnd)
    const summaryLines = []
    for (const l of head) {
      if (/^预估/.test(l.trim())) break
      if (/^!\[/.test(l.trim())) continue
      if (!l.trim()) continue
      summaryLines.push(l.trim())
    }
    const summary = plain(summaryLines.join(' '))

    const diffMatch = text.match(/预估烹饪难度[：:]\s*([★]+)/)
    const difficulty = diffMatch ? diffMatch[1].length : 3

    const calMatch = text.match(/预估卡路里[：:]\s*([0-9]+)/)
    const calories = calMatch ? parseInt(calMatch[1], 10) : null

    const minutes = parseMinutes(summary)

    // 图片：收集全文引用，并解析成仓库相对路径
    const dir = path.dirname(file)
    const imgRefs = []
    const imgRe = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
    let im
    while ((im = imgRe.exec(text)) !== null) {
      const target = decodeURIComponent(im[2])
      if (/^https?:\/\//.test(target)) continue
      const abs = path.normalize(path.join(dir, target))
      if (!fs.existsSync(abs)) {
        stats.brokenRefs++
        continue
      }
      imgRefs.push({ abs, rel: path.relative(REPO, abs).split(path.sep).join('/'), alt: plain(im[1]) })
    }

    // 封面：优先同名图 → 预览图-1 → 成品 → 第一张
    let cover = null
    const base = (p) => path.basename(p, path.extname(p))
    cover = imgRefs.find((x) => base(x.abs) === name)
      || imgRefs.find((x) => /预览图[-_]?1$/.test(base(x.abs)))
      || imgRefs.find((x) => /成品/.test(base(x.abs)) || /成品/.test(x.alt))
      || imgRefs[0]
      || null

    // 食材：必备原料和工具 + 可选原料
    const ingSection = sections['必备原料和工具'] || []
    const ingGroups = splitSubsections(ingSection)
    const ingredients = []
    const optional = []
    for (const g of ingGroups) {
      // 只有「可选 / 额外」类小标题才是可选原料；「主食材 / 副食材 / 丸子肉配料」等都属于必备
      const isTool = g.h ? /工具/.test(g.h) : false
      const isOptional = g.h ? /可选|额外|辅料/.test(g.h) : false
      if (isTool) continue
      for (const item of parseList(g.lines)) {
        // 行内标注「（可选）」「（可以不用）」的也算可选原料
        const inlineOptional = /[（(][^）)]*(可选|可以不用|非必需|按需)[^）)]*[）)]/.test(item.t)
        for (const clean of splitIngredient(item.t)) {
          if (TOOL_WORDS.has(clean)) continue
          if (TOOL_PATTERN.test(clean)) continue
          const norm = normalizeIngredient(clean)
          if (!norm || norm.length > 10) continue
          ;(isOptional || inlineOptional ? optional : ingredients).push(norm)
        }
      }
    }
    const uniq = (arr) => Array.from(new Set(arr))

    // 正文：计算 / 操作 / 附加内容
    const calcGroups = splitSubsections(sections['计算'] || [])
      .map((g) => ({ h: g.h, items: parseList(g.lines) }))
      .filter((g) => g.h || g.items.length)

    const stepGroups = splitSubsections(sections['操作'] || [])
      .map((g) => ({ h: g.h, items: parseSteps(g.lines) }))
      .filter((g) => g.h || g.items.length)

    const extraGroups = splitSubsections(sections['附加内容'] || [])
      .map((g) => ({ h: g.h, items: parseList(g.lines) }))
      .filter((g) => g.h || g.items.length)

    const id = `${category}/${name}`

    // 缩略图任务
    let thumb = null
    if (cover) {
      thumb = `${category}__${name}.jpg`.replace(/[/\\]/g, '_')
      thumbJobs.push({ src: cover.abs, out: path.join(THUMB_DIR, thumb), w: 200, q: 60 })
      stats.withImage++
    } else {
      stats.noImage++
    }
    if (minutes == null) stats.noTime++

    // 步骤图：除封面外的其余图片，压缩后放进分包
    const stepImgs = []
    imgRefs.forEach((x, i) => {
      if (cover && x.abs === cover.abs) return
      const fname = `${category}__${name}__${i}.jpg`.replace(/[/\\]/g, '_')
      stepImgs.push({ f: fname, a: x.alt })
      thumbJobs.push({ src: x.abs, out: path.join(STEP_DIR, fname), w: 180, q: 55 })
    })

    index.push({
      id,
      n: name,
      c: category,
      d: difficulty,
      k: calories,
      t: minutes,
      ing: uniq(ingredients).slice(0, 24),
      opt: uniq(optional).slice(0, 12),
      s: summary,
      img: thumb,
    })

    bodies[id] = {
      ing: ingGroups.map((g) => ({ h: g.h, items: parseList(g.lines) })).filter((g) => g.h || g.items.length),
      calc: calcGroups,
      steps: stepGroups,
      extra: extraGroups,
      imgs: stepImgs,
    }
  }

  // 排序：分类顺序 → 名称
  const catOrder = new Map(CATEGORIES.map((c, i) => [c.id, i]))
  index.sort((a, b) => (catOrder.get(a.c) - catOrder.get(b.c)) || a.n.localeCompare(b.n, 'zh'))

  // ---- 生成缩略图 ----
  fs.mkdirSync(THUMB_DIR, { recursive: true })
  fs.mkdirSync(STEP_DIR, { recursive: true })
  let made = 0
  let skipped = 0
  for (const job of thumbJobs) {
    // 缓存判定：产物存在，且比源文件新，才跳过。
    // 只判断「存在」会导致上游换了图之后仍然用旧缩略图。
    if (fs.existsSync(job.out)) {
      const srcTime = fs.statSync(job.src).mtimeMs
      const outTime = fs.statSync(job.out).mtimeMs
      if (outTime >= srcTime) { skipped++; continue }
    }
    try {
      execFileSync('magick', [
        job.src,
        '-auto-orient',
        '-resize', `${job.w}x${job.w}>`,
        '-strip',
        '-quality', String(job.q),
        job.out,
      ], { stdio: 'pipe' })
      made++
    } catch (e) {
      console.warn(`缩略图失败：${job.src}`)
    }
  }

  // ---- 清理孤儿图片 ----
  // 上游删掉菜谱或换图后，旧文件会残留在目录里，白白占用包体积。
  const expected = new Set(thumbJobs.map((j) => path.basename(j.out)))
  let removed = 0
  for (const dir of [THUMB_DIR, STEP_DIR]) {
    if (!fs.existsSync(dir)) continue
    for (const f of fs.readdirSync(dir)) {
      if (!expected.has(f)) {
        fs.unlinkSync(path.join(dir, f))
        removed++
      }
    }
  }

  // ---- 写出数据 ----
  const sourceCommit = (() => {
    try {
      return execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    } catch (e) { return 'unknown' }
  })()

  const indexOut = path.join(MP, 'data', 'index.js')
  fs.mkdirSync(path.dirname(indexOut), { recursive: true })
  fs.writeFileSync(indexOut, [
    '// 由 tools/build-data.js 自动生成，请勿手工修改',
    `// 数据来源：https://github.com/Anduin2017/HowToCook @ ${sourceCommit.slice(0, 8)}`,
    `module.exports = ${JSON.stringify({
      version: 1,
      source: 'https://github.com/Anduin2017/HowToCook',
      commit: sourceCommit,
      categories: CATEGORIES.map((c) => ({
        id: c.id,
        name: c.name,
        emoji: c.emoji,
        count: index.filter((r) => r.c === c.id).length,
      })),
      recipes: index,
    })}`,
    '',
  ].join('\n'))

  const bodiesOut = path.join(MP, 'pkg-recipe', 'data', 'bodies.js')
  fs.mkdirSync(path.dirname(bodiesOut), { recursive: true })
  fs.writeFileSync(bodiesOut, [
    '// 由 tools/build-data.js 自动生成，请勿手工修改',
    `module.exports = ${JSON.stringify(bodies)}`,
    '',
  ].join('\n'))

  // ---- 报告 ----
  const kb = (p) => (fs.statSync(p).size / 1024).toFixed(0)
  const thumbSize = fs.readdirSync(THUMB_DIR).reduce((s, f) => s + fs.statSync(path.join(THUMB_DIR, f)).size, 0)
  console.log('简厨 · 数据构建完成')
  console.log(`  菜谱总数      ${index.length}`)
  console.log(`  有封面        ${stats.withImage}   无封面 ${stats.noImage}`)
  console.log(`  耗时未解析    ${stats.noTime}`)
  console.log(`  失效图片引用  ${stats.brokenRefs}`)
  console.log(`  本次生成缩略图 ${made}（复用 ${skipped}，清理孤儿 ${removed}）`)
  console.log(`  index.js      ${kb(indexOut)} KB`)
  console.log(`  bodies.js     ${kb(bodiesOut)} KB`)
  console.log(`  缩略图总计    ${(thumbSize / 1024 / 1024).toFixed(2)} MB`)
}

main()

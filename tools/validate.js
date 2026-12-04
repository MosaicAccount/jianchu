#!/usr/bin/env node
/**
 * 简厨 · 静态校验脚本
 *
 * 微信开发者工具的 CLI 需要手动开启服务端口，CI 环境里往往不可用。
 * 这个脚本用静态分析覆盖编译器最常报错的那几类问题：
 *
 *   1. app.json 里声明的页面 / 分包 / tabBar 图标是否都存在
 *   2. 页面 JSON 里 usingComponents 指向的组件是否真实存在
 *   3. WXML 里绑定的事件处理函数是否在 JS 里定义
 *   4. WXML 里引用的 data 字段是否在 JS 的 data 里声明
 *   5. WXML 标签是否闭合、{{ }} 是否配对
 *   6. WXSS 里用到的 CSS 变量是否在 app.wxss 里定义
 *   7. 主包 / 分包体积是否超过微信限制
 *
 * 用法：node tools/validate.js
 */

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const MP = path.join(ROOT, 'miniprogram')

const errors = []
const warnings = []
const err = (m) => errors.push(m)
const warn = (m) => warnings.push(m)

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, acc)
    else acc.push(p)
  }
  return acc
}

const allFiles = walk(MP)
const rel = (p) => path.relative(ROOT, p)

// ---------- 1. app.json ----------

const appJson = JSON.parse(fs.readFileSync(path.join(MP, 'app.json'), 'utf8'))
const pagePaths = []

for (const p of appJson.pages || []) pagePaths.push({ path: p, pkg: 'main' })
for (const sp of appJson.subpackages || []) {
  for (const p of sp.pages || []) pagePaths.push({ path: `${sp.root}/${p}`, pkg: sp.root })
}

for (const { path: p } of pagePaths) {
  for (const ext of ['js', 'json', 'wxml', 'wxss']) {
    const f = path.join(MP, `${p}.${ext}`)
    if (!fs.existsSync(f)) err(`app.json 声明的页面缺少文件：${p}.${ext}`)
  }
}

for (const item of (appJson.tabBar && appJson.tabBar.list) || []) {
  if (!pagePaths.some((x) => x.path === item.pagePath)) {
    err(`tabBar 的 pagePath 不在 pages 里：${item.pagePath}`)
  }
  for (const k of ['iconPath', 'selectedIconPath']) {
    if (item[k] && !fs.existsSync(path.join(MP, item[k]))) {
      err(`tabBar 图标不存在：${item[k]}`)
    }
  }
}

// ---------- 2. usingComponents ----------

for (const f of allFiles.filter((x) => x.endsWith('.json'))) {
  let j
  try {
    j = JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch (e) {
    err(`JSON 解析失败：${rel(f)}`)
    continue
  }
  for (const [name, target] of Object.entries(j.usingComponents || {})) {
    if (!target.startsWith('/')) continue // npm 组件跳过
    const base = path.join(MP, target)
    if (!fs.existsSync(`${base}.js`)) {
      err(`${rel(f)} 引用的组件不存在：${name} -> ${target}`)
    }
  }
}

// ---------- 3 & 4. WXML 事件与数据字段 ----------

// 从 JS 源码里粗略提取 Page/Component 的 data 键与 methods 名
function stripComments(src) {
  // 去掉 // 行注释与 /* */ 块注释（不处理字符串内的假注释，够用即可）
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

function analyzeJs(jsFile) {
  const src = stripComments(fs.readFileSync(jsFile, 'utf8'))
  const dataKeys = new Set()
  const methods = new Set()

  // data: { ... } 块内的顶层键
  const dataIdx = src.search(/\bdata\s*:\s*\{/)
  if (dataIdx > -1) {
    let i = src.indexOf('{', dataIdx)
    let depth = 0
    let end = i
    for (let k = i; k < src.length; k++) {
      if (src[k] === '{') depth++
      else if (src[k] === '}') {
        depth--
        if (depth === 0) { end = k; break }
      }
    }
    const block = src.slice(i + 1, end)
    // 只取深度 0 的键
    let d = 0
    let lineStart = 0
    for (let k = 0; k <= block.length; k++) {
      const ch = block[k]
      if (ch === '{' || ch === '[') d++
      else if (ch === '}' || ch === ']') d--
      else if ((ch === ',' && d === 0) || k === block.length) {
        const seg = block.slice(lineStart, k)
        const m = seg.match(/^\s*([A-Za-z_$][\w$]*)\s*:/)
        if (m) dataKeys.add(m[1])
        lineStart = k + 1
      }
    }
  }

  // 方法名：形如 `  name(...) {` 或 `  name: function`
  const re = /^\s{2,}([A-Za-z_$][\w$]*)\s*(?:\(|:\s*(?:async\s*)?function)/gm
  let m
  while ((m = re.exec(src)) !== null) methods.add(m[1])

  // 组件的 properties 也直接暴露给 WXML，等同于 data
  const propIdx = src.search(/\bproperties\s*:\s*\{/)
  if (propIdx > -1) {
    let i = src.indexOf('{', propIdx)
    let depth = 0
    let end = i
    for (let k = i; k < src.length; k++) {
      if (src[k] === '{') depth++
      else if (src[k] === '}') {
        depth--
        if (depth === 0) { end = k; break }
      }
    }
    const block = src.slice(i + 1, end)
    let d = 0
    let lineStart = 0
    for (let k = 0; k <= block.length; k++) {
      const ch = block[k]
      if (ch === '{' || ch === '[') d++
      else if (ch === '}' || ch === ']') d--
      else if ((ch === ',' && d === 0) || k === block.length) {
        const seg = block.slice(lineStart, k)
        const pm = seg.match(/^\s*([A-Za-z_$][\w$]*)\s*:/)
        if (pm) dataKeys.add(pm[1])
        lineStart = k + 1
      }
    }
  }

  // 生命周期与内置方法
  ;['onLoad', 'onShow', 'onHide', 'onUnload', 'onReachBottom', 'onPullDownRefresh',
    'onShareAppMessage', 'onShareTimeline', 'onPageScroll', 'onResize',
    'setData', 'data', 'properties', 'observers', 'methods', 'options', 'lifetimes'].forEach((x) => methods.add(x))

  return { dataKeys, methods }
}

// 从 WXML 提取 {{ }} 里的根标识符
function extractIdentifiers(wxml) {
  const ids = new Set()
  const re = /\{\{([\s\S]*?)\}\}/g
  let m
  while ((m = re.exec(wxml)) !== null) {
    const expr = m[1]
    // 去掉字符串字面量
    const cleaned = expr.replace(/'[^']*'|"[^"]*"/g, ' ')
    // 匹配标识符，排除关键字与属性访问后缀
    const idRe = /(^|[^.\w$])([A-Za-z_$][\w$]*)/g
    let im
    while ((im = idRe.exec(cleaned)) !== null) {
      const id = im[2]
      if (['true', 'false', 'null', 'undefined', 'item', 'index', 'length'].includes(id)) continue
      ids.add(id)
    }
  }
  return ids
}

// WXML 内置的局部变量名（wx:for-item / wx:for-index 自定义的）
function extractLocalVars(wxml) {
  const locals = new Set()
  const re = /wx:for-(?:item|index)\s*=\s*"([^"]+)"/g
  let m
  while ((m = re.exec(wxml)) !== null) locals.add(m[1])
  return locals
}

const wxmlFiles = allFiles.filter((x) => x.endsWith('.wxml'))

for (const wxmlFile of wxmlFiles) {
  const wxml = fs.readFileSync(wxmlFile, 'utf8')
  const jsFile = wxmlFile.replace(/\.wxml$/, '.js')
  if (!fs.existsSync(jsFile)) continue

  const { dataKeys, methods } = analyzeJs(jsFile)
  const locals = extractLocalVars(wxml)

  // 事件绑定
  const evRe = /\b(?:bind|catch|capture-bind|capture-catch|mut-bind):?([a-zA-Z]+)\s*=\s*"([^"{}]+)"/g
  let em
  while ((em = evRe.exec(wxml)) !== null) {
    const handler = em[2].trim()
    if (!handler) continue
    if (!methods.has(handler)) {
      err(`${rel(wxmlFile)} 绑定了未定义的事件处理函数：${handler}`)
    }
  }

  // 数据字段
  const ids = extractIdentifiers(wxml)
  for (const id of ids) {
    if (locals.has(id)) continue
    if (dataKeys.has(id)) continue
    if (methods.has(id)) continue
    // 组件属性名、内置对象等
    if (['wx', 'Math', 'JSON', 'Date', 'Number', 'String', 'Array', 'Object'].includes(id)) continue
    warn(`${rel(wxmlFile)} 引用了未在 data 中声明的字段：${id}`)
  }
}

// ---------- 5. WXML 结构 ----------

for (const f of wxmlFiles) {
  const s = fs.readFileSync(f, 'utf8')
  const ob = (s.match(/\{\{/g) || []).length
  const cb = (s.match(/\}\}/g) || []).length
  if (ob !== cb) err(`${rel(f)} 的 {{ }} 不配对：${ob} vs ${cb}`)

  // 标签闭合（只检查 view / scroll-view / block 这类容器）
  for (const tag of ['view', 'scroll-view', 'block', 'text']) {
    const open = (s.match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length
    const selfClose = (s.match(new RegExp(`<${tag}[^>]*/>`, 'g')) || []).length
    const close = (s.match(new RegExp(`</${tag}>`, 'g')) || []).length
    if (open - selfClose !== close) {
      err(`${rel(f)} 的 <${tag}> 标签不闭合：开 ${open} 自闭 ${selfClose} 闭 ${close}`)
    }
  }
}

// ---------- 6. WXSS 变量 ----------

const appWxss = fs.readFileSync(path.join(MP, 'app.wxss'), 'utf8')
const definedVars = new Set()
{
  const re = /(--[\w-]+)\s*:/g
  let m
  while ((m = re.exec(appWxss)) !== null) definedVars.add(m[1])
}
for (const f of allFiles.filter((x) => x.endsWith('.wxss'))) {
  const s = fs.readFileSync(f, 'utf8')
  const re = /var\((--[\w-]+)/g
  let m
  while ((m = re.exec(s)) !== null) {
    if (!definedVars.has(m[1])) {
      err(`${rel(f)} 使用了未定义的 CSS 变量：${m[1]}`)
    }
  }
}

// ---------- 7. 体积 ----------

function dirSize(d) {
  let t = 0
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    t += e.isDirectory() ? dirSize(p) : fs.statSync(p).size
  }
  return t
}

const subRoots = (appJson.subpackages || []).map((s) => path.join(MP, s.root))
let subTotal = 0
for (const r of subRoots) {
  if (!fs.existsSync(r)) continue
  const sz = dirSize(r)
  subTotal += sz
  if (sz > 2 * 1024 * 1024) err(`分包 ${rel(r)} 超过 2MB：${(sz / 1024 / 1024).toFixed(2)}MB`)
}
const mainSize = dirSize(MP) - subTotal
if (mainSize > 2 * 1024 * 1024) err(`主包超过 2MB：${(mainSize / 1024 / 1024).toFixed(2)}MB`)
if (mainSize + subTotal > 20 * 1024 * 1024) err('总包超过 20MB')

// ---------- 输出 ----------

console.log('简厨 · 静态校验')
console.log(`  页面 ${pagePaths.length} 个，WXML ${wxmlFiles.length} 个，文件 ${allFiles.length} 个`)
console.log(`  主包 ${(mainSize / 1024 / 1024).toFixed(2)} MB / 2 MB`)
console.log(`  分包 ${(subTotal / 1024 / 1024).toFixed(2)} MB / 2 MB`)
console.log('')

if (warnings.length) {
  console.log(`⚠ ${warnings.length} 条提示：`)
  warnings.slice(0, 20).forEach((w) => console.log('   ' + w))
  if (warnings.length > 20) console.log(`   …… 另有 ${warnings.length - 20} 条`)
  console.log('')
}

if (errors.length) {
  console.log(`✗ ${errors.length} 个错误：`)
  errors.forEach((e) => console.log('   ' + e))
  process.exit(1)
} else {
  console.log('✓ 校验通过')
}

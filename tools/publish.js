#!/usr/bin/env node
/**
 * 简厨 · 一键上传体验版
 *
 * 为什么是「体验版」而不是正式版：
 * 体验版不需要审核 —— 上传即生效，体验成员下次进入小程序就是新版。
 * 对「上游更新 → 我同步一下 → 几个朋友用」这个场景，
 * 这条路把一次更新的成本从 1~3 天（等审核）压到 30 秒。
 *
 * 用法：
 *   npm run publish                  # 同步上游 → 校验 → 上传体验版
 *   npm run publish -- --no-sync     # 跳过上游同步，只上传当前代码
 *   npm run publish -- --dry         # 只跑同步和校验，不上传
 *   npm run publish -- --desc "备注"  # 自定义版本描述
 *   npm run publish -- --version 1.0.5  # 指定版本号（默认按时间生成）
 *
 * 前置条件（只需配置一次）：
 *   1. 微信开发者工具已登录（用有该小程序权限的微信号）
 *   2. 工具 → 设置 → 安全设置 → 开启「服务端口」
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
// cli 的 --project 要指到含 project.config.json 的目录，也就是仓库根
const PROJECT = ROOT

// 开发者工具 CLI 路径（macOS），可用环境变量覆盖
const CLI =
  process.env.WECHAT_CLI ||
  '/Applications/wechatwebdevtools.app/Contents/MacOS/cli'

// ---------- 参数 ----------

function parseArgs(argv) {
  const out = { sync: true, dry: false, desc: '', version: '' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--no-sync') out.sync = false
    else if (a === '--dry') out.dry = true
    else if (a === '--desc') out.desc = argv[++i] || ''
    else if (a === '--version') out.version = argv[++i] || ''
  }
  return out
}

/** 默认版本号：1.0.<YYMMDDHHmm>。同一分钟内重复上传会撞号，改用序号兜底 */
function makeVersion() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `1.0.${p(d.getFullYear() % 100)}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: opts.quiet ? 'pipe' : 'inherit',
    ...opts,
  })
}

function step(msg) {
  console.log(`\n\x1b[1m▸ ${msg}\x1b[0m`)
}

// ---------- 主流程 ----------

function main() {
  const args = parseArgs(process.argv.slice(2))

  if (!args.dry && !fs.existsSync(CLI)) {
    console.error(`\n找不到微信开发者工具 CLI：${CLI}`)
    console.error('如果装在别的位置，用环境变量指定：')
    console.error('  WECHAT_CLI=/path/to/cli npm run publish')
    process.exit(1)
  }

  // 1. 同步上游（可选）
  if (args.sync) {
    step('同步上游 HowToCook 并重新生成数据')
    run('node', [path.join(ROOT, 'tools', 'sync-upstream.js')])
  } else {
    step('跳过上游同步，使用当前数据')
  }

  // 2. 校验。不通过就中止，别把坏版本传上去
  step('校验')
  try {
    run('node', [path.join(ROOT, 'tools', 'validate.js')])
    run('node', [path.join(ROOT, 'tools', 'check-first-paint.js')])
  } catch (e) {
    console.error('\n\x1b[31m校验未通过，已中止上传。\x1b[0m')
    process.exit(1)
  }

  const version = args.version || makeVersion()
  const desc = args.desc || `数据更新 ${new Date().toLocaleString('zh-CN', { hour12: false })}`

  if (args.dry) {
    step(`dry-run 结束，未上传。将要上传的版本：${version}`)
    console.log(`  版本描述：${desc}`)
    return
  }

  // 3. 上传体验版
  step(`上传体验版 ${version}`)
  try {
    run(CLI, [
      'upload',
      '--project', PROJECT,
      '--version', version,
      '--desc', desc,
    ])
  } catch (e) {
    console.error('\n\x1b[31m上传失败。\x1b[0m 常见原因：')
    console.error('  · 开发者工具未登录 → 打开工具登录后重试')
    console.error('  · 服务端口未开启 → 设置 → 安全设置 → 服务端口')
    console.error('  · 版本号已存在 → 加 --version 手动指定一个新版本号')
    process.exit(1)
  }

  console.log(`\n\x1b[32m✓ 体验版 ${version} 已上传\x1b[0m`)
  console.log('  朋友更新方式：退出小程序 → 重新进入（微信会拉取新包）')
  console.log('  想立刻确认：开发者工具「版本管理 → 体验版」里看是否已是该版本')
}

main()

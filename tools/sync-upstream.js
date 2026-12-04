#!/usr/bin/env node
/**
 * 简厨 · 上游数据同步脚本
 *
 * 一条命令完成「拉取 HowToCook 最新数据 → 重新生成小程序数据与图片」。
 *
 * 用法：
 *   node tools/sync-upstream.js                    # 默认克隆到 .cache/HowToCook
 *   node tools/sync-upstream.js --dir /path/to/repo # 用已有的本地仓库
 *   node tools/sync-upstream.js --check            # 只看上游有没有更新，不写入
 *
 * 行为：
 *   - 仓库不存在 → 浅克隆
 *   - 仓库已存在 → git fetch + 重置到远端最新（丢弃本地改动）
 *   - 然后调用 build-data.js 重新生成
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const DEFAULT_DIR = path.join(ROOT, '.cache', 'HowToCook')
const UPSTREAM = 'https://github.com/Anduin2017/HowToCook.git'

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: opts.stdio || 'pipe', ...opts })
}

function parseArgs(argv) {
  const out = { dir: DEFAULT_DIR, check: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') out.dir = path.resolve(argv[++i])
    else if (argv[i] === '--check') out.check = true
  }
  return out
}

function main() {
  const { dir, check } = parseArgs(process.argv.slice(2))

  // ---- 1. 准备仓库 ----
  if (!fs.existsSync(path.join(dir, '.git'))) {
    console.log(`克隆上游仓库到 ${path.relative(ROOT, dir)} ……`)
    fs.mkdirSync(path.dirname(dir), { recursive: true })
    run('git', ['clone', '--depth', '1', UPSTREAM, dir], { stdio: 'inherit' })
  } else {
    console.log('拉取上游更新 ……')
    const before = run('git', ['-C', dir, 'rev-parse', 'HEAD']).trim()
    run('git', ['-C', dir, 'fetch', '--depth', '1', 'origin', 'master'], { stdio: 'inherit' })
    run('git', ['-C', dir, 'reset', '--hard', 'origin/master'], { stdio: 'inherit' })
    const after = run('git', ['-C', dir, 'rev-parse', 'HEAD']).trim()

    if (before === after) {
      console.log(`上游无更新（${after.slice(0, 8)}）`)
      if (check) return
    } else {
      console.log(`上游已更新：${before.slice(0, 8)} → ${after.slice(0, 8)}`)
      // 列出变更的菜谱文件，方便写 commit message
      try {
        const changed = run('git', ['-C', dir, 'diff', '--name-only', before, after, '--', 'dishes'])
          .split('\n').filter(Boolean)
        if (changed.length) {
          console.log(`  变更文件 ${changed.length} 个：`)
          changed.slice(0, 15).forEach((f) => console.log('    ' + f))
          if (changed.length > 15) console.log(`    …… 另有 ${changed.length - 15} 个`)
        }
      } catch (e) { /* 浅克隆可能拿不到 diff，忽略 */ }
    }
  }

  if (check) {
    console.log('（--check 模式，未重新生成数据）')
    return
  }

  // ---- 2. 重新生成 ----
  console.log('')
  run('node', [path.join(__dirname, 'build-data.js')], {
    stdio: 'inherit',
    env: { ...process.env, HOWTOCOOK_DIR: dir },
  })

  // ---- 3. 提示下一步 ----
  console.log('')
  console.log('下一步：')
  console.log('  node tools/validate.js     # 校验数据与包体积')
  console.log('  git diff --stat            # 看看数据变化')
  console.log('  git add -A && git commit   # 提交到 dev 分支')
}

main()

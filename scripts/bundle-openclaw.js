/**
 * 打包 OpenClaw 完整离线包（含 node_modules）
 * 用法: node scripts/bundle-openclaw.js
 * 产物: scripts/openclaw-bundle.tgz  →  上传到 CDN: /openclaw/latest.tgz
 */
const { execSync } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')
const tar = require('tar')

const SCRIPTS_DIR = __dirname
const WORK_DIR = path.join(os.tmpdir(), 'oc-bundle')
const OUTPUT = path.join(SCRIPTS_DIR, 'openclaw-bundle.tgz')

function run(cmd, opts = {}) {
  console.log(`> ${cmd}`)
  execSync(cmd, { stdio: 'inherit', ...opts })
}

async function main() {
  try {
    // 1. 准备临时目录
    console.log('\n=== 1/4 准备临时目录 ===')
    if (fs.existsSync(WORK_DIR)) fs.rmSync(WORK_DIR, { recursive: true, force: true })
    fs.mkdirSync(WORK_DIR, { recursive: true })

    // 写一个最小 package.json，以 openclaw 为依赖
    fs.writeFileSync(path.join(WORK_DIR, 'package.json'), JSON.stringify({
      name: 'openclaw-bundle',
      private: true,
      dependencies: { openclaw: 'latest' }
    }, null, 2))

    // 2. 安装 openclaw + 所有生产依赖（扁平 node_modules）
    console.log('\n=== 2/4 安装 openclaw 及所有依赖 ===')
    run(`npm install --production --no-optional --registry=https://registry.npmmirror.com`, { cwd: WORK_DIR })

    // 读取版本号
    const pkgJson = JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'node_modules', 'openclaw', 'package.json'), 'utf-8'))
    console.log(`  版本: ${pkgJson.name}@${pkgJson.version}`)

    // 统计 node_modules 大小
    const nmSize = getDirSize(path.join(WORK_DIR, 'node_modules'))
    console.log(`  node_modules 大小: ${(nmSize / 1024 / 1024).toFixed(1)} MB`)

    // 3. 打包为 tgz（只打包 node_modules 目录）
    console.log('\n=== 3/4 打包完整离线包 ===')
    if (fs.existsSync(OUTPUT)) fs.unlinkSync(OUTPUT)
    await tar.create(
      { gzip: true, file: OUTPUT, cwd: WORK_DIR },
      ['node_modules']
    )

    const outSize = fs.statSync(OUTPUT).size
    console.log(`\n=== 4/4 完成 ===`)
    console.log(`✅ 产物: ${OUTPUT}`)
    console.log(`   大小: ${(outSize / 1024 / 1024).toFixed(1)} MB`)
    console.log(`\n📤 请上传到 CDN:  <你的CDN>/openclaw/latest.tgz`)
  } finally {
    // 清理临时目录
    try { fs.rmSync(WORK_DIR, { recursive: true, force: true }) } catch {}
  }
}

function getDirSize(dir) {
  let size = 0
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) size += getDirSize(p)
      else size += fs.statSync(p).size
    }
  } catch {}
  return size
}

main().catch(err => { console.error('❌ 失败:', err.message); process.exit(1) })

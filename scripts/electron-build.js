/**
 * electron-builder 封装脚本
 * 检查构建产物有效性，提供友好的错误提示
 */
const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const platform = process.argv[2] || 'win'
const projectDir = path.resolve(__dirname, '..')
const releaseDir = path.join(projectDir, 'release')
const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf-8'))

console.log(`\x1b[36m🔨 Building ${pkg.name} v${pkg.version} for ${platform}...\x1b[0m`)

try { fs.rmSync(releaseDir, { recursive: true, force: true }) } catch {}

let builderOk = true
try {
  execSync(`npx electron-builder --${platform}`, {
    stdio: 'inherit',
    cwd: projectDir,
  })
} catch {
  builderOk = false
}

// 检查安装包
const exts = /Setup\.exe$|\.dmg$|\.AppImage$|\.deb$/i
let found = false
try {
  const files = fs.readdirSync(releaseDir).filter(f => exts.test(f))
  for (const f of files) {
    const sizeMB = fs.statSync(path.join(releaseDir, f)).size / 1024 / 1024
    if (sizeMB > 10) {
      console.log(`\x1b[32m✔ 构建成功: ${f} (${sizeMB.toFixed(1)} MB)\x1b[0m`)
      found = true
    }
  }
} catch {}

if (found) process.exit(0)

if (!builderOk) {
  console.error('\x1b[31m✖ 构建失败\x1b[0m')
  console.error('\x1b[33m💡 如遇杀毒软件拦截，请暂时关闭 360 主动防御后重试\x1b[0m')
}
process.exit(found ? 0 : 1)

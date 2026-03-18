/**
 * electron-builder 封装脚本
 * 自动重试机制应对 360 主动防御文件锁定问题
 */
const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const platform = process.argv[2] || 'win'
const projectDir = path.resolve(__dirname, '..')
const releaseDir = path.join(projectDir, 'release')
const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf-8'))
const MAX_RETRIES = 3

console.log(`\x1b[36m🔨 Building for ${platform}...\x1b[0m`)

function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

function findInstaller() {
  try {
    const files = fs.readdirSync(releaseDir).filter(f => /Setup\.exe$|\.dmg$|\.AppImage$|\.deb$/i.test(f))
    for (const f of files) {
      const sizeMB = fs.statSync(path.join(releaseDir, f)).size / 1024 / 1024
      if (sizeMB > 10) return { name: f, sizeMB }
    }
  } catch {}
  return null
}

async function build() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 1) {
      console.log(`\x1b[33m⏳ 第 ${attempt} 次重试（等待 5 秒让杀毒软件释放文件锁）...\x1b[0m`)
      // 清理被锁的临时文件
      try {
        const uninstaller = path.join(releaseDir, '__uninstaller-nsis-microi-openclaw.exe')
        if (fs.existsSync(uninstaller)) fs.unlinkSync(uninstaller)
      } catch {}
      await sleep(5000)
    }

    try {
      execSync(`npx electron-builder --${platform}`, { stdio: 'inherit', cwd: projectDir })
    } catch {}

    const installer = findInstaller()
    if (installer) {
      console.log(`\x1b[32m✔ 构建成功: ${installer.name} (${installer.sizeMB.toFixed(1)} MB)\x1b[0m`)
      process.exit(0)
    }
  }

  console.error('\x1b[31m✖ 构建失败\x1b[0m')
  console.error('\x1b[33m💡 如遇杀毒软件拦截，请暂时关闭 360 主动防御后重试\x1b[0m')
  process.exit(1)
}

build()

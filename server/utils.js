/**
 * 工具模块 - 子进程执行、路径探测、下载解压等
 * 适配 Node.js 版 OpenClaw（原版 npm 安装）
 */
const { exec, spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')
const axios = require('axios')

// OpenClaw 工作区路径（~/.openclaw）
const OPENCLAW_HOME = path.join(os.homedir(), '.openclaw')

// 用户数据目录（Electron 打包后存放内置工具）
const USER_DATA_DIR = process.env.USER_DATA_DIR || path.resolve(__dirname, '..')

// 内置工具路径
const BUNDLED_NODE_DIR = path.join(USER_DATA_DIR, 'nodejs')
const BUNDLED_GIT_DIR = path.join(USER_DATA_DIR, 'git')
const BUNDLED_PYTHON_DIR = path.join(USER_DATA_DIR, 'python')
// CDN/npm 下载后安装的 OpenClaw CLI 目录（不再内置于 exe）
const BUNDLED_OPENCLAW_DIR = path.join(USER_DATA_DIR, 'openclaw')
// 内置 Chromium 便携版目录
const BUNDLED_CHROMIUM_DIR = path.join(USER_DATA_DIR, 'chromium')

function getUserDataDir() { return USER_DATA_DIR }
function getOpenClawHome() { return OPENCLAW_HOME }

/** 执行命令并返回 Promise */
function execAsync(command, options = {}) {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 60000, maxBuffer: 10 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject({ error, stdout: (stdout || '').toString(), stderr: (stderr || '').toString() })
      else resolve({ stdout: (stdout || '').toString().trim(), stderr: (stderr || '').toString().trim() })
    })
  })
}

/** 检测命令是否存在 */
async function commandExists(cmd) {
  try {
    const check = os.platform() === 'win32' ? `where "${cmd}"` : `which "${cmd}"`
    await execAsync(check)
    return true
  } catch { return false }
}

/** 获取内置 Node.js 路径 */
function getBundledNodePath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_NODE_DIR, 'node.exe')
    : path.join(BUNDLED_NODE_DIR, 'bin', 'node')
  return fs.existsSync(p) ? p : null
}

/** 获取内置 npm 路径 */
function getBundledNpmPath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_NODE_DIR, 'npm.cmd')
    : path.join(BUNDLED_NODE_DIR, 'bin', 'npm')
  return fs.existsSync(p) ? p : null
}

/** 获取内置 npx 路径 */
function getBundledNpxPath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_NODE_DIR, 'npx.cmd')
    : path.join(BUNDLED_NODE_DIR, 'bin', 'npx')
  return fs.existsSync(p) ? p : null
}

/** 获取内置 Git 路径 */
function getBundledGitPath() {
  if (os.platform() === 'win32') {
    const p = path.join(BUNDLED_GIT_DIR, 'cmd', 'git.exe')
    return fs.existsSync(p) ? p : null
  } else {
    const p = path.join(BUNDLED_GIT_DIR, 'bin', 'git')
    return fs.existsSync(p) ? p : null
  }
}

/** 获取 Node.js 路径（内置 → 系统） */
async function getNodePath() {
  const bundled = getBundledNodePath()
  if (bundled) return bundled
  if (await commandExists('node')) return 'node'
  return null
}

/** 获取 npm 路径 */
async function getNpmPath() {
  const bundled = getBundledNpmPath()
  if (bundled) return bundled
  if (await commandExists('npm')) return 'npm'
  return null
}

/** 获取 npx 路径 */
async function getNpxPath() {
  const bundled = getBundledNpxPath()
  if (bundled) return bundled
  if (await commandExists('npx')) return 'npx'
  return null
}

/** 获取内置 Python 路径 */
function getBundledPythonPath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_PYTHON_DIR, 'python.exe')
    : path.join(BUNDLED_PYTHON_DIR, 'bin', 'python3')
  return fs.existsSync(p) ? p : null
}

/** 获取内置 Chromium 可执行文件路径 */
function getBundledChromiumPath() {
  if (os.platform() === 'win32') {
    const p = path.join(BUNDLED_CHROMIUM_DIR, 'chrome.exe')
    return fs.existsSync(p) ? p : null
  } else if (os.platform() === 'darwin') {
    const p = path.join(BUNDLED_CHROMIUM_DIR, 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
    return fs.existsSync(p) ? p : null
  } else {
    const p = path.join(BUNDLED_CHROMIUM_DIR, 'chrome')
    return fs.existsSync(p) ? p : null
  }
}

/** 获取 Chromium/Chrome 路径（内置 → 系统） */
async function getChromiumPath() {
  const bundled = getBundledChromiumPath()
  if (bundled) return bundled
  // Windows: 常见 Chrome/Edge 路径
  if (os.platform() === 'win32') {
    const candidates = [
      path.join(process.env['PROGRAMFILES'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['LOCALAPPDATA'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || '', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]
    for (const c of candidates) { if (fs.existsSync(c)) return c }
  } else if (os.platform() === 'darwin') {
    const candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ]
    for (const c of candidates) { if (fs.existsSync(c)) return c }
  } else {
    if (await commandExists('google-chrome')) return 'google-chrome'
    if (await commandExists('chromium-browser')) return 'chromium-browser'
    if (await commandExists('chromium')) return 'chromium'
  }
  return null
}

/** 获取 Git 路径 */
async function getGitPath() {
  const bundled = getBundledGitPath()
  if (bundled) return bundled
  if (await commandExists('git')) return 'git'
  return null
}

/** 获取 Python 路径（内置 → 系统） */
async function getPythonPath() {
  const bundled = getBundledPythonPath()
  if (bundled) return bundled
  if (os.platform() === 'win32') {
    // Windows 上 python3 命令不一定存在，优先检测 python
    if (await commandExists('python')) return 'python'
    if (await commandExists('python3')) return 'python3'
  } else {
    // macOS / Linux 优先检测 python3
    if (await commandExists('python3')) return 'python3'
    if (await commandExists('python')) return 'python'
  }
  return null
}

/** 检测 Python 版本是否 ≥3.10 */
async function checkPythonVersion(pythonPath) {
  try {
    const { stdout } = await execAsync(`"${pythonPath}" --version`)
    const ver = stdout.replace('Python ', '').trim()
    const parts = ver.split('.')
    const major = parseInt(parts[0], 10)
    const minor = parseInt(parts[1], 10)
    return { version: ver, major, minor, ok: major === 3 && minor >= 10 }
  } catch { return { version: '', major: 0, minor: 0, ok: false } }
}

/** 检测 Node.js 版本是否 ≥22.16.0（openclaw 要求） */
async function checkNodeVersion(nodePath) {
  try {
    const { stdout } = await execAsync(`"${nodePath}" --version`)
    const ver = stdout.replace('v', '').trim()
    const parts = ver.split('.').map(Number)
    const ok = parts[0] > 22 || (parts[0] === 22 && parts[1] >= 16)
    return { version: ver, major: parts[0], ok }
  } catch { return { version: '', major: 0, ok: false } }
}

/** 从某个 node_modules/openclaw 目录中找到 bin 入口 */
function _findCliInPkgDir(pkgDir) {
  try {
    const pkgPath = path.join(pkgDir, 'package.json')
    if (!fs.existsSync(pkgPath)) return null
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    const binEntry = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin?.openclaw || Object.values(pkg.bin || {})[0])
    if (binEntry) {
      const cliPath = path.resolve(pkgDir, binEntry)
      if (fs.existsSync(cliPath)) return cliPath
    }
  } catch { /* ignore */ }
  return null
}

/** 获取内置 (bundled) OpenClaw CLI 入口脚本路径 */
function getBundledOpenClawCliPath() {
  // 0. 优先检查 CDN/npm 下载到 BUNDLED_OPENCLAW_DIR 的版本
  const downloadedPkgDir = path.join(BUNDLED_OPENCLAW_DIR, 'node_modules', 'openclaw')
  const downloaded = _findCliInPkgDir(downloadedPkgDir)
  if (downloaded) return downloaded

  // 1. require.resolve（开发环境 / 老版本打包残留）
  try {
    let pkgPath = require.resolve('openclaw/package.json')
    if (pkgPath.includes('app.asar') && !pkgPath.includes('app.asar.unpacked')) {
      pkgPath = pkgPath.replace('app.asar', 'app.asar.unpacked')
    }
    const cli = _findCliInPkgDir(path.dirname(pkgPath))
    if (cli) return cli
  } catch { /* openclaw not bundled */ }

  // 2. 兼容打包后 appRoot/node_modules/openclaw
  try {
    const appRoot = process.env.APP_ROOT || process.resourcesPath || path.resolve(__dirname, '..')
    const cli2 = _findCliInPkgDir(path.join(appRoot, 'node_modules', 'openclaw'))
    if (cli2) return cli2
  } catch { /* ignore */ }

  return null
}

/** 从 package.json 读取 openclaw 版本（纯文件操作，不 spawn 进程） */
function readOpenClawVersion(pkgJsonPath) {
  try {
    if (!fs.existsSync(pkgJsonPath)) return null
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'))
    return pkg.version || null
  } catch { return null }
}

/** 检测 openclaw CLI 是否已安装（优先文件系统检测，避免 spawn 子进程） */
async function checkOpenClawInstalled() {
  // 0. 检查项目内置 (bundled) 的 openclaw
  const bundledCli = getBundledOpenClawCliPath()
  if (bundledCli) {
    // 直接从 package.json 读版本，不 spawn 进程
    const dir = path.dirname(bundledCli)
    const pkgPath = path.join(dir, 'package.json')
    const altPkg = path.resolve(dir, '..', 'package.json')
    const ver = readOpenClawVersion(pkgPath) || readOpenClawVersion(altPkg)
    if (ver) return { installed: true, version: ver, bundled: true }
  }

  // 1. 检查内置 Node.js 的全局 node_modules
  const bundledNpm = getBundledNpmPath()
  if (bundledNpm) {
    try {
      // npm root -g 返回全局 node_modules 路径
      const { stdout } = await execAsync(`"${bundledNpm}" root -g`, { timeout: 5000 })
      const globalModules = stdout.trim()
      const ver = readOpenClawVersion(path.join(globalModules, 'openclaw', 'package.json'))
      if (ver) return { installed: true, version: ver }
    } catch { /* continue */ }
  }

  // 2. 系统 PATH 上的 openclaw 命令
  if (await commandExists('openclaw')) {
    try {
      const { stdout } = await execAsync('openclaw --version', { timeout: 5000 })
      if (stdout && stdout.trim()) return { installed: true, version: stdout.trim() }
    } catch { /* continue */ }
  }

  // 3. 检查系统 npm 全局 node_modules
  if (await commandExists('npm')) {
    try {
      const { stdout } = await execAsync('npm root -g', { timeout: 5000 })
      const globalModules = stdout.trim()
      const ver = readOpenClawVersion(path.join(globalModules, 'openclaw', 'package.json'))
      if (ver) return { installed: true, version: ver }
    } catch { /* ignore */ }
  }

  return { installed: false, version: '' }
}

/** 获取版本号 */
async function getVersion(cmd, args = ['--version']) {
  try {
    const { stdout } = await execAsync(`"${cmd}" ${args.join(' ')}`)
    return stdout.split('\n')[0]
  } catch { return null }
}

/** 下载文件（支持重定向，回调包含进度、速度、已下载大小） */
async function downloadFile(url, destPath, onProgress) {
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'stream',
    timeout: 600000,
    maxRedirects: 5
  })
  const totalLength = parseInt(response.headers['content-length'] || '0', 10)
  let downloaded = 0
  let lastTime = Date.now()
  let lastBytes = 0
  const writer = fs.createWriteStream(destPath)

  response.data.on('data', (chunk) => {
    downloaded += chunk.length
    const now = Date.now()
    const elapsed = (now - lastTime) / 1000
    if (onProgress && totalLength && elapsed >= 0.5) {
      const speed = (downloaded - lastBytes) / elapsed
      const pct = Math.round(downloaded / totalLength * 100)
      const speedStr = speed >= 1048576
        ? (speed / 1048576).toFixed(1) + ' MB/s'
        : (speed / 1024).toFixed(0) + ' KB/s'
      const dlStr = (downloaded / 1048576).toFixed(1)
      const totalStr = (totalLength / 1048576).toFixed(1)
      onProgress(pct, speedStr, dlStr, totalStr)
      lastTime = now
      lastBytes = downloaded
    }
  })

  response.data.pipe(writer)
  return new Promise((resolve, reject) => {
    writer.on('finish', () => writer.close(resolve))
    writer.on('error', (err) => {
      try { fs.unlinkSync(destPath) } catch {}
      reject(err)
    })
  })
}

/** 解压 ZIP */
async function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true })
  if (os.platform() === 'win32') {
    await execAsync(
      `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${destDir}' -Force"`,
      { timeout: 120000 }
    )
  } else {
    await execAsync(`unzip -o "${zipPath}" -d "${destDir}"`, { timeout: 120000 })
  }
}

module.exports = {
  getUserDataDir,
  getOpenClawHome,
  execAsync,
  commandExists,
  getNodePath,
  getNpmPath,
  getNpxPath,
  getGitPath,
  getPythonPath,
  getBundledNodePath,
  getBundledNpmPath,
  getBundledNpxPath,
  getBundledGitPath,
  getBundledPythonPath,
  checkNodeVersion,
  checkPythonVersion,
  checkOpenClawInstalled,
  getBundledOpenClawCliPath,
  getVersion,
  downloadFile,
  extractZip,
  USER_DATA_DIR,
  OPENCLAW_HOME,
  BUNDLED_NODE_DIR,
  BUNDLED_GIT_DIR,
  BUNDLED_PYTHON_DIR,
  BUNDLED_OPENCLAW_DIR,
  BUNDLED_CHROMIUM_DIR,
  getBundledChromiumPath,
  getChromiumPath
}

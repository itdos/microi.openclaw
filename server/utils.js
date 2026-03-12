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
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_GIT_DIR, 'cmd', 'git.exe')
    : null
  return p && fs.existsSync(p) ? p : null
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

/** 获取 Git 路径 */
async function getGitPath() {
  const bundled = getBundledGitPath()
  if (bundled) return bundled
  if (await commandExists('git')) return 'git'
  return null
}

/** 检测 Node.js 版本是否 ≥22 */
async function checkNodeVersion(nodePath) {
  try {
    const { stdout } = await execAsync(`"${nodePath}" --version`)
    const ver = stdout.replace('v', '').trim()
    const major = parseInt(ver.split('.')[0], 10)
    return { version: ver, major, ok: major >= 22 }
  } catch { return { version: '', major: 0, ok: false } }
}

/** 获取内置 (bundled) OpenClaw CLI 入口脚本路径 */
function getBundledOpenClawCliPath() {
  try {
    let pkgPath = require.resolve('openclaw/package.json')
    // Electron asar 解包路径
    if (pkgPath.includes('app.asar') && !pkgPath.includes('app.asar.unpacked')) {
      pkgPath = pkgPath.replace('app.asar', 'app.asar.unpacked')
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    const binEntry = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin?.openclaw || Object.values(pkg.bin || {})[0])
    if (binEntry) {
      const cliPath = path.resolve(path.dirname(pkgPath), binEntry)
      if (fs.existsSync(cliPath)) return cliPath
    }
  } catch { /* openclaw not bundled */ }
  return null
}

/** 检测 openclaw CLI 是否已安装 */
async function checkOpenClawInstalled() {
  // 0. 检查项目内置 (bundled) 的 openclaw
  const bundledCli = getBundledOpenClawCliPath()
  if (bundledCli) {
    try {
      const nodePath = await getNodePath()
      if (nodePath) {
        const { stdout } = await execAsync(`"${nodePath}" "${bundledCli}" --version`, { timeout: 10000 })
        if (stdout && stdout.trim()) return { installed: true, version: stdout.trim(), bundled: true }
      }
    } catch { /* fallthrough */ }
  }
  // 优先检查内置 Node.js 下的全局模块
  const bundledNpx = getBundledNpxPath()
  if (bundledNpx) {
    try {
      const { stdout } = await execAsync(`"${bundledNpx}" openclaw --version`, { timeout: 15000 })
      if (stdout && stdout.trim()) return { installed: true, version: stdout.trim() }
    } catch { /* try system */ }
  }
  // 系统 npx
  try {
    const { stdout } = await execAsync('npx openclaw --version', { timeout: 15000 })
    if (stdout && stdout.trim()) return { installed: true, version: stdout.trim() }
  } catch {}
  return { installed: false, version: '' }
}

/** 获取版本号 */
async function getVersion(cmd, args = ['--version']) {
  try {
    const { stdout } = await execAsync(`"${cmd}" ${args.join(' ')}`)
    return stdout.split('\n')[0]
  } catch { return null }
}

/** 下载文件（支持重定向） */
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
  const writer = fs.createWriteStream(destPath)

  response.data.on('data', (chunk) => {
    downloaded += chunk.length
    if (onProgress && totalLength) {
      onProgress(Math.round(downloaded / totalLength * 100))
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
  getBundledNodePath,
  getBundledNpmPath,
  getBundledNpxPath,
  getBundledGitPath,
  checkNodeVersion,
  checkOpenClawInstalled,
  getBundledOpenClawCliPath,
  getVersion,
  downloadFile,
  extractZip,
  USER_DATA_DIR,
  OPENCLAW_HOME,
  BUNDLED_NODE_DIR,
  BUNDLED_GIT_DIR
}

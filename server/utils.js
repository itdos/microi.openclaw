/**
 * 工具模块 - 子进程执行、路径探测、下载解压等
 */
const { exec, spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')
const axios = require('axios')

// OpenClaw 项目路径
const OPENCLAW_DIR = process.env.OPENCLAW_DIR || path.resolve(__dirname, '..', 'OpenClaw')

// 用户数据目录（Electron 打包后存放内置工具）
const USER_DATA_DIR = process.env.USER_DATA_DIR || path.resolve(__dirname, '..')

// 内置工具路径
const BUNDLED_PYTHON_DIR = path.join(USER_DATA_DIR, 'python')
const BUNDLED_GIT_DIR = path.join(USER_DATA_DIR, 'git')

function getOpenClawDir() { return OPENCLAW_DIR }
function getUserDataDir() { return USER_DATA_DIR }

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

/** 获取内置 Python 路径 */
function getBundledPythonPath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_PYTHON_DIR, 'python.exe')
    : path.join(BUNDLED_PYTHON_DIR, 'bin', 'python3')
  return fs.existsSync(p) ? p : null
}

/** 获取内置 Git 路径 */
function getBundledGitPath() {
  const p = os.platform() === 'win32'
    ? path.join(BUNDLED_GIT_DIR, 'cmd', 'git.exe')
    : null
  return p && fs.existsSync(p) ? p : null
}

/** 获取 Python 路径 */
async function getPythonPath() {
  // 1. OpenClaw venv
  const venvPython = os.platform() === 'win32'
    ? path.join(OPENCLAW_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(OPENCLAW_DIR, '.venv', 'bin', 'python')
  if (fs.existsSync(venvPython)) return venvPython

  // 2. 内置 Python（自动安装到 userData）
  const bundled = getBundledPythonPath()
  if (bundled) return bundled

  // 3. 系统 Python
  for (const cmd of ['python3', 'python']) {
    if (await commandExists(cmd)) return cmd
  }
  return null
}

/** 获取 pip 路径 */
async function getPipPath() {
  // venv pip
  const venvPip = os.platform() === 'win32'
    ? path.join(OPENCLAW_DIR, '.venv', 'Scripts', 'pip.exe')
    : path.join(OPENCLAW_DIR, '.venv', 'bin', 'pip')
  if (fs.existsSync(venvPip)) return venvPip

  // 内置 Python 的 pip
  const bundledPip = os.platform() === 'win32'
    ? path.join(BUNDLED_PYTHON_DIR, 'Scripts', 'pip.exe')
    : path.join(BUNDLED_PYTHON_DIR, 'bin', 'pip3')
  if (fs.existsSync(bundledPip)) return bundledPip

  // 系统 pip
  for (const cmd of ['pip3', 'pip']) {
    if (await commandExists(cmd)) return cmd
  }

  // python -m pip 回退
  const pythonPath = await getPythonPath()
  if (pythonPath) {
    try {
      await execAsync(`"${pythonPath}" -m pip --version`)
      return `"${pythonPath}" -m pip`
    } catch {}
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

/** 解压 ZIP（使用系统工具，无需额外依赖） */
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
  getOpenClawDir,
  getUserDataDir,
  execAsync,
  commandExists,
  getPythonPath,
  getPipPath,
  getGitPath,
  getVersion,
  downloadFile,
  extractZip,
  getBundledPythonPath,
  getBundledGitPath,
  OPENCLAW_DIR,
  USER_DATA_DIR,
  BUNDLED_PYTHON_DIR,
  BUNDLED_GIT_DIR
}

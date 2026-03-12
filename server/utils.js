/**
 * 工具模块 - 子进程执行、路径探测等
 */
const { exec, spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')

// OpenClaw 项目路径
// Electron 打包模式: 从环境变量读取（存放在用户数据目录）
// 开发模式: microi.openclaw/OpenClaw
const OPENCLAW_DIR = process.env.OPENCLAW_DIR || path.resolve(__dirname, '..', 'OpenClaw')

function getOpenClawDir() {
  return OPENCLAW_DIR
}

/** 执行命令并返回 Promise */
function execAsync(command, options = {}) {
  return new Promise((resolve, reject) => {
    exec(command, { timeout: 60000, maxBuffer: 10 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) reject({ error, stdout, stderr })
      else resolve({ stdout: stdout.trim(), stderr: stderr.trim() })
    })
  })
}

/** 检测命令是否存在 */
async function commandExists(cmd) {
  try {
    const check = os.platform() === 'win32' ? `where ${cmd}` : `which ${cmd}`
    await execAsync(check)
    return true
  } catch { return false }
}

/** 获取Python路径 */
async function getPythonPath() {
  // 优先使用OpenClaw目录下的虚拟环境
  const venvPython = os.platform() === 'win32'
    ? path.join(OPENCLAW_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(OPENCLAW_DIR, '.venv', 'bin', 'python')
  if (fs.existsSync(venvPython)) return venvPython

  // 尝试系统 Python
  for (const cmd of ['python3', 'python']) {
    if (await commandExists(cmd)) return cmd
  }
  return null
}

/** 获取pip路径 */
async function getPipPath() {
  const venvPip = os.platform() === 'win32'
    ? path.join(OPENCLAW_DIR, '.venv', 'Scripts', 'pip.exe')
    : path.join(OPENCLAW_DIR, '.venv', 'bin', 'pip')
  if (fs.existsSync(venvPip)) return venvPip

  for (const cmd of ['pip3', 'pip']) {
    if (await commandExists(cmd)) return cmd
  }

  // 回退: 通过 python -m pip 检测（Windows 上最常见）
  const pythonPath = await getPythonPath()
  if (pythonPath) {
    try {
      await execAsync(`${pythonPath} -m pip --version`)
      return `${pythonPath} -m pip`
    } catch {}
  }
  return null
}

/** 获取版本号 */
async function getVersion(cmd, args = ['--version']) {
  try {
    const { stdout } = await execAsync(`${cmd} ${args.join(' ')}`)
    return stdout.split('\n')[0]
  } catch { return null }
}

module.exports = {
  getOpenClawDir,
  execAsync,
  commandExists,
  getPythonPath,
  getPipPath,
  getVersion,
  OPENCLAW_DIR
}

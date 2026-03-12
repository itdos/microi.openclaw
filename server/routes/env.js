/**
 * 环境检测与安装路由
 */
const express = require('express')
const router = express.Router()
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execAsync, commandExists, getPythonPath, getPipPath, getVersion, OPENCLAW_DIR } = require('../utils')

// GET /api/env/check - 检测所有环境
router.get('/check', async (req, res) => {
  const result = {}

  // Python
  const pythonPath = await getPythonPath()
  if (pythonPath) {
    const ver = await getVersion(pythonPath)
    result.python = { installed: true, version: ver, path: pythonPath }
  } else {
    result.python = { installed: false }
  }

  // pip
  const pipPath = await getPipPath()
  if (pipPath) {
    const ver = await getVersion(pipPath)
    result.pip = { installed: true, version: ver }
  } else {
    result.pip = { installed: false }
  }

  // Playwright
  try {
    const py = pythonPath || 'python'
    const { stdout } = await execAsync(`${py} -c "import playwright; print(playwright.__version__)"`)
    result.playwright = { installed: true, version: stdout }
  } catch {
    result.playwright = { installed: false }
  }

  // Chromium (Playwright 浏览器)
  if (result.playwright?.installed) {
    try {
      const py = pythonPath || 'python'
      await execAsync(`${py} -c "from playwright.sync_api import sync_playwright; b = sync_playwright().start(); br = b.chromium; b.stop(); print('ok')"`, { timeout: 15000 })
      result.chromium = { installed: true, version: 'Playwright bundled' }
    } catch {
      result.chromium = { installed: false }
    }
  } else {
    result.chromium = { installed: false }
  }

  // OpenClaw 依赖
  const reqFile = path.join(OPENCLAW_DIR, 'requirements.txt')
  if (fs.existsSync(reqFile) && pythonPath) {
    try {
      await execAsync(`${pythonPath} -c "import openai; import schedule; import loguru; import bs4; import yaml; print('ok')"`)
      result.openclaw_deps = { installed: true, version: '已安装' }
    } catch {
      result.openclaw_deps = { installed: false }
    }
  } else {
    result.openclaw_deps = { installed: false }
  }

  // Git
  if (await commandExists('git')) {
    const ver = await getVersion('git')
    result.git = { installed: true, version: ver }
  } else {
    result.git = { installed: false }
  }

  res.json(result)
})

// POST /api/env/install - 安装指定组件
router.post('/install', async (req, res) => {
  const { component } = req.body
  const pythonPath = await getPythonPath() || 'python'
  const pipPath = await getPipPath() || 'pip'

  try {
    let output = ''
    switch (component) {
      case 'python': {
        // Python 需要用户自行安装，给出指引
        return res.json({ success: false, message: '请手动安装 Python 3.10+: https://www.python.org/downloads/' })
      }
      case 'pip': {
        const { stdout } = await execAsync(`${pythonPath} -m ensurepip --upgrade`)
        output = stdout
        break
      }
      case 'playwright': {
        const { stdout } = await execAsync(`${pipPath} install playwright`, { cwd: OPENCLAW_DIR })
        output = stdout
        break
      }
      case 'chromium': {
        const { stdout } = await execAsync(`${pythonPath} -m playwright install chromium`, { cwd: OPENCLAW_DIR, timeout: 600000 })
        output = stdout
        break
      }
      case 'openclaw_deps': {
        const reqFile = path.join(OPENCLAW_DIR, 'requirements.txt')
        if (!fs.existsSync(reqFile)) return res.json({ success: false, message: 'requirements.txt 不存在' })
        const { stdout } = await execAsync(`${pipPath} install -r requirements.txt`, { cwd: OPENCLAW_DIR, timeout: 300000 })
        output = stdout
        break
      }
      case 'git': {
        return res.json({ success: false, message: '请手动安装 Git: https://git-scm.com/downloads' })
      }
      default:
        return res.json({ success: false, message: '未知组件: ' + component })
    }

    if (global.broadcastLog) global.broadcastLog(`[INFO] ${component} 安装完成`)
    res.json({ success: true, output, version: '' })
  } catch (err) {
    const msg = err.stderr || err.message || '安装失败'
    if (global.broadcastLog) global.broadcastLog(`[ERROR] ${component} 安装失败: ${msg}`)
    res.json({ success: false, message: msg, output: err.stdout || '' })
  }
})

module.exports = router

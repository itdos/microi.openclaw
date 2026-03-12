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

  /** 辅助: 提取错误信息 */
  function extractError(err) {
    return err.stderr || (err.error && err.error.message) || err.message || '安装失败'
  }

  /** 辅助: 运行 python -m pip ... */
  function pipExec(args, opts = {}) {
    return execAsync(`${pythonPath} -m pip ${args}`, { timeout: 300000, ...opts })
  }

  try {
    let output = ''
    switch (component) {
      case 'python': {
        return res.json({ success: false, message: '请手动安装 Python 3.10+: https://www.python.org/downloads/（Windows 安装时请勾选 Add Python to PATH）' })
      }

      case 'pip': {
        // 先检查 python -m pip 是否已可用
        try {
          const { stdout: ver } = await execAsync(`${pythonPath} -m pip --version`)
          output = `pip 已可用: ${ver}`
          break
        } catch {}

        // 尝试 ensurepip
        if (global.broadcastLog) global.broadcastLog('[INFO] 尝试 python -m ensurepip ...')
        try {
          await execAsync(`${pythonPath} -m ensurepip --upgrade`, { timeout: 60000 })
        } catch (e) {
          if (global.broadcastLog) global.broadcastLog(`[WARN] ensurepip 失败: ${extractError(e)}`)
        }

        // 验证
        try {
          const { stdout: ver } = await execAsync(`${pythonPath} -m pip --version`)
          output = ver
        } catch {
          return res.json({ success: false, message: 'pip 安装失败。请手动运行: python -m ensurepip --upgrade，或重新安装 Python（确保勾选 pip）' })
        }
        break
      }

      case 'playwright': {
        // 先确保 pip 可用
        try { await execAsync(`${pythonPath} -m pip --version`) } catch {
          return res.json({ success: false, message: '请先安装 pip（点击上方 pip 的安装按钮）' })
        }
        if (global.broadcastLog) global.broadcastLog('[INFO] pip install playwright ...')
        const { stdout } = await pipExec('install playwright')
        output = stdout
        // 验证
        try {
          const { stdout: ver } = await execAsync(`${pythonPath} -c "import playwright; print(playwright.__version__)"`, { timeout: 15000 })
          output += `\nPlaywright ${ver}`
        } catch {}
        break
      }

      case 'chromium': {
        // 先确保 playwright 已安装
        try { await execAsync(`${pythonPath} -c "import playwright"`, { timeout: 10000 }) } catch {
          return res.json({ success: false, message: '请先安装 Playwright（点击上方 Playwright 的安装按钮）' })
        }
        if (global.broadcastLog) global.broadcastLog('[INFO] playwright install chromium（可能需要几分钟）...')
        const { stdout } = await execAsync(`${pythonPath} -m playwright install chromium`, {
          cwd: OPENCLAW_DIR,
          timeout: 600000
        })
        output = stdout
        break
      }

      case 'openclaw_deps': {
        // 确保 OpenClaw 项目已存在，没有则自动克隆
        if (!fs.existsSync(OPENCLAW_DIR) || !fs.existsSync(path.join(OPENCLAW_DIR, 'main.py'))) {
          if (global.broadcastLog) global.broadcastLog('[INFO] OpenClaw 目录不存在，正在自动克隆...')
          try {
            await execAsync(`git clone https://github.com/miaoxworld/OpenClaw.git "${OPENCLAW_DIR}"`, { timeout: 120000 })
            if (global.broadcastLog) global.broadcastLog('[INFO] OpenClaw 克隆完成')
          } catch (cloneErr) {
            return res.json({ success: false, message: `OpenClaw 克隆失败: ${extractError(cloneErr)}\n请手动执行: git clone https://github.com/miaoxworld/OpenClaw.git "${OPENCLAW_DIR}"` })
          }
        }

        const reqFile = path.join(OPENCLAW_DIR, 'requirements.txt')
        if (!fs.existsSync(reqFile)) {
          return res.json({ success: false, message: `requirements.txt 不存在。请确认 ${OPENCLAW_DIR} 目录中包含完整的 OpenClaw 项目` })
        }

        // 先确保 pip 可用
        try { await execAsync(`${pythonPath} -m pip --version`) } catch {
          return res.json({ success: false, message: '请先安装 pip（点击上方 pip 的安装按钮）' })
        }

        if (global.broadcastLog) global.broadcastLog('[INFO] pip install -r requirements.txt ...')
        const { stdout } = await pipExec(`install -r requirements.txt`, { cwd: OPENCLAW_DIR })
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
    const msg = extractError(err)
    if (global.broadcastLog) global.broadcastLog(`[ERROR] ${component} 安装失败: ${msg}`)
    res.json({ success: false, message: msg, output: err.stdout || '' })
  }
})

module.exports = router

/**
 * 环境检测与安装路由
 * 支持自动下载安装 Python、Git（Windows 免管理员权限）
 */
const express = require('express')
const router = express.Router()
const path = require('path')
const fs = require('fs')
const os = require('os')
const {
  execAsync, commandExists, getPythonPath, getPipPath, getGitPath, getVersion,
  downloadFile, extractZip,
  OPENCLAW_DIR, USER_DATA_DIR, BUNDLED_PYTHON_DIR, BUNDLED_GIT_DIR
} = require('../utils')

// ─── 下载地址配置 ───
const PYTHON_VER = '3.11.9'
const PYTHON_EMBED_URL = `https://www.python.org/ftp/python/${PYTHON_VER}/python-${PYTHON_VER}-embed-amd64.zip`
const GET_PIP_URL = 'https://bootstrap.pypa.io/get-pip.py'
const MINGIT_VER = '2.44.0'
const MINGIT_URL = `https://github.com/git-for-windows/git/releases/download/v${MINGIT_VER}.windows.1/MinGit-${MINGIT_VER}-64-bit.zip`

function broadcast(msg) {
  if (global.broadcastLog) global.broadcastLog(msg)
}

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
  if (pythonPath) {
    try {
      const { stdout } = await execAsync(`"${pythonPath}" -c "import playwright; print(playwright.__version__)"`)
      result.playwright = { installed: true, version: stdout }
    } catch {
      result.playwright = { installed: false }
    }
  } else {
    result.playwright = { installed: false }
  }

  // Chromium
  if (result.playwright?.installed) {
    try {
      await execAsync(`"${pythonPath}" -c "from playwright.sync_api import sync_playwright; p=sync_playwright().start(); p.chromium; p.stop(); print('ok')"`, { timeout: 15000 })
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
      await execAsync(`"${pythonPath}" -c "import openai; import schedule; import loguru; import bs4; import yaml; print('ok')"`)
      result.openclaw_deps = { installed: true, version: '已安装' }
    } catch {
      result.openclaw_deps = { installed: false }
    }
  } else {
    result.openclaw_deps = { installed: false }
  }

  // Git
  const gitPath = await getGitPath()
  if (gitPath) {
    const ver = await getVersion(gitPath)
    result.git = { installed: true, version: ver }
  } else {
    result.git = { installed: false }
  }

  res.json(result)
})

// POST /api/env/install - 安装指定组件
router.post('/install', async (req, res) => {
  const { component } = req.body
  const pythonPath = await getPythonPath()

  function extractError(err) {
    return err.stderr || (err.error && err.error.message) || err.message || '安装失败'
  }

  function pipExec(args, opts = {}) {
    const py = pythonPath || 'python'
    return execAsync(`"${py}" -m pip ${args}`, { timeout: 300000, ...opts })
  }

  try {
    let output = ''

    switch (component) {

      // ────────── Python ──────────
      case 'python': {
        // 已有 Python 可用
        if (pythonPath) {
          return res.json({ success: true, output: 'Python 已安装: ' + pythonPath, version: '' })
        }

        if (os.platform() === 'win32') {
          // Windows: 自动下载嵌入式 Python
          const pythonExe = path.join(BUNDLED_PYTHON_DIR, 'python.exe')
          if (fs.existsSync(pythonExe)) {
            return res.json({ success: true, output: 'Python 已安装', version: '' })
          }

          broadcast(`[INFO] 正在下载 Python ${PYTHON_VER}（约12MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'python-embed.zip')
          try {
            await downloadFile(PYTHON_EMBED_URL, zipPath, (pct) => {
              broadcast(`[INFO] 下载 Python: ${pct}%`)
            })
          } catch (dlErr) {
            return res.json({ success: false, message: `Python 下载失败: ${dlErr.message}\n下载地址: ${PYTHON_EMBED_URL}` })
          }

          broadcast('[INFO] 正在解压 Python...')
          try {
            await extractZip(zipPath, BUNDLED_PYTHON_DIR)
          } catch (exErr) {
            return res.json({ success: false, message: `Python 解压失败: ${exErr.message || extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          // 修改 _pth 文件，启用 import site（pip 必需）
          const pthFiles = fs.readdirSync(BUNDLED_PYTHON_DIR).filter(f => f.endsWith('._pth'))
          for (const pthFile of pthFiles) {
            const pthPath = path.join(BUNDLED_PYTHON_DIR, pthFile)
            let content = fs.readFileSync(pthPath, 'utf8')
            content = content.replace(/^#\s*import site/m, 'import site')
            // 确保 Lib/site-packages 在路径中
            if (!content.includes('Lib\\site-packages') && !content.includes('Lib/site-packages')) {
              content = content.replace('import site', 'Lib/site-packages\nimport site')
            }
            fs.writeFileSync(pthPath, content)
          }

          // 安装 pip
          broadcast('[INFO] 正在安装 pip...')
          const getPipFile = path.join(USER_DATA_DIR, 'get-pip.py')
          try {
            await downloadFile(GET_PIP_URL, getPipFile)
            await execAsync(`"${pythonExe}" "${getPipFile}"`, { timeout: 120000, cwd: BUNDLED_PYTHON_DIR })
          } catch (pipErr) {
            return res.json({ success: false, message: `pip 安装失败: ${extractError(pipErr)}` })
          }
          try { fs.unlinkSync(getPipFile) } catch {}

          output = `Python ${PYTHON_VER} + pip 安装完成`
        } else if (os.platform() === 'darwin') {
          return res.json({ success: false, message: '请通过以下方式安装 Python:\n1. 推荐: brew install python3\n2. 或到 https://www.python.org/downloads/macos/ 下载安装包' })
        } else {
          return res.json({ success: false, message: '请通过包管理器安装 Python:\nsudo apt install python3 python3-pip  (Debian/Ubuntu)\nsudo dnf install python3 python3-pip  (Fedora)' })
        }
        break
      }

      // ────────── pip ──────────
      case 'pip': {
        const py = pythonPath || path.join(BUNDLED_PYTHON_DIR, 'python.exe')
        // 先检查是否已可用
        try {
          const { stdout: ver } = await execAsync(`"${py}" -m pip --version`)
          output = `pip 已可用: ${ver}`
          break
        } catch {}

        broadcast('[INFO] 尝试 python -m ensurepip ...')
        try {
          await execAsync(`"${py}" -m ensurepip --upgrade`, { timeout: 60000 })
        } catch (e) {
          broadcast(`[WARN] ensurepip 失败: ${extractError(e)}`)
        }

        // 验证
        try {
          const { stdout: ver } = await execAsync(`"${py}" -m pip --version`)
          output = ver
        } catch {
          // 最后手段：下载 get-pip.py
          broadcast('[INFO] 尝试下载 get-pip.py ...')
          const getPipFile = path.join(USER_DATA_DIR, 'get-pip.py')
          try {
            await downloadFile(GET_PIP_URL, getPipFile)
            await execAsync(`"${py}" "${getPipFile}"`, { timeout: 120000 })
            try { fs.unlinkSync(getPipFile) } catch {}
            const { stdout: ver } = await execAsync(`"${py}" -m pip --version`)
            output = ver
          } catch {
            return res.json({ success: false, message: 'pip 安装失败。请先确保 Python 已正确安装。' })
          }
        }
        break
      }

      // ────────── Playwright ──────────
      case 'playwright': {
        const py = pythonPath || 'python'
        try { await execAsync(`"${py}" -m pip --version`) } catch {
          return res.json({ success: false, message: '请先安装 pip（点击上方 pip 的安装按钮）' })
        }
        broadcast('[INFO] pip install playwright ...')
        const { stdout } = await execAsync(`"${py}" -m pip install playwright`, { timeout: 300000 })
        output = stdout
        try {
          const { stdout: ver } = await execAsync(`"${py}" -c "import playwright; print(playwright.__version__)"`, { timeout: 15000 })
          output += `\nPlaywright ${ver}`
        } catch {}
        break
      }

      // ────────── Chromium ──────────
      case 'chromium': {
        const py = pythonPath || 'python'
        try { await execAsync(`"${py}" -c "import playwright"`, { timeout: 10000 }) } catch {
          return res.json({ success: false, message: '请先安装 Playwright（点击上方 Playwright 的安装按钮）' })
        }
        broadcast('[INFO] playwright install chromium（可能需要几分钟）...')
        const { stdout } = await execAsync(`"${py}" -m playwright install chromium`, {
          timeout: 600000
        })
        output = stdout
        break
      }

      // ────────── OpenClaw 依赖 ──────────
      case 'openclaw_deps': {
        // 确保 OpenClaw 项目已存在
        if (!fs.existsSync(OPENCLAW_DIR) || !fs.existsSync(path.join(OPENCLAW_DIR, 'main.py'))) {
          const gitPath = await getGitPath()
          if (!gitPath) {
            return res.json({ success: false, message: '请先安装 Git（点击上方 Git 的安装按钮），然后重试' })
          }
          broadcast('[INFO] OpenClaw 目录不存在，正在自动克隆...')
          try {
            await execAsync(`"${gitPath}" clone https://github.com/miaoxworld/OpenClaw.git "${OPENCLAW_DIR}"`, { timeout: 120000 })
            broadcast('[INFO] OpenClaw 克隆完成')
          } catch (cloneErr) {
            return res.json({ success: false, message: `OpenClaw 克隆失败: ${extractError(cloneErr)}` })
          }
        }

        const reqFile = path.join(OPENCLAW_DIR, 'requirements.txt')
        if (!fs.existsSync(reqFile)) {
          return res.json({ success: false, message: `requirements.txt 不存在。请确认 OpenClaw 项目完整` })
        }

        const py = pythonPath || 'python'
        try { await execAsync(`"${py}" -m pip --version`) } catch {
          return res.json({ success: false, message: '请先安装 pip（点击上方 pip 的安装按钮）' })
        }

        broadcast('[INFO] pip install -r requirements.txt ...')
        const { stdout } = await execAsync(`"${py}" -m pip install -r requirements.txt`, { cwd: OPENCLAW_DIR, timeout: 300000 })
        output = stdout
        break
      }

      // ────────── Git ──────────
      case 'git': {
        // 已有 Git 可用
        const existingGit = await getGitPath()
        if (existingGit) {
          return res.json({ success: true, output: 'Git 已安装: ' + existingGit, version: '' })
        }

        if (os.platform() === 'win32') {
          // Windows: 自动下载 MinGit（无需管理员权限）
          const gitExe = path.join(BUNDLED_GIT_DIR, 'cmd', 'git.exe')
          if (fs.existsSync(gitExe)) {
            return res.json({ success: true, output: 'Git 已安装', version: '' })
          }

          broadcast(`[INFO] 正在下载 MinGit ${MINGIT_VER}（约30MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'mingit.zip')
          try {
            await downloadFile(MINGIT_URL, zipPath, (pct) => {
              broadcast(`[INFO] 下载 Git: ${pct}%`)
            })
          } catch (dlErr) {
            return res.json({ success: false, message: `Git 下载失败: ${dlErr.message}\n下载地址: ${MINGIT_URL}` })
          }

          broadcast('[INFO] 正在解压 Git...')
          try {
            await extractZip(zipPath, BUNDLED_GIT_DIR)
          } catch (exErr) {
            return res.json({ success: false, message: `Git 解压失败: ${exErr.message || extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          output = `MinGit ${MINGIT_VER} 安装完成`
        } else if (os.platform() === 'darwin') {
          broadcast('[INFO] 尝试安装 Xcode Command Line Tools ...')
          try {
            await execAsync('xcode-select --install', { timeout: 5000 })
            output = '已触发 Xcode Command Line Tools 安装，请在弹出的窗口中确认安装'
          } catch {
            return res.json({ success: false, message: '请运行: xcode-select --install\n或安装 Xcode' })
          }
        } else {
          return res.json({ success: false, message: '请通过包管理器安装 Git:\nsudo apt install git  (Debian/Ubuntu)\nsudo dnf install git  (Fedora)' })
        }
        break
      }

      default:
        return res.json({ success: false, message: '未知组件: ' + component })
    }

    broadcast(`[INFO] ${component} 安装完成`)
    res.json({ success: true, output, version: '' })
  } catch (err) {
    const msg = extractError(err)
    broadcast(`[ERROR] ${component} 安装失败: ${msg}`)
    res.json({ success: false, message: msg, output: err.stdout || '' })
  }
})

module.exports = router

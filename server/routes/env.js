/**
 * 环境检测与安装路由
 * 适配 Node.js 版 OpenClaw — 自动下载 Node.js 22 + npm install openclaw
 */
const express = require('express')
const router = express.Router()
const path = require('path')
const fs = require('fs')
const os = require('os')
const {
  execAsync, getNodePath, getNpmPath, getGitPath, getPythonPath,
  checkNodeVersion, checkPythonVersion, checkOpenClawInstalled, getVersion, getBundledOpenClawCliPath,
  downloadFile, extractZip, commandExists, getChromiumPath, getBundledChromiumPath,
  USER_DATA_DIR, BUNDLED_NODE_DIR, BUNDLED_GIT_DIR, BUNDLED_PYTHON_DIR, BUNDLED_OPENCLAW_DIR, BUNDLED_CHROMIUM_DIR
} = require('../utils')
const { readAppConfig } = require('../app-config')
const tar = require('tar')

// ─── 下载地址 ───
const NODE_VER = '22.22.1'
const NODE_WIN_URL = `https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-win-x64.zip`
const NODE_CDN_FILENAME = `node-v${NODE_VER}-win-x64.zip`

// macOS Node.js 下载地址（根据架构自动选择）
const MAC_ARCH = os.arch() === 'arm64' ? 'arm64' : 'x64'
const NODE_MAC_URL = `https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-darwin-${MAC_ARCH}.tar.gz`
const NODE_MAC_CDN_FILENAME = `node-v${NODE_VER}-darwin-${MAC_ARCH}.tar.gz`

const MINGIT_VER = '2.44.0'
const MINGIT_URL = `https://github.com/git-for-windows/git/releases/download/v${MINGIT_VER}.windows.1/MinGit-${MINGIT_VER}-64-bit.zip`
const MINGIT_CDN_FILENAME = `MinGit-${MINGIT_VER}-64-bit.zip`

const PYTHON_VER = '3.12.9'
const PYTHON_WIN_URL = `https://www.python.org/ftp/python/${PYTHON_VER}/python-${PYTHON_VER}-embed-amd64.zip`
const PYTHON_CDN_FILENAME = `python-${PYTHON_VER}-embed-amd64.zip`
const PYTHON_MAC_URL = `https://www.python.org/ftp/python/${PYTHON_VER}/python-${PYTHON_VER}-macos11.pkg`
const PYTHON_MAC_CDN_FILENAME = `python-${PYTHON_VER}-macos11.pkg`

// Chromium 便携版（使用 chromium-for-testing，Google 官方适配 CDP 的构建）
const CHROMIUM_VER = '137.0.7151.68'
const CHROMIUM_WIN_URL = `https://storage.googleapis.com/chrome-for-testing-public/${CHROMIUM_VER}/win64/chrome-win64.zip`
const CHROMIUM_WIN_CDN_FILENAME = `chrome-win64-${CHROMIUM_VER}.zip`
const CHROMIUM_MAC_URL = `https://storage.googleapis.com/chrome-for-testing-public/${CHROMIUM_VER}/mac-${MAC_ARCH}/chrome-mac-${MAC_ARCH}.zip`
const CHROMIUM_MAC_CDN_FILENAME = `chrome-mac-${MAC_ARCH}-${CHROMIUM_VER}.zip`

/** 获取 CDN 基础地址 */
function getCdnBase() {
  const dlCfg = readAppConfig().download || {}
  return (dlCfg.cdnBaseUrl || 'https://static.itdos.com/openclaw').replace(/\/+$/, '')
}

function broadcast(msg) {
  if (global.broadcastLog) global.broadcastLog(msg)
}

// GET /api/env/check
router.get('/check', async (req, res) => {
  const result = {}

  // Node.js
  const nodePath = await getNodePath()
  if (nodePath) {
    const info = await checkNodeVersion(nodePath)
    result.nodejs = { installed: info.ok, version: info.ok ? `v${info.version}` : `v${info.version} (需要 ≥22.16)`, path: nodePath }
  } else {
    result.nodejs = { installed: false }
  }

  // npm
  const npmPath = await getNpmPath()
  if (npmPath) {
    const ver = await getVersion(npmPath)
    result.npm = { installed: true, version: ver }
  } else {
    result.npm = { installed: false }
  }

  // OpenClaw CLI
  const oc = await checkOpenClawInstalled()
  result.openclaw = { installed: oc.installed, version: oc.version || '' }

  // Git
  const gitPath = await getGitPath()
  if (gitPath) {
    const ver = await getVersion(gitPath)
    result.git = { installed: true, version: ver }
  } else {
    result.git = { installed: false }
  }

  // Python
  const pyPath = await getPythonPath()
  if (pyPath) {
    const info = await checkPythonVersion(pyPath)
    result.python = { installed: info.ok, version: info.ok ? `v${info.version}` : `v${info.version} (需要 ≥3.10)`, path: pyPath }
  } else {
    result.python = { installed: false }
  }

  // Chromium / Chrome
  const chromePath = await getChromiumPath()
  if (chromePath) {
    const isBundled = !!getBundledChromiumPath()
    result.chromium = { installed: true, version: isBundled ? `便携版 (${CHROMIUM_VER})` : '系统浏览器', path: chromePath }
  } else {
    result.chromium = { installed: false }
  }

  res.json(result)
})

// POST /api/env/install （流式响应，实时推送下载/解压进度）
router.post('/install', async (req, res) => {
  const { component } = req.body

  // ─── 流式响应：实时推送安装进度到前端 ───
  res.setHeader('Content-Type', 'text/plain; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders()

  let _streamEnded = false
  const _origBroadcast = global.broadcastLog
  global.broadcastLog = (msg) => {
    if (_origBroadcast) _origBroadcast(msg)
    if (!_streamEnded) try { res.write('LOG:' + msg + '\n') } catch {}
  }
  res.json = (data) => {
    if (_streamEnded) return
    _streamEnded = true
    global.broadcastLog = _origBroadcast
    try {
      res.write('RESULT:' + JSON.stringify(data) + '\n')
      res.end()
    } catch {}
  }

  function extractError(err) {
    return err.stderr || (err.error && err.error.message) || err.message || '安装失败'
  }

  try {
    let output = ''

    switch (component) {

      // ────────── Node.js ──────────
      case 'nodejs': {
        const existing = await getNodePath()
        if (existing) {
          const info = await checkNodeVersion(existing)
          if (info.ok) {
            return res.json({ success: true, output: `Node.js ${info.version} 已安装`, version: `v${info.version}` })
          }
          // 版本不够，继续安装新版
          broadcast(`[INFO] 当前 Node.js ${info.version} 版本过低，需要升级到 v${NODE_VER}...`)
        }

        if (os.platform() === 'win32') {
          // 仅在版本满足时跳过；版本不够也重新安装
          const nodeExe = path.join(BUNDLED_NODE_DIR, 'node.exe')
          if (fs.existsSync(nodeExe)) {
            const bundledInfo = await checkNodeVersion(nodeExe)
            if (bundledInfo.ok) {
              return res.json({ success: true, output: 'Node.js 已安装', version: `v${bundledInfo.version}` })
            }
            broadcast(`[INFO] 内置 Node.js ${bundledInfo.version} 版本不足，重新下载 v${NODE_VER}...`)
          }

          broadcast(`[INFO] 正在下载 Node.js ${NODE_VER}（约30MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'nodejs.zip')

          // 优先从 CDN 下载，失败则回退到 nodejs.org
          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/nodejs/${NODE_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, zipPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Node.js: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 nodejs.org...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 nodejs.org 下载: ${NODE_WIN_URL}`)
              await downloadFile(NODE_WIN_URL, zipPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Node.js: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Node.js 下载失败: ${dlErr.message}\n\n请手动下载 Node.js 并上传到 CDN:\n1. 下载: ${NODE_WIN_URL}\n2. 上传到: CDN目录/nodejs/${NODE_CDN_FILENAME}` })
            }
          }

          broadcast('[INFO] 正在解压 Node.js...')
          const tempDir = path.join(USER_DATA_DIR, 'nodejs_temp')
          try {
            await extractZip(zipPath, tempDir)
          } catch (exErr) {
            return res.json({ success: false, message: `Node.js 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          // nodejs.org zip 内有一层子目录 node-vXX.XX.X-win-x64/
          const subDirs = fs.readdirSync(tempDir).filter(d => d.startsWith('node-'))
          const sourceDir = subDirs.length > 0 ? path.join(tempDir, subDirs[0]) : tempDir

          if (fs.existsSync(BUNDLED_NODE_DIR)) {
            fs.rmSync(BUNDLED_NODE_DIR, { recursive: true, force: true })
          }
          fs.renameSync(sourceDir, BUNDLED_NODE_DIR)
          try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}

          output = `Node.js ${NODE_VER} 安装完成`
        } else if (os.platform() === 'darwin') {
          // macOS：自动下载 Node.js tar.gz 并解压
          const nodeBin = path.join(BUNDLED_NODE_DIR, 'bin', 'node')
          if (fs.existsSync(nodeBin)) {
            const bundledInfo = await checkNodeVersion(nodeBin)
            if (bundledInfo.ok) {
              return res.json({ success: true, output: 'Node.js 已安装', version: `v${bundledInfo.version}` })
            }
            broadcast(`[INFO] 内置 Node.js ${bundledInfo.version} 版本不足，重新下载 v${NODE_VER}...`)
          }

          broadcast(`[INFO] 正在下载 Node.js ${NODE_VER} for macOS ${MAC_ARCH}（约30MB）...`)
          const tgzPath = path.join(USER_DATA_DIR, 'nodejs.tar.gz')

          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/nodejs/${NODE_MAC_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, tgzPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Node.js: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 nodejs.org...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 nodejs.org 下载: ${NODE_MAC_URL}`)
              await downloadFile(NODE_MAC_URL, tgzPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Node.js: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Node.js 下载失败: ${dlErr.message}\n\n也可手动安装:\n1. brew install node@22\n2. 或 https://nodejs.org/en/download` })
            }
          }

          broadcast('[INFO] 正在解压 Node.js...')
          const tempDir = path.join(USER_DATA_DIR, 'nodejs_temp')
          try {
            fs.mkdirSync(tempDir, { recursive: true })
            await execAsync(`tar -xzf "${tgzPath}" -C "${tempDir}"`, { timeout: 120000 })
          } catch (exErr) {
            return res.json({ success: false, message: `Node.js 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(tgzPath) } catch {}

          // tar.gz 内有一层子目录 node-vXX.XX.X-darwin-xxx/
          const subDirs = fs.readdirSync(tempDir).filter(d => d.startsWith('node-'))
          const sourceDir = subDirs.length > 0 ? path.join(tempDir, subDirs[0]) : tempDir

          if (fs.existsSync(BUNDLED_NODE_DIR)) {
            fs.rmSync(BUNDLED_NODE_DIR, { recursive: true, force: true })
          }
          fs.renameSync(sourceDir, BUNDLED_NODE_DIR)
          try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}

          output = `Node.js ${NODE_VER} 安装完成`
        } else {
          return res.json({ success: false, message: '请安装 Node.js 22:\ncurl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -\nsudo apt install nodejs' })
        }
        break
      }

      // ────────── npm ──────────
      case 'npm': {
        const npmPath = await getNpmPath()
        if (npmPath) {
          const ver = await getVersion(npmPath)
          return res.json({ success: true, output: `npm 已可用: ${ver}`, version: ver })
        }
        return res.json({ success: false, message: 'npm 随 Node.js 一起安装。请先安装 Node.js。' })
      }

      // ────────── OpenClaw CLI ──────────
      case 'openclaw': {
        // OpenClaw CDN URL
        const cdnBase = getCdnBase()
        const OC_CDN_URL = `${cdnBase}/openclaw/latest.tgz`

        // 优先走内置 CLI（离线可用，无需翻墙）
        const bundledCli = getBundledOpenClawCliPath()
        if (bundledCli) {
          return res.json({ success: true, output: '已使用内置 OpenClaw CLI（无需额外安装）', version: 'bundled' })
        }

        const oc = await checkOpenClawInstalled()
        if (oc.installed) {
          return res.json({ success: true, output: `OpenClaw 已安装: ${oc.version}`, version: oc.version })
        }

        const npmPath = await getNpmPath()
        if (!npmPath) {
          return res.json({ success: false, message: '请先安装 Node.js（npm 随 Node.js 一起安装）' })
        }

        // 构建安装环境 PATH（包含 bundled node + git）
        const gitCmdDir = path.join(BUNDLED_GIT_DIR, 'cmd')
        const nodeDir = path.dirname(npmPath)
        const installEnvPATH = [nodeDir, gitCmdDir, process.env.PATH].join(path.delimiter)

        // 修复 git SSH 问题：部分依赖使用 ssh://git@github.com，无 SSH Key 时会失败
        const gitPath = await getGitPath()
        if (gitPath) {
          try {
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "ssh://git@github.com/"`)
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "git@github.com:"`)
            broadcast('[INFO] 已配置 git 使用 HTTPS（修复 SSH 权限问题）')
          } catch { /* git config failed, continue anyway */ }
        }

        // 优先 CDN 安装（完整离线包，含 node_modules，解压即用）
        try {
          broadcast(`[INFO] 正在从 CDN 下载 OpenClaw 离线包（约73MB）...`)
          broadcast(`[INFO] CDN 地址: ${OC_CDN_URL}`)
          const tgzPath = path.join(USER_DATA_DIR, 'openclaw-latest.tgz')
          await downloadFile(OC_CDN_URL, tgzPath, (pct, speed, dl, total) => {
            broadcast(`[INFO] 下载 OpenClaw: ${pct}% | ${dl}/${total} MB | ${speed}`)
          })
          broadcast('[INFO] 下载完成，正在解压（约320MB，请耐心等待）...')
          // 清理旧安装
          if (fs.existsSync(BUNDLED_OPENCLAW_DIR)) fs.rmSync(BUNDLED_OPENCLAW_DIR, { recursive: true, force: true })
          fs.mkdirSync(BUNDLED_OPENCLAW_DIR, { recursive: true })
          // tgz 内部结构: node_modules/openclaw/... → 直接解压到 BUNDLED_OPENCLAW_DIR
          await tar.extract({ file: tgzPath, cwd: BUNDLED_OPENCLAW_DIR })
          broadcast('[INFO] 解压完成，正在验证...')
          try { fs.unlinkSync(tgzPath) } catch {}
          // 验证解压成功
          const cli = getBundledOpenClawCliPath()
          if (cli) {
            output = 'OpenClaw 安装完成（CDN 离线包）'
            break
          }
          broadcast('[WARN] CDN 离线包解压后未找到 CLI 入口，回退到 npm 安装...')
        } catch (cdnErr) {
          broadcast(`[WARN] CDN 安装失败: ${cdnErr.message}，回退到 npm 安装...`)
        }

        // 回退：npm install -g（确保 git 在 PATH 中）
        broadcast('[INFO] 开始在线安装 OpenClaw（npm install -g openclaw）...')
        broadcast('[INFO] 已切换 npm registry 到 npmmirror 加速')
        try {
          const installEnv = {
            ...process.env,
            PATH: installEnvPATH,
            npm_config_registry: 'https://registry.npmmirror.com'
          }
          const { stdout } = await execAsync(`"${npmPath}" install -g openclaw@latest --registry=https://registry.npmmirror.com`, {
            timeout: 180000,
            env: installEnv
          })
          output = stdout || 'OpenClaw 安装完成'
        } catch (err) {
          return res.json({ success: false, message: `OpenClaw 安装失败: ${extractError(err)}\n\n建议检查:\n1. CDN 地址是否可达: ${OC_CDN_URL}\n2. 网络是否可访问 GitHub` })
        }
        break
      }

      // ────────── Git ──────────
      case 'git': {
        const existingGit = await getGitPath()
        if (existingGit) {
          return res.json({ success: true, output: 'Git 已安装: ' + existingGit, version: '' })
        }

        if (os.platform() === 'win32') {
          const gitExe = path.join(BUNDLED_GIT_DIR, 'cmd', 'git.exe')
          if (fs.existsSync(gitExe)) {
            return res.json({ success: true, output: 'Git 已安装', version: '' })
          }

          broadcast(`[INFO] 正在下载 MinGit ${MINGIT_VER}（约30MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'mingit.zip')

          // 优先从 CDN 下载，失败则回退到 GitHub
          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/git/${MINGIT_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, zipPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Git: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 GitHub...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 GitHub 下载: ${MINGIT_URL}`)
              await downloadFile(MINGIT_URL, zipPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Git: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Git 下载失败: ${dlErr.message}\n\n请手动下载并上传到 CDN:\n1. 下载: ${MINGIT_URL}\n2. 上传到: CDN目录/git/${MINGIT_CDN_FILENAME}` })
            }
          }

          broadcast('[INFO] 正在解压 Git...')
          try {
            await extractZip(zipPath, BUNDLED_GIT_DIR)
          } catch (exErr) {
            return res.json({ success: false, message: `Git 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          output = `MinGit ${MINGIT_VER} 安装完成`
        } else if (os.platform() === 'darwin') {
          // macOS：尝试触发 Xcode Command Line Tools 安装
          broadcast('[INFO] macOS 检测到未安装 Git')
          broadcast('[INFO] 正在尝试触发 Xcode Command Line Tools 安装...')
          try {
            // 检查 xcode-select 是否可以触发安装
            await execAsync('xcode-select -p', { timeout: 5000 })
            // 如果上面没报错说明已有 xcode-select 路径，git 应已存在
            // 再检测一次 git
            if (await commandExists('git')) {
              return res.json({ success: true, output: 'Git 已安装（Xcode Command Line Tools）', version: '' })
            }
          } catch {
            // xcode-select -p 失败，说明未安装
          }
          // 尝试自动安装（会弹出系统对话框）
          try {
            await execAsync('xcode-select --install 2>&1 || true', { timeout: 10000 })
            broadcast('[INFO] 已触发 Xcode Command Line Tools 安装对话框')
            broadcast('[INFO] 请在弹出的系统对话框中点击"安装"，安装完成后重新检测')
            return res.json({ success: false, message: '已触发 Xcode Command Line Tools 安装。\n请在弹出的系统对话框中点击"安装"，安装完成后点击重新检测。' })
          } catch (err) {
            return res.json({ success: false, message: '请手动运行: xcode-select --install\n或安装 Homebrew 后运行: brew install git' })
          }
        } else {
          return res.json({ success: false, message: '请运行: sudo apt install git' })
        }
        break
      }

      // ────────── Python ──────────
      case 'python': {
        const existing = await getPythonPath()
        if (existing) {
          const info = await checkPythonVersion(existing)
          if (info.ok) {
            return res.json({ success: true, output: `Python ${info.version} 已安装`, version: `v${info.version}` })
          }
        }

        if (os.platform() === 'win32') {
          const pyExe = path.join(BUNDLED_PYTHON_DIR, 'python.exe')
          if (fs.existsSync(pyExe)) {
            return res.json({ success: true, output: 'Python 已安装', version: '' })
          }

          broadcast(`[INFO] 正在下载 Python ${PYTHON_VER}（嵌入式版，约10MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'python.zip')

          // 优先从 CDN 下载，失败则回退到 python.org
          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/python/${PYTHON_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, zipPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Python: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 python.org...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 python.org 下载: ${PYTHON_WIN_URL}`)
              await downloadFile(PYTHON_WIN_URL, zipPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Python: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Python 下载失败: ${dlErr.message}\n\n请手动下载并上传到 CDN:\n1. 下载: ${PYTHON_WIN_URL}\n2. 上传到: CDN目录/python/${PYTHON_CDN_FILENAME}` })
            }
          }

          broadcast('[INFO] 正在解压 Python...')
          try {
            // Python 嵌入式版 zip 解压后没有子目录，直接解压到目标目录
            fs.mkdirSync(BUNDLED_PYTHON_DIR, { recursive: true })
            await extractZip(zipPath, BUNDLED_PYTHON_DIR)
          } catch (exErr) {
            return res.json({ success: false, message: `Python 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          // 启用 pip：修改 python3xx._pth 文件，取消注释 import site
          try {
            const pthFiles = fs.readdirSync(BUNDLED_PYTHON_DIR).filter(f => f.endsWith('._pth'))
            for (const pf of pthFiles) {
              const pthPath = path.join(BUNDLED_PYTHON_DIR, pf)
              let content = fs.readFileSync(pthPath, 'utf-8')
              content = content.replace(/^#\s*import site/m, 'import site')
              fs.writeFileSync(pthPath, content, 'utf-8')
            }
            broadcast('[INFO] 已启用 import site（支持 pip）')
          } catch { /* ignore */ }

          // 安装 pip
          try {
            broadcast('[INFO] 正在安装 pip...')
            const getPipUrl = 'https://bootstrap.pypa.io/get-pip.py'
            const getPipCdnUrl = `${getCdnBase()}/python/get-pip.py`
            const getPipPath = path.join(USER_DATA_DIR, 'get-pip.py')
            try {
              await downloadFile(getPipCdnUrl, getPipPath)
            } catch {
              await downloadFile(getPipUrl, getPipPath)
            }
            await execAsync(`"${pyExe}" "${getPipPath}"`, { timeout: 120000 })
            try { fs.unlinkSync(getPipPath) } catch {}
            broadcast('[INFO] pip 安装完成')
          } catch (pipErr) {
            broadcast(`[WARN] pip 安装失败: ${pipErr.message}（可手动安装）`)
          }

          output = `Python ${PYTHON_VER} 安装完成`
        } else if (os.platform() === 'darwin') {
          // macOS：自动下载 Python standalone 构建
          const pyBin = path.join(BUNDLED_PYTHON_DIR, 'bin', 'python3')
          if (fs.existsSync(pyBin)) {
            const info = await checkPythonVersion(pyBin)
            if (info.ok) {
              return res.json({ success: true, output: `Python ${info.version} 已安装`, version: `v${info.version}` })
            }
          }

          // 方案1：尝试下载 python.org 的 macOS pkg 并静默安装（需要权限）
          // 方案2：使用 python-build-standalone 的 tar.gz
          const pyStandaloneName = MAC_ARCH === 'arm64'
            ? `cpython-${PYTHON_VER}+20250205-aarch64-apple-darwin-install_only_stripped.tar.gz`
            : `cpython-${PYTHON_VER}+20250205-x86_64-apple-darwin-install_only_stripped.tar.gz`
          const pyStandaloneUrl = `https://github.com/indygreg/python-build-standalone/releases/download/20250205/${pyStandaloneName}`
          const cdnBase = getCdnBase()
          const pyCdnUrl = `${cdnBase}/python/${pyStandaloneName}`

          broadcast(`[INFO] 正在下载 Python ${PYTHON_VER} for macOS ${MAC_ARCH}...`)
          const tgzPath = path.join(USER_DATA_DIR, 'python.tar.gz')
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${pyCdnUrl}`)
            await downloadFile(pyCdnUrl, tgzPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Python: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 GitHub...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 GitHub 下载: ${pyStandaloneUrl}`)
              await downloadFile(pyStandaloneUrl, tgzPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Python: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Python 下载失败: ${dlErr.message}\n\n也可手动安装:\n1. brew install python@3.12\n2. 或 https://www.python.org/downloads/` })
            }
          }

          broadcast('[INFO] 正在解压 Python...')
          const tempDir = path.join(USER_DATA_DIR, 'python_temp')
          try {
            fs.mkdirSync(tempDir, { recursive: true })
            await execAsync(`tar -xzf "${tgzPath}" -C "${tempDir}"`, { timeout: 120000 })
          } catch (exErr) {
            return res.json({ success: false, message: `Python 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(tgzPath) } catch {}

          // python-build-standalone 解压后目录结构: python/bin/python3, python/lib/...
          const pythonSubDir = path.join(tempDir, 'python')
          const sourceDir = fs.existsSync(pythonSubDir) ? pythonSubDir : tempDir

          if (fs.existsSync(BUNDLED_PYTHON_DIR)) {
            fs.rmSync(BUNDLED_PYTHON_DIR, { recursive: true, force: true })
          }
          fs.renameSync(sourceDir, BUNDLED_PYTHON_DIR)
          try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}

          // 验证安装
          if (fs.existsSync(path.join(BUNDLED_PYTHON_DIR, 'bin', 'python3'))) {
            const info = await checkPythonVersion(path.join(BUNDLED_PYTHON_DIR, 'bin', 'python3'))
            output = `Python ${info.version || PYTHON_VER} 安装完成`
          } else {
            return res.json({ success: false, message: 'Python 解压后未找到可执行文件，请手动安装:\n1. brew install python@3.12\n2. 或 https://www.python.org/downloads/' })
          }
        } else {
          return res.json({ success: false, message: '请安装 Python 3.10+:\nsudo apt install python3 python3-pip' })
        }
        break
      }

      // ────────── Chromium 浏览器 ──────────
      case 'chromium': {
        const existing = await getChromiumPath()
        if (existing) {
          const isBundled = !!getBundledChromiumPath()
          return res.json({ success: true, output: `浏览器已可用: ${existing}`, version: isBundled ? `便携版 (${CHROMIUM_VER})` : '系统浏览器', path: existing })
        }

        if (os.platform() === 'win32') {
          const chromeExe = path.join(BUNDLED_CHROMIUM_DIR, 'chrome.exe')
          if (fs.existsSync(chromeExe)) {
            return res.json({ success: true, output: 'Chromium 已安装', version: CHROMIUM_VER, path: chromeExe })
          }

          broadcast(`[INFO] 正在下载 Chrome for Testing ${CHROMIUM_VER}（便携版，约200MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'chromium.zip')

          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/chromium/${CHROMIUM_WIN_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, zipPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Chromium: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 下载失败，回退到 Google 官方源...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 Google 官方下载: ${CHROMIUM_WIN_URL}`)
              await downloadFile(CHROMIUM_WIN_URL, zipPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Chromium: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Chromium 下载失败: ${dlErr.message}\n\n请手动下载并上传到 CDN:\n1. 下载: ${CHROMIUM_WIN_URL}\n2. 重命名为: ${CHROMIUM_WIN_CDN_FILENAME}\n3. 上传到: CDN目录/chromium/${CHROMIUM_WIN_CDN_FILENAME}` })
            }
          }

          broadcast('[INFO] 正在解压 Chromium...')
          const tempDir = path.join(USER_DATA_DIR, 'chromium_temp')
          try {
            await extractZip(zipPath, tempDir)
          } catch (exErr) {
            return res.json({ success: false, message: `Chromium 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          // chrome-for-testing zip 内有子目录 chrome-win64/
          const subDirs = fs.readdirSync(tempDir).filter(d => d.startsWith('chrome-'))
          const sourceDir = subDirs.length > 0 ? path.join(tempDir, subDirs[0]) : tempDir

          if (fs.existsSync(BUNDLED_CHROMIUM_DIR)) {
            fs.rmSync(BUNDLED_CHROMIUM_DIR, { recursive: true, force: true })
          }
          fs.renameSync(sourceDir, BUNDLED_CHROMIUM_DIR)
          try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}

          // 自动写入 browser 配置
          try {
            const configPath = path.join(require('../utils').OPENCLAW_HOME, 'openclaw.json')
            if (fs.existsSync(configPath)) {
              const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'))
              config.browser = config.browser || {}
              config.browser.enabled = true
              config.browser.executablePath = path.join(BUNDLED_CHROMIUM_DIR, 'chrome.exe')
              fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8')
              broadcast('[INFO] 已自动更新浏览器配置到 openclaw.json')
            }
          } catch { /* ignore config update failure */ }

          output = `Chrome for Testing ${CHROMIUM_VER} 安装完成`
        } else if (os.platform() === 'darwin') {
          const chromiumApp = path.join(BUNDLED_CHROMIUM_DIR, 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
          if (fs.existsSync(chromiumApp)) {
            return res.json({ success: true, output: 'Chromium 已安装', version: CHROMIUM_VER, path: chromiumApp })
          }

          broadcast(`[INFO] 正在下载 Chrome for Testing ${CHROMIUM_VER} for macOS ${MAC_ARCH}（约200MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'chromium.zip')

          const cdnBase = getCdnBase()
          const cdnUrl = `${cdnBase}/chromium/${CHROMIUM_MAC_CDN_FILENAME}`
          let downloaded = false

          try {
            broadcast(`[INFO] 尝试从 CDN 下载: ${cdnUrl}`)
            await downloadFile(cdnUrl, zipPath, (pct, speed, dl, total) => {
              broadcast(`[INFO] 下载 Chromium: ${pct}% | ${dl}/${total} MB | ${speed}`)
            })
            downloaded = true
          } catch {
            broadcast(`[WARN] CDN 下载失败，回退到 Google 官方源...`)
          }

          if (!downloaded) {
            try {
              broadcast(`[INFO] 从 Google 官方下载: ${CHROMIUM_MAC_URL}`)
              await downloadFile(CHROMIUM_MAC_URL, zipPath, (pct, speed, dl, total) => {
                broadcast(`[INFO] 下载 Chromium: ${pct}% | ${dl}/${total} MB | ${speed}`)
              })
            } catch (dlErr) {
              return res.json({ success: false, message: `Chromium 下载失败: ${dlErr.message}\n\n也可手动下载:\n1. ${CHROMIUM_MAC_URL}\n2. 解压后将 chrome-mac-${MAC_ARCH} 目录放到应用数据目录` })
            }
          }

          broadcast('[INFO] 正在解压 Chromium...')
          const tempDir = path.join(USER_DATA_DIR, 'chromium_temp')
          try {
            fs.mkdirSync(tempDir, { recursive: true })
            await extractZip(zipPath, tempDir)
          } catch (exErr) {
            return res.json({ success: false, message: `Chromium 解压失败: ${extractError(exErr)}` })
          }
          try { fs.unlinkSync(zipPath) } catch {}

          // mac zip 内有子目录 chrome-mac-arm64/ 或 chrome-mac-x64/
          const subDirs = fs.readdirSync(tempDir).filter(d => d.startsWith('chrome-'))
          const sourceDir = subDirs.length > 0 ? path.join(tempDir, subDirs[0]) : tempDir

          if (fs.existsSync(BUNDLED_CHROMIUM_DIR)) {
            fs.rmSync(BUNDLED_CHROMIUM_DIR, { recursive: true, force: true })
          }
          fs.renameSync(sourceDir, BUNDLED_CHROMIUM_DIR)
          try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch {}

          // 自动写入 browser 配置
          try {
            const chromeBin = path.join(BUNDLED_CHROMIUM_DIR, 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
            const configPath = path.join(require('../utils').OPENCLAW_HOME, 'openclaw.json')
            if (fs.existsSync(configPath) && fs.existsSync(chromeBin)) {
              const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'))
              config.browser = config.browser || {}
              config.browser.enabled = true
              config.browser.executablePath = chromeBin
              fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8')
              broadcast('[INFO] 已自动更新浏览器配置到 openclaw.json')
            }
          } catch { /* ignore */ }

          output = `Chrome for Testing ${CHROMIUM_VER} 安装完成`
        } else {
          return res.json({ success: false, message: '请安装 Chromium:\nsudo apt install chromium-browser' })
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

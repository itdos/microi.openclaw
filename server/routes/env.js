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
  execAsync, getNodePath, getNpmPath, getGitPath,
  checkNodeVersion, checkOpenClawInstalled, getVersion, getBundledOpenClawCliPath,
  downloadFile, extractZip,
  USER_DATA_DIR, BUNDLED_NODE_DIR, BUNDLED_GIT_DIR, BUNDLED_OPENCLAW_DIR
} = require('../utils')
const { readAppConfig } = require('../app-config')

// ─── 下载地址 ───
const NODE_VER = '22.14.0'
const NODE_WIN_URL = `https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-win-x64.zip`
const MINGIT_VER = '2.44.0'
const MINGIT_URL = `https://github.com/git-for-windows/git/releases/download/v${MINGIT_VER}.windows.1/MinGit-${MINGIT_VER}-64-bit.zip`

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
    result.nodejs = { installed: info.ok, version: info.ok ? `v${info.version}` : `v${info.version} (需要 ≥22)`, path: nodePath }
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

  res.json(result)
})

// POST /api/env/install
router.post('/install', async (req, res) => {
  const { component } = req.body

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
        }

        if (os.platform() === 'win32') {
          const nodeExe = path.join(BUNDLED_NODE_DIR, 'node.exe')
          if (fs.existsSync(nodeExe)) {
            return res.json({ success: true, output: 'Node.js 已安装', version: '' })
          }

          broadcast(`[INFO] 正在下载 Node.js ${NODE_VER}（约30MB）...`)
          const zipPath = path.join(USER_DATA_DIR, 'nodejs.zip')
          try {
            await downloadFile(NODE_WIN_URL, zipPath, (pct) => {
              broadcast(`[INFO] 下载 Node.js: ${pct}%`)
            })
          } catch (dlErr) {
            return res.json({ success: false, message: `Node.js 下载失败: ${dlErr.message}` })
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
          return res.json({ success: false, message: '请安装 Node.js 22:\n1. brew install node@22\n2. 或 https://nodejs.org/en/download' })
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
        const dlCfg = readAppConfig().download || {}
        const cdnBase = (dlCfg.cdnBaseUrl || 'https://static.itdos.com/openclaw').replace(/\/+$/, '')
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

        // 尝试 CDN 安装
        if (dlCfg.source === 'cdn') {
          try {
            broadcast(`[INFO] 正在从 CDN 下载 OpenClaw...`)
            broadcast(`[INFO] ${OC_CDN_URL}`)
            const tgzPath = path.join(USER_DATA_DIR, 'openclaw-latest.tgz')
            await downloadFile(OC_CDN_URL, tgzPath, (pct) => {
              broadcast(`[INFO] 下载 OpenClaw: ${pct}%`)
            })
            broadcast('[INFO] 正在安装 OpenClaw（npm install --prefix）...')
            fs.mkdirSync(BUNDLED_OPENCLAW_DIR, { recursive: true })
            const installEnv = { ...process.env, PATH: `${path.dirname(npmPath)}${path.delimiter}${process.env.PATH}` }
            const { stdout: installOut } = await execAsync(
              `"${npmPath}" install --prefix "${BUNDLED_OPENCLAW_DIR}" "${tgzPath}"`,
              { timeout: 180000, env: installEnv }
            )
            try { fs.unlinkSync(tgzPath) } catch {}
            output = installOut || 'OpenClaw 安装完成（CDN）'
            break
          } catch (cdnErr) {
            broadcast(`[WARN] CDN 安装失败: ${cdnErr.message}，回退到 npm 安装...`)
          }
        }

        // 修复 git SSH 问题：部分依赖使用 ssh://git@github.com，无 SSH Key 时会失败
        const gitPath = await getGitPath()
        if (gitPath) {
          try {
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "ssh://git@github.com/"`)
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "git@github.com:"`)
            broadcast('[INFO] 已配置 git 使用 HTTPS（修复 SSH 权限问题）')
          } catch { /* git config failed, continue anyway */ }
        }

        broadcast('[INFO] 未检测到内置 CLI，开始在线安装 OpenClaw...')
        broadcast('[INFO] 已切换 npm registry 到 npmmirror，加速国内网络环境')
        try {
          const installEnv = {
            ...process.env,
            PATH: `${path.dirname(npmPath)}${path.delimiter}${process.env.PATH}`,
            npm_config_registry: 'https://registry.npmmirror.com'
          }
          const { stdout } = await execAsync(`"${npmPath}" install -g openclaw@latest --registry=https://registry.npmmirror.com`, {
            timeout: 180000,
            env: installEnv
          })
          output = stdout || 'OpenClaw 安装完成'
        } catch (err) {
          return res.json({ success: false, message: `OpenClaw 安装失败（可能是网络不可达 GitHub）: ${extractError(err)}` })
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
          try {
            await downloadFile(MINGIT_URL, zipPath, (pct) => {
              broadcast(`[INFO] 下载 Git: ${pct}%`)
            })
          } catch (dlErr) {
            return res.json({ success: false, message: `Git 下载失败: ${dlErr.message}` })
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
          return res.json({ success: false, message: '请运行: xcode-select --install' })
        } else {
          return res.json({ success: false, message: '请运行: sudo apt install git' })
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

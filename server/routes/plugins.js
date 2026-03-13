/**
 * OpenClaw 插件管理（openclaw plugins list/install）
 * 支持双源：npm（openclaw CLI 原生安装） / CDN（从自定义 CDN 下载 tgz 安装）
 */
const express = require('express')
const router = express.Router()
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const { getNodePath, getNpxPath, getNpmPath, BUNDLED_NODE_DIR, getBundledOpenClawCliPath, downloadFile, OPENCLAW_HOME } = require('../utils')
const { readAppConfig, saveAppConfig } = require('../app-config')
const path = require('path')

/** 去除 ANSI 转义码（CLI 彩色输出会导致前端乱码） */
function stripAnsi(str) {
  return str.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
}

/**
 * 执行 openclaw CLI 命令并返回输出
 */
async function runOpenClawCmd(args, timeout = 30000) {
  const nodePath = await getNodePath() || 'node'
  const bundledCli = getBundledOpenClawCliPath()
  const npxPath = bundledCli ? null : await getNpxPath()

  const envPath = BUNDLED_NODE_DIR
    ? `${BUNDLED_NODE_DIR}${path.delimiter}${process.env.PATH}`
    : process.env.PATH

  return new Promise((resolve, reject) => {
    let proc
    // NO_COLOR + FORCE_COLOR=0 禁用 CLI 彩色输出，避免 ANSI 转义码乱码
    const cmdEnv = { ...process.env, PATH: envPath, NO_COLOR: '1', FORCE_COLOR: '0' }

    if (bundledCli) {
      proc = spawn(nodePath, [bundledCli, ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: cmdEnv,
        shell: false
      })
    } else if (npxPath) {
      proc = spawn(npxPath, ['--no-install', 'openclaw', ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: cmdEnv,
        shell: true
      })
    } else {
      return reject(new Error('未检测到 OpenClaw CLI'))
    }

    let stdout = '', stderr = ''
    proc.stdout.on('data', d => stdout += d.toString())
    proc.stderr.on('data', d => stderr += d.toString())
    proc.on('close', code => {
      // 去除 ANSI 转义码
      stdout = stripAnsi(stdout)
      stderr = stripAnsi(stderr)
      if (code === 0) resolve(stdout)
      else reject(new Error(stderr || stdout || `退出码 ${code}`))
    })
    proc.on('error', reject)
    setTimeout(() => { try { proc.kill() } catch {} reject(new Error('执行超时')) }, timeout)
  })
}

/** 推荐插件列表（OpenClaw 官方 + 社区常用） */
const RECOMMENDED_PLUGINS = [
  {
    name: '@icesword760/openclaw-wechat',
    displayName: '微信集成',
    icon: '💬',
    desc: '微信消息监控、自动回复、群管理（WeChatPadPro 协议）',
    category: 'channel'
  },
  {
    name: '@openclaw/voice-call',
    displayName: '语音通话',
    icon: '📞',
    desc: 'AI 语音通话能力',
    category: 'channel'
  },
  {
    name: '@openclaw/msteams',
    displayName: 'Microsoft Teams',
    icon: '👥',
    desc: 'Teams 频道集成',
    category: 'channel'
  },
  {
    name: '@openclaw/matrix',
    displayName: 'Matrix',
    icon: '🔗',
    desc: 'Matrix 通道集成',
    category: 'channel'
  },
  {
    name: '@openclaw/nostr',
    displayName: 'Nostr',
    icon: '📡',
    desc: 'Nostr 去中心化通道',
    category: 'channel'
  }
]

/** 获取当前下载源配置 */
function getDownloadConfig() {
  const cfg = readAppConfig()
  return cfg.download || { source: 'npm', cdnBaseUrl: 'https://static.itdos.com/openclaw' }
}

/**
 * 从 CDN 下载并安装插件
 * CDN 目录结构：{cdnBaseUrl}/plugins/{encodedName}/latest.tgz
 * 例如：https://static.itdos.com/openclaw/plugins/@icesword760/openclaw-wechat/latest.tgz
 */
async function installFromCdn(name) {
  const { cdnBaseUrl } = getDownloadConfig()
  // 将 @scope/pkg 转换为 URL 路径: @scope/pkg → @scope/pkg
  const urlPath = name.replace(/^@/, '@')
  const tgzUrl = `${cdnBaseUrl}/plugins/${urlPath}/latest.tgz`

  const tmpDir = path.join(os.tmpdir(), 'microi-openclaw-plugins')
  fs.mkdirSync(tmpDir, { recursive: true })
  const safeName = name.replace(/[/@]/g, '_')
  const tgzFile = path.join(tmpDir, `${safeName}.tgz`)

  // 下载 tgz
  if (global.broadcastOutput) global.broadcastOutput(`[插件] 正在从 CDN 下载 ${name}...`)
  if (global.broadcastOutput) global.broadcastOutput(`[插件] ${tgzUrl}`)
  await downloadFile(tgzUrl, tgzFile)
  if (global.broadcastOutput) global.broadcastOutput(`[插件] 下载完成，正在安装...`)

  // 用 openclaw plugins install <local-tgz-path> 安装本地包
  const output = await runOpenClawCmd(['plugins', 'install', tgzFile], 120000)
  // 清理临时文件
  try { fs.unlinkSync(tgzFile) } catch { /* ignore */ }
  return output
}

// GET /api/plugins/source - 获取当前下载源配置
router.get('/source', (req, res) => {
  res.json(getDownloadConfig())
})

// POST /api/plugins/source - 切换下载源
router.post('/source', (req, res) => {
  const { source, cdnBaseUrl } = req.body
  if (!source || !['npm', 'cdn'].includes(source)) {
    return res.json({ success: false, message: '无效的下载源，可选: npm / cdn' })
  }
  const cfg = readAppConfig()
  cfg.download = cfg.download || {}
  cfg.download.source = source
  if (cdnBaseUrl && typeof cdnBaseUrl === 'string') {
    cfg.download.cdnBaseUrl = cdnBaseUrl.replace(/\/+$/, '')
  }
  saveAppConfig(cfg)
  res.json({ success: true, message: `已切换到 ${source === 'cdn' ? 'CDN 加速源' : 'npm 官方源'}` })
})

// GET /api/plugins - 列出已安装插件
router.get('/', async (req, res) => {
  try {
    const output = await runOpenClawCmd(['plugins', 'list'])
    // 解析输出（每行一个插件，格式类似 "name@version - description"）
    const plugins = []
    for (const line of output.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('─') || trimmed.startsWith('Installed') || trimmed.startsWith('No ')) continue
      // 尝试匹配 "name@version" 或 "name"
      const m = trimmed.match(/^([^\s@]+)(?:@([^\s]+))?\s*(?:[-–]\s*(.*))?/)
      if (m) {
        plugins.push({ name: m[1], version: m[2] || '', description: m[3] || '' })
      }
    }
    res.json({ success: true, plugins })
  } catch (e) {
    res.json({ success: true, plugins: [], note: e.message })
  }
})

// GET /api/plugins/recommended - 推荐插件列表
router.get('/recommended', (req, res) => {
  res.json({ plugins: RECOMMENDED_PLUGINS })
})

// POST /api/plugins/install - 安装插件
router.post('/install', async (req, res) => {
  const { name } = req.body
  if (!name || typeof name !== 'string') {
    return res.json({ success: false, message: '缺少插件名称' })
  }
  // 安全校验：只允许 npm 包名格式
  if (!/^@?[\w-]+(?:\/[\w.-]+)?$/.test(name)) {
    return res.json({ success: false, message: '无效的插件名称' })
  }

  const { source } = getDownloadConfig()

  try {
    if (global.broadcastOutput) global.broadcastOutput(`[插件] 正在安装 ${name}（${source === 'cdn' ? 'CDN 加速' : 'npm 源'}）...`)

    let output
    if (source === 'cdn') {
      output = await installFromCdn(name)
    } else {
      output = await runOpenClawCmd(['plugins', 'install', name], 120000)
    }

    if (global.broadcastOutput) global.broadcastOutput(`[插件] ${name} 安装完成`)
    res.json({ success: true, message: `${name} 安装成功`, output })
  } catch (e) {
    if (global.broadcastOutput) global.broadcastOutput(`[插件] ${name} 安装失败: ${e.message}`)
    res.json({ success: false, message: e.message })
  }
})

module.exports = router

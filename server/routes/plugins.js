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
      if (code === 0) return resolve(stdout)
      // plugins install 可能退出码非0但实际安装成功（只是有 warnings）
      // 仅当 stderr 包含真正致命错误时才 reject
      const combined = stderr + stdout
      if (args[0] === 'plugins' && args[1] === 'install' && !combined.includes('Cannot find module') && !combined.includes('ENOENT')) {
        return resolve(combined)
      }
      reject(new Error(stderr || stdout || `退出码 ${code}`))
    })
    proc.on('error', reject)
    setTimeout(() => { try { proc.kill() } catch {} reject(new Error('执行超时')) }, timeout)
  })
}

/** 推荐插件列表（OpenClaw 官方 + 社区常用） */
const RECOMMENDED_PLUGINS = [
  // ─── 消息渠道插件 ───
  {
    name: '@icesword760/openclaw-wechat',
    displayName: '微信集成',
    icon: '💬',
    desc: '微信消息监控、自动回复、群管理（WeChatPadPro 协议）',
    category: 'channel'
  },
  {
    name: '@openclaw/feishu',
    displayName: '飞书',
    icon: '🐦',
    desc: '飞书/Lark 消息通道，支持单聊、群聊 AI 对话',
    category: 'channel'
  },
  {
    name: '@larksuite/openclaw-lark',
    displayName: 'Lark（飞书国际版）',
    icon: '🕊️',
    desc: 'Lark/飞书官方出品，支持 Lark 全功能消息集成',
    category: 'channel'
  },
  {
    name: '@wecom/wecom-openclaw-plugin',
    displayName: '企业微信',
    icon: '🏢',
    desc: '企业微信官方出品，应用消息、群机器人 AI 对话',
    category: 'channel'
  },
  {
    name: '@openclaw/discord',
    displayName: 'Discord',
    icon: '🎮',
    desc: 'Discord 服务器/频道 AI 机器人',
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
    desc: 'Matrix 去中心化通信协议集成',
    category: 'channel'
  },
  {
    name: '@openclaw/nostr',
    displayName: 'Nostr',
    icon: '📡',
    desc: 'Nostr 去中心化加密 DM 通道',
    category: 'channel'
  },
  {
    name: '@openclaw/bluebubbles',
    displayName: 'iMessage',
    icon: '🍎',
    desc: 'BlueBubbles iMessage 桥接（需 macOS）',
    category: 'channel'
  },
  {
    name: '@openclaw/voice-call',
    displayName: '语音通话',
    icon: '📞',
    desc: 'AI 语音通话能力，实时语音交互',
    category: 'channel'
  },
  // ─── 工具/技能插件 ───
  {
    name: '@ollama/openclaw-web-search',
    displayName: '网页搜索',
    icon: '🔍',
    desc: 'AI 在对话中搜索互联网获取实时信息（Ollama 出品）',
    category: 'skill'
  },
  {
    name: '@memwyre/openclaw-plugin',
    displayName: '持久记忆',
    icon: '🧠',
    desc: 'AI 长期记忆存储，跨会话记住用户偏好和上下文',
    category: 'skill'
  },
  {
    name: '@agentseo/openclaw-plugin',
    displayName: 'SEO 工具',
    icon: '📈',
    desc: 'AI SEO 分析与优化工具集',
    category: 'skill'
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
/** 清理 extensions 下残留的 stage 目录 */
function cleanStaleStages() {
  const extDir = path.join(OPENCLAW_HOME, 'extensions')
  if (!fs.existsSync(extDir)) return
  for (const name of fs.readdirSync(extDir)) {
    if (name.startsWith('.openclaw-install-stage-')) {
      try { fs.rmSync(path.join(extDir, name), { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
}

async function installFromCdn(name) {
  const { cdnBaseUrl } = getDownloadConfig()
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

  // 安装前: 清理残留 stage 目录，避免 "plugin already exists" / duplicate 错误
  cleanStaleStages()

  // 用 openclaw plugins install <local-tgz-path> 安装本地包
  try {
    const output = await runOpenClawCmd(['plugins', 'install', tgzFile], 120000)
    try { fs.unlinkSync(tgzFile) } catch {}
    return output
  } catch (installErr) {
    // 如果报 "plugin already exists"，删除旧目录后重试一次
    if (installErr.message && installErr.message.includes('plugin already exists')) {
      const extDir = path.join(OPENCLAW_HOME, 'extensions')
      // 从包名推断插件目录名（@icesword760/openclaw-wechat → 去掉 scope 和 openclaw- 前缀）
      const shortName = name.split('/').pop().replace(/^openclaw-/, '')
      const oldDir = path.join(extDir, shortName)
      if (fs.existsSync(oldDir)) {
        if (global.broadcastOutput) global.broadcastOutput(`[插件] 删除旧版本 ${shortName}，重新安装...`)
        fs.rmSync(oldDir, { recursive: true, force: true })
      }
      cleanStaleStages()
      const output = await runOpenClawCmd(['plugins', 'install', tgzFile], 120000)
      try { fs.unlinkSync(tgzFile) } catch {}
      return output
    }
    try { fs.unlinkSync(tgzFile) } catch {}
    throw installErr
  }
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

// GET /api/plugins - 列出已安装插件（直接扫描文件系统，避免 CLI 输出解析不稳定）
router.get('/', async (req, res) => {
  try {
    const extDir = path.join(OPENCLAW_HOME, 'extensions')
    const plugins = []
    if (fs.existsSync(extDir)) {
      for (const name of fs.readdirSync(extDir)) {
        // 跳过隐藏目录（如 .openclaw-install-stage-*）
        if (name.startsWith('.')) continue
        const pluginDir = path.join(extDir, name)
        if (!fs.statSync(pluginDir).isDirectory()) continue
        const pkgPath = path.join(pluginDir, 'package.json')
        const manifestPath = path.join(pluginDir, 'openclaw.plugin.json')
        let version = '', description = ''
        if (fs.existsSync(pkgPath)) {
          try {
            const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
            version = pkg.version || ''
            description = pkg.description || ''
          } catch { /* ignore */ }
        }
        if (!description && fs.existsSync(manifestPath)) {
          try {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
            description = manifest.description || manifest.id || ''
          } catch { /* ignore */ }
        }
        plugins.push({ name, version, description })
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

    // 安装前清理残留 stage 目录
    cleanStaleStages()

    let output
    if (source === 'cdn') {
      try {
        output = await installFromCdn(name)
      } catch (cdnErr) {
        // CDN 404 / 下载失败 → 自动回退到 npm 安装
        const is404 = cdnErr.message && (cdnErr.message.includes('404') || cdnErr.message.includes('403') || cdnErr.message.includes('Not Found'))
        if (global.broadcastOutput) global.broadcastOutput(`[插件] CDN 下载失败${is404 ? '（资源不存在）' : ''}，自动切换到 npm 安装...`)
        cleanStaleStages()
        output = await runOpenClawCmd(['plugins', 'install', name], 120000)
      }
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

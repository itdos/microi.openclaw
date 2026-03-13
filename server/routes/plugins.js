/**
 * OpenClaw 插件管理（openclaw plugins list/install）
 */
const express = require('express')
const router = express.Router()
const { spawn } = require('child_process')
const { getNodePath, getNpxPath, BUNDLED_NODE_DIR, getBundledOpenClawCliPath } = require('../utils')
const path = require('path')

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
    if (bundledCli) {
      proc = spawn(nodePath, [bundledCli, ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath },
        shell: false
      })
    } else if (npxPath) {
      proc = spawn(npxPath, ['--no-install', 'openclaw', ...args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath },
        shell: true
      })
    } else {
      return reject(new Error('未检测到 OpenClaw CLI'))
    }

    let stdout = '', stderr = ''
    proc.stdout.on('data', d => stdout += d.toString())
    proc.stderr.on('data', d => stderr += d.toString())
    proc.on('close', code => {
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
  try {
    if (global.broadcastOutput) global.broadcastOutput(`[插件] 正在安装 ${name}...`)
    const output = await runOpenClawCmd(['plugins', 'install', name], 120000)
    if (global.broadcastOutput) global.broadcastOutput(`[插件] ${name} 安装完成`)
    res.json({ success: true, message: `${name} 安装成功`, output })
  } catch (e) {
    if (global.broadcastOutput) global.broadcastOutput(`[插件] ${name} 安装失败: ${e.message}`)
    res.json({ success: false, message: e.message })
  }
})

module.exports = router

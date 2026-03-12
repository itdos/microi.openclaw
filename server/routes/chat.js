/**
 * AI 对话代理路由
 * 将前端聊天请求转发到 OpenClaw Gateway 或直接调用 LLM API
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const http = require('http')
const https = require('https')
const { OPENCLAW_HOME } = require('../utils')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

/**
 * 从配置中读取当前 LLM 信息
 */
function getModelConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return null
    const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'))
    const profiles = config.auth?.profiles || {}
    const profileKey = Object.keys(profiles)[0]
    if (!profileKey) return null
    const profile = profiles[profileKey]
    const model = config.agents?.defaults?.model?.primary || ''
    return {
      provider: profile.provider || 'openai',
      apiKey: profile.apiKey || '',
      baseUrl: profile.baseUrl || '',
      model: model.includes('/') ? model.split('/').pop() : model
    }
  } catch { return null }
}

/**
 * 根据 provider 确定 base URL
 */
function resolveBaseUrl(cfg) {
  if (cfg.baseUrl) return cfg.baseUrl.replace(/\/$/, '')
  switch (cfg.provider) {
    case 'deepseek': return 'https://api.deepseek.com'
    case 'openai': return 'https://api.openai.com'
    case 'anthropic': return 'https://api.anthropic.com'
    default: return 'https://api.openai.com'
  }
}

// POST /api/chat - 对话请求（SSE 流式）
router.post('/', async (req, res) => {
  const { message, history } = req.body
  if (!message) return res.status(400).json({ message: '消息不能为空' })

  const cfg = getModelConfig()
  if (!cfg || !cfg.apiKey) {
    return res.status(400).json({ message: '请先在配置页面设置 API Key' })
  }

  const baseUrl = resolveBaseUrl(cfg)
  const url = `${baseUrl}/v1/chat/completions`

  const messages = []
  if (history && Array.isArray(history)) {
    // 只取最近的上下文
    for (const h of history.slice(-18)) {
      if (h.role === 'user' || h.role === 'assistant') {
        messages.push({ role: h.role, content: h.content })
      }
    }
  }
  // 确保最后一条是当前用户消息
  if (!messages.length || messages[messages.length - 1].content !== message) {
    messages.push({ role: 'user', content: message })
  }

  const body = JSON.stringify({
    model: cfg.model || 'deepseek-chat',
    messages,
    stream: true
  })

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${cfg.apiKey}`
  }

  // Anthropic 使用不同的 header
  if (cfg.provider === 'anthropic') {
    headers['x-api-key'] = cfg.apiKey
    headers['anthropic-version'] = '2023-06-01'
    delete headers['Authorization']
  }

  try {
    const parsedUrl = new URL(url)
    const transport = parsedUrl.protocol === 'https:' ? https : http

    const proxyReq = transport.request({
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'POST',
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) }
    }, (proxyRes) => {
      const ct = proxyRes.headers['content-type'] || ''

      if (ct.includes('text/event-stream') || proxyRes.statusCode === 200 && body.includes('"stream":true')) {
        // 流式转发
        res.setHeader('Content-Type', 'text/event-stream')
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('Connection', 'keep-alive')
        proxyRes.pipe(res)
      } else {
        // 非流式 - 收集完整 body 再返回
        let data = ''
        proxyRes.on('data', chunk => { data += chunk })
        proxyRes.on('end', () => {
          res.setHeader('Content-Type', 'application/json')
          if (proxyRes.statusCode >= 400) {
            try {
              const err = JSON.parse(data)
              res.status(proxyRes.statusCode).json({ message: err.error?.message || err.message || data })
            } catch {
              res.status(proxyRes.statusCode).json({ message: data })
            }
          } else {
            res.status(proxyRes.statusCode).end(data)
          }
        })
      }
    })

    proxyReq.on('error', (e) => {
      if (!res.headersSent) {
        res.status(502).json({ message: `连接 AI 服务失败: ${e.message}` })
      }
    })

    proxyReq.write(body)
    proxyReq.end()
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ message: e.message })
    }
  }
})

module.exports = router

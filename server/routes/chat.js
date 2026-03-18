/**
 * AI 对话代理路由
 * 优先通过 OpenClaw Gateway 转发（支持工具调用 / Agent 模式），
 * Gateway 未运行时回退到直连 LLM API（纯对话）
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const http = require('http')
const https = require('https')
const { OPENCLAW_HOME } = require('../utils')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

/** 读取完整配置 */
function readConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return null
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'))
  } catch { return null }
}

// provider → 默认 base URL
const PROVIDER_BASE_URL = {
  deepseek: 'https://api.deepseek.com',
  openai: 'https://api.openai.com',
  anthropic: 'https://api.anthropic.com',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode',
  ollama: 'http://localhost:11434'
}

/** 从配置中读取 LLM 信息（优先从 models.providers 读取） */
function getModelConfig(config) {
  if (!config) return null
  const model = config.agents?.defaults?.model?.primary || ''
  if (!model) return null

  // 从 model 名提取 provider
  const provider = model.includes('/') ? model.split('/')[0] : 'deepseek'
  const shortModel = model.includes('/') ? model.split('/').slice(1).join('/') : model

  // 优先从 models.providers 读取 apiKey 和 baseUrl（OpenClaw 标准格式）
  const provCfg = config.models?.providers?.[provider]
  let apiKey = ''
  let baseUrl = ''
  if (provCfg) {
    apiKey = provCfg.apiKey || ''
    baseUrl = provCfg.baseUrl || ''
  }

  // 兼容旧配置：从 env.vars 回退
  if (!apiKey) {
    const envVars = config.env?.vars || {}
    const envKeyMap = { deepseek: 'DEEPSEEK_API_KEY', openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', qwen: 'QWEN_PORTAL_API_KEY' }
    apiKey = envVars[envKeyMap[provider]] || Object.values(envVars).find(v => typeof v === 'string' && v.startsWith('sk-')) || ''
  }

  return {
    provider,
    apiKey,
    baseUrl,
    model: shortModel,
    fullModel: model
  }
}

/** 获取 Gateway 端口 */
function getGatewayPort(config) {
  return config?.gateway?.port || 18789
}

/** 检查 Gateway 是否在运行 */
function isGatewayRunning() {
  const pi = global.getOpenClawProcess ? global.getOpenClawProcess() : null
  return pi && pi.running
}

/** 根据 provider 确定 base URL（直连模式） */
function resolveBaseUrl(cfg) {
  let url = cfg.baseUrl || PROVIDER_BASE_URL[cfg.provider] || 'https://api.openai.com'
  // 去除末尾斜杠和 /v1 后缀，因为 chatDirectLLM 会自己拼 /v1/chat/completions
  return url.replace(/\/+$/, '').replace(/\/v1$/, '')
}

/** 通过 OpenClaw Gateway 发送（支持工具调用 / Agent） */
function chatViaGateway(gatewayPort, messages, model, gatewayToken, res, options = {}) {
  const reqBody = { model: model || 'deepseek/deepseek-chat', messages, stream: true }
  if (options.temperature !== undefined) reqBody.temperature = options.temperature
  if (options.maxTokens) reqBody.max_tokens = options.maxTokens
  const body = JSON.stringify(reqBody)

  const proxyReq = http.request({
    hostname: '127.0.0.1',
    port: gatewayPort,
    path: '/v1/chat/completions',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${gatewayToken}`,
      'Content-Length': Buffer.byteLength(body)
    }
  }, (proxyRes) => {
    if (proxyRes.statusCode >= 400) {
      let data = ''
      proxyRes.on('data', chunk => { data += chunk })
      proxyRes.on('end', () => {
        if (res.headersSent) return
        if (proxyRes.statusCode === 404) {
          res.status(502).json({
            message: 'Gateway 的 Chat Completions 端点未启用。\n请在「配置编辑」保存一次配置（自动启用），然后重启 Gateway。'
          })
        } else {
          try {
            const err = JSON.parse(data)
            res.status(proxyRes.statusCode).json({ message: err.error?.message || err.message || data })
          } catch {
            res.status(proxyRes.statusCode).json({ message: data || 'Gateway 请求失败' })
          }
        }
      })
      return
    }
    // 流式转发
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    proxyRes.pipe(res)
  })

  proxyReq.on('error', (e) => {
    if (!res.headersSent) {
      res.status(502).json({ message: `Gateway 连接失败 (localhost:${gatewayPort}): ${e.message}` })
    }
  })

  proxyReq.write(body)
  proxyReq.end()
}

/** 直连 LLM API（Gateway 未运行时回退） */
function chatDirectLLM(cfg, messages, res, options = {}) {
  const baseUrl = resolveBaseUrl(cfg)
  const url = `${baseUrl}/v1/chat/completions`
  const reqBody = { model: cfg.model || 'deepseek-chat', messages, stream: true }
  if (options.temperature !== undefined) reqBody.temperature = options.temperature
  if (options.maxTokens) reqBody.max_tokens = options.maxTokens
  const body = JSON.stringify(reqBody)

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${cfg.apiKey}`
  }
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

      if (ct.includes('text/event-stream') || proxyRes.statusCode === 200) {
        res.setHeader('Content-Type', 'text/event-stream')
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('Connection', 'keep-alive')
        proxyRes.pipe(res)
      } else {
        let data = ''
        proxyRes.on('data', chunk => { data += chunk })
        proxyRes.on('end', () => {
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
}

// POST /api/chat - 对话请求（SSE 流式）
router.post('/', async (req, res) => {
  const { message, history, systemPrompt, temperature, maxTokens } = req.body
  if (!message) return res.status(400).json({ message: '消息不能为空' })

  const config = readConfig()
  const cfg = getModelConfig(config)
  if (!cfg || !cfg.apiKey) {
    return res.status(400).json({ message: '请先在配置页面设置 API Key' })
  }

  const messages = []
  // 系统提示词
  if (systemPrompt) {
    messages.push({ role: 'system', content: systemPrompt })
  }
  if (history && Array.isArray(history)) {
    for (const h of history.slice(-18)) {
      if (h.role === 'user' || h.role === 'assistant') {
        messages.push({ role: h.role, content: h.content })
      }
    }
  }
  if (!messages.length || messages[messages.length - 1].content !== message) {
    messages.push({ role: 'user', content: message })
  }

  try {
    if (isGatewayRunning()) {
      // Gateway 运行中 → Agent 模式（支持工具调用：执行命令、读写文件等）
      const gatewayPort = getGatewayPort(config)
      const gatewayToken = config?.gateway?.auth?.token || ''
      chatViaGateway(gatewayPort, messages, cfg.fullModel || cfg.model, gatewayToken, res, { temperature, maxTokens })
    } else {
      // Gateway 未运行 → 直连 LLM（纯对话，无工具能力）
      chatDirectLLM(cfg, messages, res, { temperature, maxTokens })
    }
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ message: e.message })
    }
  }
})

// GET /api/chat/mode - 返回当前对话模式
router.get('/mode', (req, res) => {
  res.json({
    gateway: isGatewayRunning(),
    mode: isGatewayRunning() ? 'agent' : 'direct'
  })
})

module.exports = router

/**
 * 定时任务步骤执行器
 * 每个执行器接收 (config, vars) 返回结果（可存入 vars）
 */
const http = require('http')
const https = require('https')
const fs = require('fs')
const path = require('path')
const { OPENCLAW_HOME } = require('../utils')
const { readAppConfig } = require('../app-config')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

function readOpenClawConfig() {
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

function getModelConfig(config) {
  if (!config) return null
  const model = config.agents?.defaults?.model?.primary || ''
  if (!model) return null
  const provider = model.includes('/') ? model.split('/')[0] : 'deepseek'
  const shortModel = model.includes('/') ? model.split('/').slice(1).join('/') : model
  const provCfg = config.models?.providers?.[provider]
  let apiKey = '', baseUrl = ''
  if (provCfg) { apiKey = provCfg.apiKey || ''; baseUrl = provCfg.baseUrl || '' }
  if (!apiKey) {
    const envVars = config.env?.vars || {}
    const envKeyMap = { deepseek: 'DEEPSEEK_API_KEY', openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', qwen: 'QWEN_PORTAL_API_KEY' }
    apiKey = envVars[envKeyMap[provider]] || ''
  }
  if (!baseUrl) baseUrl = PROVIDER_BASE_URL[provider] || 'https://api.openai.com'
  return { provider, apiKey, baseUrl: baseUrl.replace(/\/+$/, '').replace(/\/v1$/, ''), model: shortModel }
}

// ─── AI 内容生成 ───
async function aiGenerate(config) {
  const clawConfig = readOpenClawConfig()
  const mc = getModelConfig(clawConfig)
  if (!mc || !mc.apiKey) throw new Error('未配置 AI 模型或 API Key')

  const gatewayPort = clawConfig?.gateway?.port || 18789
  const prompt = config.prompt || '请写一篇技术博客'

  // 优先 Gateway，回退直连
  const useGateway = !!global.getOpenClawProcess?.()?.running
  const url = useGateway
    ? `http://127.0.0.1:${gatewayPort}/v1/chat/completions`
    : `${mc.baseUrl}/v1/chat/completions`

  const model = useGateway ? (clawConfig.agents?.defaults?.model?.primary || 'deepseek/deepseek-chat') : mc.model
  const body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: false })

  const headers = { 'Content-Type': 'application/json' }
  if (useGateway) {
    headers['Authorization'] = `Bearer ${clawConfig.gateway?.auth?.token || ''}`
  } else if (mc.provider === 'anthropic') {
    headers['x-api-key'] = mc.apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else {
    headers['Authorization'] = `Bearer ${mc.apiKey}`
  }

  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url)
    const client = parsedUrl.protocol === 'https:' ? https : http
    const req = client.request(url, { method: 'POST', headers, timeout: 120000 }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const json = JSON.parse(data)
          if (json.error) return reject(new Error(json.error.message || JSON.stringify(json.error)))
          const content = json.choices?.[0]?.message?.content || ''
          resolve(content)
        } catch { reject(new Error('AI 响应解析失败: ' + data.slice(0, 200))) }
      })
    })
    req.on('error', e => reject(new Error('AI 请求失败: ' + e.message)))
    req.on('timeout', () => { req.destroy(); reject(new Error('AI 请求超时')) })
    req.write(body)
    req.end()
  })
}

// ─── 浏览器自动化 ───
async function browserAction(config) {
  const clawConfig = readOpenClawConfig()
  if (!clawConfig) throw new Error('未找到 OpenClaw 配置文件')

  // 检查 Gateway 是否运行（浏览器操作必须通过 Gateway）
  const gwInfo = global.getOpenClawProcess?.()
  if (!gwInfo?.running) throw new Error('Gateway 未运行，浏览器自动化需要先启动 Gateway 服务')

  // 检查浏览器配置（建议有头模式以保持登录态）
  const browserCfg = clawConfig.browser || {}
  if (browserCfg.headless) {
    if (global.broadcastLog) global.broadcastLog('[定时任务] ⚠️ 浏览器使用无头模式，可能无法保持登录态。建议在配置中将 headless 设为 false')
  }

  const gatewayPort = clawConfig?.gateway?.port || 18789
  const instruction = config.instruction || ''
  if (!instruction) throw new Error('缺少浏览器操作指令')

  // 通过 Gateway Agent 调用浏览器工具
  const model = clawConfig?.agents?.defaults?.model?.primary || 'deepseek/deepseek-chat'
  const body = JSON.stringify({
    model,
    messages: [{ role: 'user', content: instruction }],
    stream: false
  })

  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1', port: gatewayPort,
      path: '/v1/chat/completions', method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${clawConfig?.gateway?.auth?.token || ''}`,
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: 300000
    }, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        try {
          const json = JSON.parse(data)
          if (json.error) return reject(new Error(json.error.message || '浏览器操作失败'))
          resolve(json.choices?.[0]?.message?.content || '完成')
        } catch { reject(new Error('浏览器操作响应解析失败')) }
      })
    })
    req.on('error', e => reject(new Error('Gateway 连接失败: ' + e.message)))
    req.on('timeout', () => { req.destroy(); reject(new Error('浏览器操作超时')) })
    req.write(body)
    req.end()
  })
}

// ─── HTTP 请求 ───
async function httpRequest(config) {
  const url = config.url
  if (!url) throw new Error('缺少请求 URL')
  const method = (config.method || 'GET').toUpperCase()
  const reqHeaders = config.headers || {}
  const bodyData = config.body || ''

  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url)
    const client = parsedUrl.protocol === 'https:' ? https : http
    const options = { method, headers: reqHeaders, timeout: 30000 }
    if (bodyData && typeof bodyData === 'object') {
      options.headers['Content-Type'] = 'application/json'
    }

    const req = client.request(url, options, (res) => {
      let data = ''
      res.on('data', c => data += c)
      res.on('end', () => {
        resolve({ status: res.statusCode, body: data })
      })
    })
    req.on('error', e => reject(new Error('HTTP 请求失败: ' + e.message)))
    req.on('timeout', () => { req.destroy(); reject(new Error('HTTP 请求超时')) })
    if (bodyData) req.write(typeof bodyData === 'object' ? JSON.stringify(bodyData) : bodyData)
    req.end()
  })
}

// ─── 消息推送 ───
async function channelNotify(config) {
  const message = config.message || ''
  if (!message) throw new Error('缺少推送消息内容')
  const platform = config.platform || 'feishu'

  if (global.broadcastLog) {
    global.broadcastLog(`[定时任务] 消息推送 → ${platform}: ${message.slice(0, 100)}`)
  }

  // 飞书：真实发送消息
  if (platform === 'feishu') {
    try {
      const feishuPoll = require('../services/feishu-poll')
      const token = await feishuPoll.getTenantToken()
      // 获取会话列表，向第一个单聊发送（或可在 config 中指定 chatId）
      const chatId = config.chatId
      if (chatId) {
        await feishuPoll.sendMessage(chatId, message)
        return { platform, sent: true, chatId, preview: message.slice(0, 200) }
      }
      // 未指定 chatId，尝试获取机器人的第一个单聊会话
      const { feishuRequest } = feishuPoll
      const chatRes = await feishuRequest('GET', '/im/v1/chats?page_size=5', null, token)
      const chats = (chatRes?.data?.items || []).filter(c => c.chat_type === 'p2p')
      if (chats.length > 0) {
        await feishuPoll.sendMessage(chats[0].chat_id, message)
        return { platform, sent: true, chatId: chats[0].chat_id, preview: message.slice(0, 200) }
      }
      if (global.broadcastLog) global.broadcastLog(`[定时任务] 飞书：未找到可用的单聊会话，消息仅记录日志`)
      return { platform, sent: false, reason: '未找到飞书单聊会话', preview: message.slice(0, 200) }
    } catch (e) {
      if (global.broadcastLog) global.broadcastLog(`[定时任务] 飞书发送失败: ${e.message}，消息仅记录日志`)
      return { platform, sent: false, error: e.message, preview: message.slice(0, 200) }
    }
  }

  // 其他平台暂时只记录日志
  return { platform, sent: false, reason: '该平台暂未对接真实消息发送', preview: message.slice(0, 200) }
}

// ─── 延时 ───
async function delay(config) {
  const ms = (config.seconds || 5) * 1000
  await new Promise(r => setTimeout(r, ms))
  return { delayed: ms }
}

// ─── 条件判断 ───
async function condition(config, vars) {
  const varName = config.variable || ''
  const op = config.operator || 'exists'
  const expected = config.value || ''
  const val = vars[varName]

  switch (op) {
    case 'exists': return { pass: val != null && val !== '' }
    case 'equals': return { pass: String(val) === String(expected) }
    case 'contains': return { pass: String(val || '').includes(expected) }
    case 'not-empty': return { pass: val != null && val !== '' }
    default: return { pass: true }
  }
}

// ─── 注册所有执行器 ───
function registerAll(engine) {
  engine.registerExecutor('ai-generate', aiGenerate)
  engine.registerExecutor('browser-action', browserAction)
  engine.registerExecutor('http-request', httpRequest)
  engine.registerExecutor('channel-notify', channelNotify)
  engine.registerExecutor('delay', delay)
  engine.registerExecutor('condition', condition)
}

module.exports = { registerAll }

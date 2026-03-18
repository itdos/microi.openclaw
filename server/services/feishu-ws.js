/**
 * 飞书长连接（WebSocket）服务
 * 通过 WebSocket 实时接收飞书消息事件，无需公网 IP
 * 飞书开放平台 → 应用 → 事件订阅 → 选择「长连接」模式
 */
const https = require('https')
const WebSocket = require('ws')
const { readAppConfig, saveAppConfig } = require('../app-config')
const feishuPoll = require('./feishu-poll')

let wsClient = null
let reconnectTimer = null
let heartbeatTimer = null
let isRunning = false

/**
 * 获取 WebSocket 连接端点
 * POST https://open.feishu.cn/callback/ws/endpoint
 * 注意：此端点不在 /open-apis 前缀下，需直接请求
 */
async function getWsEndpoint() {
  const token = await feishuPoll.getTenantToken()
  const res = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'open.feishu.cn',
      path: '/callback/ws/endpoint',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      timeout: 15000
    }, (resp) => {
      let buf = ''
      resp.on('data', c => buf += c)
      resp.on('end', () => {
        try {
          const json = JSON.parse(buf)
          if (json.code !== 0 && json.code !== undefined) {
            return reject(new Error(`飞书 API 错误 [${json.code}]: ${json.msg || buf.slice(0, 200)}`))
          }
          resolve(json)
        } catch {
          reject(new Error(`飞书长连接端点响应解析失败 (HTTP ${resp.statusCode}): ${buf.slice(0, 300)}`))
        }
      })
    })
    req.on('error', e => reject(new Error('飞书长连接端点请求失败: ' + e.message)))
    req.on('timeout', () => { req.destroy(); reject(new Error('飞书长连接端点请求超时')) })
    req.end()
  })
  if (!res?.data?.URL) {
    throw new Error('飞书未返回 WebSocket 端点，请确认应用已开启「长连接」订阅模式')
  }
  return {
    url: res.data.URL,
    clientConfig: res.data.ClientConfig || {}
  }
}

/**
 * 处理飞书 WebSocket 事件消息
 */
async function handleEvent(data) {
  try {
    // 飞书 WS 消息格式: { header: { event_type, ... }, event: { message: { ... } } }
    const header = data.header || {}
    const eventType = header.event_type

    if (global.broadcastLog) global.broadcastLog(`[飞书WS] 收到事件: ${eventType}`)

    if (eventType === 'im.message.receive_v1') {
      const msg = data.event?.message
      if (!msg) return

      // 提取文本
      let text = ''
      if (msg.message_type === 'text') {
        try {
          const content = JSON.parse(msg.content || '{}')
          text = content.text || ''
        } catch {}
      }

      if (!text.trim()) return

      const chatId = msg.chat_id
      const senderName = data.event?.sender?.sender_id?.open_id || '用户'
      const chatType = msg.chat_type // p2p / group

      // 检查是否要处理群消息
      const appCfg = readAppConfig()
      const feishuWs = appCfg.feishuWs || {}
      if (chatType === 'group' && !feishuWs.includeGroup) return

      // 群聊中只响应 @机器人 的消息
      if (chatType === 'group') {
        const mentions = data.event?.message?.mentions || []
        const isMentioned = mentions.some(m => m.key === '@_all' || m.id?.app_id)
        if (!isMentioned) return
        // 去掉 @机器人 的文本
        text = text.replace(/@_\w+/g, '').trim()
        if (!text) return
      }

      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 消息 [${chatType}]: ${text.slice(0, 80)}`)

      // AI 处理并回复 —— 复用 feishu-poll 中的 processMessageWithAI
      await feishuPoll.processMessageWithAI(chatId, text, senderName)
    }
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[飞书WS] 事件处理失败: ${e.message}`)
  }
}

/**
 * 建立 WebSocket 连接
 */
async function connect() {
  if (wsClient) {
    try { wsClient.close() } catch {}
    wsClient = null
  }

  try {
    const { url, clientConfig } = await getWsEndpoint()
    const reconnectCount = clientConfig.ReconnectCount || 10
    const reconnectInterval = clientConfig.ReconnectInterval || 3
    const reconnectNonce = clientConfig.ReconnectNonce || 0

    if (global.broadcastLog) global.broadcastLog(`[飞书WS] 正在连接: ${url.slice(0, 60)}...`)

    wsClient = new WebSocket(url, {
      headers: { 'User-Agent': 'Microi.OpenClaw/1.4' }
    })

    wsClient.on('open', () => {
      if (global.broadcastLog) global.broadcastLog('[飞书WS] ✅ 已连接')
      // 启动心跳
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      heartbeatTimer = setInterval(() => {
        if (wsClient?.readyState === WebSocket.OPEN) {
          wsClient.ping()
        }
      }, 30000)
    })

    wsClient.on('message', (raw) => {
      try {
        const data = JSON.parse(raw.toString())

        // 心跳 pong
        if (data.type === 'pong') return

        // 飞书 WS 协议：先收到 connect 确认
        if (data.type === 'connect') {
          if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接确认，service_id: ${data.service_id || 'N/A'}`)
          return
        }

        // 事件消息
        if (data.header?.event_type) {
          handleEvent(data)
        }
      } catch (e) {
        if (global.broadcastLog) global.broadcastLog(`[飞书WS] 消息解析失败: ${e.message}`)
      }
    })

    wsClient.on('close', (code, reason) => {
      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接关闭 (${code})${reason ? ': ' + reason : ''}`)
      if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null }

      // 自动重连
      if (isRunning) {
        const delay = (reconnectInterval + Math.random() * reconnectNonce) * 1000
        if (global.broadcastLog) global.broadcastLog(`[飞书WS] ${(delay / 1000).toFixed(1)}s 后重连...`)
        reconnectTimer = setTimeout(() => connect().catch(e => {
          if (global.broadcastLog) global.broadcastLog(`[飞书WS] 重连失败: ${e.message}`)
        }), delay)
      }
    })

    wsClient.on('error', (err) => {
      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接错误: ${err.message}`)
    })

  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接失败: ${e.message}`)
    // 重连
    if (isRunning) {
      reconnectTimer = setTimeout(() => connect().catch(() => {}), 5000)
    }
    throw e
  }
}

/** 启动长连接 */
async function start() {
  if (isRunning) return
  isRunning = true
  if (global.broadcastLog) global.broadcastLog('[飞书WS] 长连接服务启动')
  await connect()
}

/** 停止长连接 */
function stop() {
  isRunning = false
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null }
  if (wsClient) {
    try { wsClient.close() } catch {}
    wsClient = null
  }
  if (global.broadcastLog) global.broadcastLog('[飞书WS] 长连接服务已停止')
}

/** 获取状态 */
function getStatus() {
  const appCfg = readAppConfig()
  const feishuWs = appCfg.feishuWs || {}
  return {
    running: isRunning && wsClient?.readyState === WebSocket.OPEN,
    connecting: isRunning && wsClient?.readyState === WebSocket.CONNECTING,
    enabled: feishuWs.enabled || false,
    includeGroup: feishuWs.includeGroup || false
  }
}

/** 服务启动时自动连接 */
function autoStart() {
  const appCfg = readAppConfig()
  const feishuWs = appCfg.feishuWs || {}
  const feishuCfg = (appCfg.channels || {}).feishu || {}
  if (feishuWs.enabled && feishuCfg.appId && feishuCfg.appSecret) {
    start().catch(e => {
      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 自动启动失败: ${e.message}`)
    })
  }
}

// 导出 processMessageWithAI 供外部使用
feishuPoll.processMessageWithAI = feishuPoll.processMessageWithAI

module.exports = { start, stop, getStatus, autoStart }

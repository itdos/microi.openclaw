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
let isRunning = false
let botOpenId = '' // 缓存机器人 open_id，用于群消息 @判断

/**
 * 获取 WebSocket 连接端点
 * POST https://open.feishu.cn/callback/ws/endpoint
 * 注意：此端点不在 /open-apis 前缀下，需直接请求
 */
async function getWsEndpoint() {
  // 长连接端点需要 app_access_token（非 tenant_access_token）
  const token = await feishuPoll.getAppToken()
  const appCfg = readAppConfig()
  const feishuCfg = appCfg.channels?.feishu || {}
  const appId = feishuCfg.appId
  const appSecret = feishuCfg.appSecret
  if (!appId || !appSecret) throw new Error('飞书 App ID 或 App Secret 未配置')
  // 飞书长连接端点需同时提供 AppID 和 AppSecret
  const body = JSON.stringify({ AppID: appId, AppSecret: appSecret })

  const res = await new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'open.feishu.cn',
      path: '/callback/ws/endpoint',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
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
    req.write(body)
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
      if (chatType === 'group' && !feishuWs.includeGroup) {
        if (global.broadcastLog) global.broadcastLog(`[飞书WS] 群消息已忽略（未开启「处理群消息」选项）`)
        return
      }

      // 群聊中只响应 @机器人 的消息
      if (chatType === 'group') {
        const mentions = data.event?.message?.mentions || []
        // 判断是否 @了机器人：匹配 bot open_id 或 @all，兜底为只要有 mention 就响应
        const isMentioned = mentions.some(m =>
          m.key === '@_all' ||
          (botOpenId && m.id?.open_id === botOpenId) ||
          (!botOpenId && m.id?.open_id) // 未缓存 bot open_id 时，任何 @都响应
        )
        if (!isMentioned) {
          if (global.broadcastLog) global.broadcastLog(`[飞书WS] 群消息未 @机器人，已跳过（mentions: ${JSON.stringify(mentions.map(m => m.id?.open_id || m.key))}，botOpenId: ${botOpenId || '未获取'}）`)
          return
        }
        // 去掉 @机器人 的文本
        text = text.replace(/@_\w+/g, '').trim()
        if (!text) return
      }

      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 消息 [${chatType}]: ${text.slice(0, 80)}`)

      // 保存联系人（用于测试消息发送）
      feishuPoll.saveLastContact(chatId, senderName, chatType)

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
    try { wsClient.removeAllListeners(); wsClient.close() } catch {}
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
      if (global.broadcastLog) global.broadcastLog('[飞书WS] ✅ WebSocket 已建立')
    })

    wsClient.on('message', (raw) => {
      try {
        const frame = JSON.parse(raw.toString())

        // 飞书 WS 协议：服务端 ping → 客户端 pong（应用层心跳）
        if (frame.method === 'ping') {
          if (wsClient?.readyState === WebSocket.OPEN) {
            wsClient.send(JSON.stringify({ type: 2, method: 'pong', data: frame.data || {} }))
          }
          return
        }

        // 连接确认帧（无 method，data 中含 service_id）
        const frameData = typeof frame.data === 'string' ? (() => { try { return JSON.parse(frame.data) } catch { return frame.data } })() : frame.data
        if (frameData?.service_id || frameData?.conn_id) {
          if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接确认，service_id: ${frameData.service_id || 'N/A'}`)
          return
        }

        // 事件消息：data 字段为 JSON 字符串，需二次解析
        if (frameData && typeof frameData === 'object' && frameData.header?.event_type) {
          handleEvent(frameData)
        }
      } catch (e) {
        if (global.broadcastLog) global.broadcastLog(`[飞书WS] 消息解析失败: ${e.message}`)
      }
    })

    wsClient.on('close', (code, reason) => {
      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 连接关闭 (${code})${reason ? ': ' + reason : ''}`)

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

/** 获取并缓存机器人 open_id */
async function fetchBotOpenId() {
  try {
    const token = await feishuPoll.getTenantToken()
    const res = await feishuPoll.feishuRequest('GET', '/bot/v3/info', null, token)
    if (res?.bot?.open_id) {
      botOpenId = res.bot.open_id
      if (global.broadcastLog) global.broadcastLog(`[飞书WS] 机器人 open_id: ${botOpenId}`)
    }
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[飞书WS] 获取机器人信息失败: ${e.message}（群消息 @判断将使用兜底策略）`)
  }
}

/** 启动长连接 */
async function start() {
  if (isRunning) return
  isRunning = true
  if (global.broadcastLog) global.broadcastLog('[飞书WS] 长连接服务启动')
  await fetchBotOpenId()
  await connect()
}

/** 停止长连接 */
function stop() {
  isRunning = false
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null }
  if (wsClient) {
    try { wsClient.close() } catch {}
    wsClient = null
  }
  if (global.broadcastLog) global.broadcastLog('[飞书WS] 长连接服务已停止')
}

/** 手动重连（断开后重新建立连接） */
async function reconnect() {
  if (global.broadcastLog) global.broadcastLog('[飞书WS] 手动重连...')
  stop()
  isRunning = true
  await connect()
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

module.exports = { start, stop, reconnect, getStatus, autoStart }

/**
 * 飞书轮询服务
 * 定时拉取飞书新消息，转发给 AI 处理或触发定时任务
 * 不需要公网 IP / 端口映射，适合家庭网络
 */
const https = require('https')
const { readAppConfig, saveAppConfig } = require('../app-config')

let pollTimer = null
let tenantToken = ''
let tokenExpireAt = 0
let appToken = ''
let appTokenExpireAt = 0

/** 飞书 API 请求封装 */
function feishuRequest(method, path, body, token) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : ''
    const req = https.request({
      hostname: 'open.feishu.cn',
      path: `/open-apis${path}`,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      timeout: 15000
    }, (res) => {
      let buf = ''
      res.on('data', c => buf += c)
      res.on('end', () => {
        try {
          const json = JSON.parse(buf)
          if (json.code !== 0 && json.code !== undefined) {
            return reject(new Error(`飞书 API 错误 [${json.code}]: ${json.msg || buf.slice(0, 200)}`))
          }
          resolve(json)
        } catch { reject(new Error(`飞书 API 响应解析失败 (HTTP ${res.statusCode}): ${buf.slice(0, 300)}`)) }
      })
    })
    req.on('error', e => reject(new Error('飞书 API 请求失败: ' + e.message)))
    req.on('timeout', () => { req.destroy(); reject(new Error('飞书 API 请求超时')) })
    if (data) req.write(data)
    req.end()
  })
}

/** 获取 app_access_token（长连接 WS 端点使用，自动缓存） */
async function getAppToken() {
  if (appToken && Date.now() < appTokenExpireAt - 300000) return appToken
  const appCfg = readAppConfig()
  const feishuCfg = (appCfg.channels || {}).feishu || {}
  const appId = feishuCfg.appId
  const appSecret = feishuCfg.appSecret
  if (!appId || !appSecret) throw new Error('飞书 App ID 或 App Secret 未配置')
  const res = await feishuRequest('POST', '/auth/v3/app_access_token/internal', {
    app_id: appId,
    app_secret: appSecret
  })
  appToken = res.app_access_token
  appTokenExpireAt = Date.now() + (res.expire - 60) * 1000
  return appToken
}

/** 获取 tenant_access_token（自动缓存，过期前 5 分钟刷新） */
async function getTenantToken() {
  if (tenantToken && Date.now() < tokenExpireAt - 300000) return tenantToken
  const appCfg = readAppConfig()
  const feishuCfg = (appCfg.channels || {}).feishu || {}
  const appId = feishuCfg.appId
  const appSecret = feishuCfg.appSecret
  if (!appId || !appSecret) throw new Error('飞书 App ID 或 App Secret 未配置')

  const res = await feishuRequest('POST', '/auth/v3/tenant_access_token/internal', {
    app_id: appId,
    app_secret: appSecret
  })
  tenantToken = res.tenant_access_token
  tokenExpireAt = Date.now() + (res.expire - 60) * 1000
  return tenantToken
}

/** 发送飞书消息（文本） */
async function sendMessage(chatId, text) {
  const token = await getTenantToken()
  return feishuRequest('POST', '/im/v1/messages?receive_id_type=chat_id', {
    receive_id: chatId,
    msg_type: 'text',
    content: JSON.stringify({ text })
  }, token)
}

/** 通过 open_id 发送飞书消息（用于单聊场景） */
async function sendMessageByOpenId(openId, text) {
  const token = await getTenantToken()
  return feishuRequest('POST', '/im/v1/messages?receive_id_type=open_id', {
    receive_id: openId,
    msg_type: 'text',
    content: JSON.stringify({ text })
  }, token)
}

/** 保存最近一个联系人信息（用于发送测试消息） */
function saveLastContact(chatId, openId, chatType) {
  try {
    const cfg = readAppConfig()
    cfg.feishuLastContact = { chatId, openId, chatType, time: Date.now() }
    saveAppConfig(cfg)
  } catch {}
}

/** 获取保存的最近联系人 */
function getLastContact() {
  const cfg = readAppConfig()
  return cfg.feishuLastContact || null
}

/** 拉取消息列表（使用 im/v1/messages） */
async function pullMessages(pageToken) {
  const token = await getTenantToken()
  const appCfg = readAppConfig()
  const feishuPoll = appCfg.feishuPoll || {}
  // 使用 event/v1 的 List 模式拉取（需低版本兼容）
  // 改用 im/v1/messages 的 chat_id 列表
  let path = '/im/v1/chats?page_size=20'
  if (pageToken) path += `&page_token=${pageToken}`
  return feishuRequest('GET', path, null, token)
}

/** 拉取某个 chat 的最新消息 */
async function pullChatMessages(chatId, startTime) {
  const token = await getTenantToken()
  let path = `/im/v1/messages?receive_id_type=chat_id&container_id=${chatId}&container_id_type=chat&page_size=10`
  if (startTime) path += `&start_time=${startTime}`
  return feishuRequest('GET', path, null, token)
}

/** AI 处理消息并回复 */
async function processMessageWithAI(chatId, userMessage, senderName, platform) {
  platform = platform || 'feishu'
  try {
    const http = require('http')
    const fs = require('fs')
    const path = require('path')
    const { OPENCLAW_HOME } = require('../utils')
    const { recordPlatformMessage } = require('./chat-history-store')

    // 读取 openclaw.json 获取 gateway 配置
    const cfgFile = path.join(OPENCLAW_HOME, 'openclaw.json')
    if (!fs.existsSync(cfgFile)) {
      await sendMessage(chatId, '⚠️ OpenClaw 未配置，请先在客户端完成 AI 模型配置')
      return
    }
    const clawCfg = JSON.parse(fs.readFileSync(cfgFile, 'utf-8'))
    const gatewayPort = clawCfg?.gateway?.port || 18789
    const gatewayToken = clawCfg?.gateway?.auth?.token || ''
    const model = clawCfg?.agents?.defaults?.model?.primary || 'deepseek/deepseek-chat'

    // 检查 Gateway 是否运行
    const gwInfo = global.getOpenClawProcess?.()
    if (!gwInfo?.running) {
      await sendMessage(chatId, '⚠️ OpenClaw Gateway 未运行，请先启动服务')
      return
    }

    // 立即发送「处理中」提示，让用户知道消息已收到
    try {
      await sendMessage(chatId, '🤔 正在思考中，请稍候...')
    } catch {}

    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: `你是一个 AI 助手，正在通过飞书与用户对话。用户名：${senderName || '未知'}。请简洁回复。` },
        { role: 'user', content: userMessage }
      ],
      stream: false
    })

    const aiReply = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: gatewayPort,
        path: '/v1/chat/completions', method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${gatewayToken}`,
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 60000
      }, (res) => {
        let data = ''
        res.on('data', c => data += c)
        res.on('end', () => {
          try {
            const json = JSON.parse(data)
            if (json.error) return reject(new Error(json.error.message))
            resolve(json.choices?.[0]?.message?.content || '抱歉，未能生成回复')
          } catch { reject(new Error('AI 响应解析失败')) }
        })
      })
      req.on('error', reject)
      req.on('timeout', () => { req.destroy(); reject(new Error('AI 请求超时')) })
      req.write(body)
      req.end()
    })

    await sendMessage(chatId, aiReply)
    // 记录到聊天历史，让 Chat.vue 能看到平台对话
    recordPlatformMessage(platform, chatId, senderName, userMessage, aiReply, model)
    if (global.broadcastLog) global.broadcastLog(`[飞书] ${senderName}: ${userMessage.slice(0, 50)} → AI 已回复`)
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[飞书] AI 处理失败: ${e.message}`)
    try { await sendMessage(chatId, `⚠️ AI 处理失败: ${e.message}`) } catch {}
  }
}

/** 执行一次轮询 */
async function doPoll() {
  try {
    const appCfg = readAppConfig()
    const feishuPoll = appCfg.feishuPoll || {}
    if (!feishuPoll.enabled) return

    const lastTs = feishuPoll.lastMessageTs || String(Math.floor((Date.now() - 60000) / 1000))
    const token = await getTenantToken()

    // 拉取会话列表
    const chatListRes = await feishuRequest('GET', '/im/v1/chats?page_size=20', null, token)
    const chats = chatListRes?.data?.items || []

    let newLastTs = lastTs
    for (const chat of chats) {
      if (chat.chat_type === 'p2p' || feishuPoll.includeGroup) {
        try {
          // 拉取该会话的最新消息
          const msgRes = await feishuRequest('GET',
            `/im/v1/messages?receive_id_type=chat_id&container_id_type=chat&container_id=${chat.chat_id}&page_size=5&sort_type=ByCreateTimeDesc`,
            null, token)
          const messages = msgRes?.data?.items || []

          for (const msg of messages.reverse()) {
            const createTime = msg.create_time || '0'
            if (createTime <= lastTs) continue
            if (newLastTs < createTime) newLastTs = createTime

            // 跳过机器人自己发的消息
            if (msg.sender?.sender_type === 'app') continue

            // 提取文本内容
            let text = ''
            try {
              if (msg.msg_type === 'text') {
                const content = JSON.parse(msg.body?.content || '{}')
                text = content.text || ''
              }
            } catch {}

            if (!text.trim()) continue
            const senderName = msg.sender?.sender_id?.open_id || '用户'

            if (global.broadcastLog) global.broadcastLog(`[飞书] 收到消息 [${chat.name || chat.chat_id}]: ${text.slice(0, 80)}`)

            // 保存联系人（用于测试消息发送）
            saveLastContact(chat.chat_id, senderName, chat.chat_type || 'p2p')

            // AI 处理并回复
            await processMessageWithAI(chat.chat_id, text, senderName)
          }
        } catch (e) {
          if (global.broadcastLog) global.broadcastLog(`[飞书] 拉取会话 ${chat.name || chat.chat_id} 消息失败: ${e.message}`)
        }
      }
    }

    // 保存最新消息时间戳
    if (newLastTs !== lastTs) {
      const cfg = readAppConfig()
      cfg.feishuPoll = cfg.feishuPoll || {}
      cfg.feishuPoll.lastMessageTs = newLastTs
      saveAppConfig(cfg)
    }
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[飞书轮询] 异常: ${e.message}`)
  }
}

/** 启动轮询 */
function startPolling(intervalMs) {
  stopPolling()
  const ms = intervalMs || 30000
  if (global.broadcastLog) global.broadcastLog(`[飞书轮询] 已启动，间隔 ${ms / 1000}s`)
  doPoll() // 立即执行一次
  pollTimer = setInterval(doPoll, ms)
}

/** 停止轮询 */
function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
    if (global.broadcastLog) global.broadcastLog('[飞书轮询] 已停止')
  }
}

/** 获取轮询状态 */
function getStatus() {
  const appCfg = readAppConfig()
  const feishuPoll = appCfg.feishuPoll || {}
  return {
    running: !!pollTimer,
    enabled: feishuPoll.enabled || false,
    interval: feishuPoll.interval || 30,
    includeGroup: feishuPoll.includeGroup || false,
    lastMessageTs: feishuPoll.lastMessageTs || null
  }
}

/** 根据配置自动启动（服务启动时调用） */
function autoStart() {
  const appCfg = readAppConfig()
  const feishuPoll = appCfg.feishuPoll || {}
  const feishuCfg = (appCfg.channels || {}).feishu || {}
  if (feishuPoll.enabled && feishuCfg.appId && feishuCfg.appSecret) {
    startPolling((feishuPoll.interval || 30) * 1000)
  }
}

module.exports = {
  feishuRequest,
  getTenantToken,
  getAppToken,
  sendMessage,
  sendMessageByOpenId,
  saveLastContact,
  getLastContact,
  startPolling,
  stopPolling,
  getStatus,
  autoStart,
  doPoll,
  processMessageWithAI
}

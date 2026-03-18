/**
 * 聊天历史记录存储模块（共享）
 * 供 chat-history 路由和消息平台服务共同使用
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { CONFIG_DIR, readAppConfig, saveAppConfig } = require('../app-config')

const HISTORY_DIR = path.join(CONFIG_DIR, 'chat-history')

function ensureDir() {
  if (!fs.existsSync(HISTORY_DIR)) fs.mkdirSync(HISTORY_DIR, { recursive: true })
}

function isValidId(id) {
  return typeof id === 'string' && /^[a-z0-9]+-[a-f0-9]+$/.test(id)
}

function genId() {
  return Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex')
}

function readSession(id) {
  if (!isValidId(id)) return null
  const file = path.join(HISTORY_DIR, `${id}.json`)
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch { return null }
}

function writeSession(session) {
  ensureDir()
  const file = path.join(HISTORY_DIR, `${session.id}.json`)
  fs.writeFileSync(file, JSON.stringify(session, null, 2), 'utf-8')
}

/** 平台标签映射 */
const PLATFORM_LABELS = {
  feishu: '飞书',
  wecom: '企业微信',
  dingtalk: '钉钉',
  qq: 'QQ'
}

/**
 * 将消息平台的对话记录到聊天历史
 * @param {string} platform - 平台标识（feishu / wecom / dingtalk / qq）
 * @param {string} chatId - 平台侧会话 ID
 * @param {string} senderName - 发送者名称
 * @param {string} userMessage - 用户消息
 * @param {string} aiReply - AI 回复
 * @param {string} model - 模型名称
 */
function recordPlatformMessage(platform, chatId, senderName, userMessage, aiReply, model) {
  try {
    const cfg = readAppConfig()
    const mapping = cfg.platformSessions || {}
    const key = `${platform}:${chatId}`
    let sessionId = mapping[key]
    let session = sessionId ? readSession(sessionId) : null

    const now = new Date().toISOString()
    const timeStr = now.slice(0, 16).replace('T', ' ')

    if (!session) {
      // 创建新会话
      const label = PLATFORM_LABELS[platform] || platform
      session = {
        id: genId(),
        title: `[${label}] ${senderName || chatId}`,
        model: model || '',
        systemPrompt: '',
        source: platform,
        sourceChatId: chatId,
        createdAt: now,
        updatedAt: now,
        messages: []
      }
      // 保存映射
      mapping[key] = session.id
      cfg.platformSessions = mapping
      saveAppConfig(cfg)
    }

    // 追加消息
    session.messages.push(
      { role: 'user', content: userMessage, time: timeStr },
      { role: 'assistant', content: aiReply, time: timeStr }
    )
    session.updatedAt = now
    writeSession(session)
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[${platform}] 保存聊天历史失败: ${e.message}`)
  }
}

module.exports = {
  HISTORY_DIR,
  ensureDir,
  isValidId,
  genId,
  readSession,
  writeSession,
  recordPlatformMessage
}

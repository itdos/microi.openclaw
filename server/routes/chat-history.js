/**
 * 聊天历史记录 API
 * 以 JSON 文件存储在 %APPDATA%/microi-openclaw/chat-history/
 * 每个会话一个文件：{id}.json
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const { CONFIG_DIR } = require('../app-config')
const crypto = require('crypto')

const HISTORY_DIR = path.join(CONFIG_DIR, 'chat-history')

// 确保目录存在
function ensureDir() {
  if (!fs.existsSync(HISTORY_DIR)) fs.mkdirSync(HISTORY_DIR, { recursive: true })
}

/** 生成会话 ID */
function genId() {
  return Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex')
}

/** 读取单个会话 */
function readSession(id) {
  const file = path.join(HISTORY_DIR, `${id}.json`)
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'))
  } catch { return null }
}

/** 保存单个会话 */
function writeSession(session) {
  ensureDir()
  const file = path.join(HISTORY_DIR, `${session.id}.json`)
  fs.writeFileSync(file, JSON.stringify(session, null, 2), 'utf-8')
}

// ─── 获取会话列表（摘要，不含消息体）───
router.get('/sessions', (req, res) => {
  ensureDir()
  try {
    const files = fs.readdirSync(HISTORY_DIR).filter(f => f.endsWith('.json'))
    const sessions = []
    for (const f of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(HISTORY_DIR, f), 'utf-8'))
        sessions.push({
          id: raw.id,
          title: raw.title || '新对话',
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
          messageCount: (raw.messages || []).length,
          model: raw.model || ''
        })
      } catch { /* skip broken files */ }
    }
    // 按更新时间倒序
    sessions.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt))
    res.json({ success: true, sessions })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// ─── 获取单个会话详情（含消息）───
router.get('/sessions/:id', (req, res) => {
  const session = readSession(req.params.id)
  if (!session) return res.json({ success: false, message: '会话不存在' })
  res.json({ success: true, session })
})

// ─── 创建新会话 ───
router.post('/sessions', (req, res) => {
  const { title, model } = req.body || {}
  const session = {
    id: genId(),
    title: title || '新对话',
    model: model || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: []
  }
  writeSession(session)
  res.json({ success: true, session })
})

// ─── 更新会话（追加消息 / 修改标题）───
router.put('/sessions/:id', (req, res) => {
  const session = readSession(req.params.id)
  if (!session) return res.json({ success: false, message: '会话不存在' })

  const { title, messages, model } = req.body || {}
  if (title !== undefined) session.title = title
  if (model !== undefined) session.model = model
  if (messages !== undefined) session.messages = messages
  session.updatedAt = new Date().toISOString()

  writeSession(session)
  res.json({ success: true, session: { id: session.id, title: session.title, updatedAt: session.updatedAt, messageCount: session.messages.length } })
})

// ─── 删除会话 ───
router.delete('/sessions/:id', (req, res) => {
  const file = path.join(HISTORY_DIR, `${req.params.id}.json`)
  if (fs.existsSync(file)) {
    fs.unlinkSync(file)
    res.json({ success: true })
  } else {
    res.json({ success: false, message: '会话不存在' })
  }
})

// ─── 清空所有历史 ───
router.delete('/sessions', (req, res) => {
  ensureDir()
  try {
    const files = fs.readdirSync(HISTORY_DIR).filter(f => f.endsWith('.json'))
    for (const f of files) fs.unlinkSync(path.join(HISTORY_DIR, f))
    res.json({ success: true, deleted: files.length })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

module.exports = router

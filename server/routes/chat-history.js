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

/** 校验会话 ID 格式（防止路径遍历） */
function isValidId(id) {
  return typeof id === 'string' && /^[a-z0-9]+-[a-f0-9]+$/.test(id)
}

/** 生成会话 ID */
function genId() {
  return Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex')
}

/** 读取单个会话 */
function readSession(id) {
  if (!isValidId(id)) return null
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
  if (!isValidId(req.params.id)) return res.json({ success: false, message: '无效的会话 ID' })
  const session = readSession(req.params.id)
  if (!session) return res.json({ success: false, message: '会话不存在' })
  res.json({ success: true, session })
})

// ─── 导出会话为 Markdown ───
router.get('/sessions/:id/export', (req, res) => {
  if (!isValidId(req.params.id)) return res.json({ success: false, message: '无效的会话 ID' })
  const session = readSession(req.params.id)
  if (!session) return res.json({ success: false, message: '会话不存在' })
  let md = `# ${session.title || '对话'}\n\n`
  md += `> 模型: ${session.model || '未知'} | 时间: ${session.createdAt?.slice(0, 16).replace('T', ' ') || ''}\n\n---\n\n`
  if (session.systemPrompt) {
    md += `**🔧 系统提示词：**\n\n${session.systemPrompt}\n\n---\n\n`
  }
  for (const m of (session.messages || [])) {
    const role = m.role === 'user' ? '👤 用户' : '🦞 AI'
    const time = m.time ? ` (${m.time})` : ''
    md += `### ${role}${time}\n\n${m.content}\n\n`
  }
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(session.title || 'chat')}.md"`)
  res.send(md)
})

// ─── 创建新会话 ───
router.post('/sessions', (req, res) => {
  const { title, model, systemPrompt } = req.body || {}
  const session = {
    id: genId(),
    title: title || '新对话',
    model: model || '',
    systemPrompt: systemPrompt || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: []
  }
  writeSession(session)
  res.json({ success: true, session })
})

// ─── 更新会话（追加消息 / 修改标题）───
router.put('/sessions/:id', (req, res) => {
  if (!isValidId(req.params.id)) return res.json({ success: false, message: '无效的会话 ID' })
  const session = readSession(req.params.id)
  if (!session) return res.json({ success: false, message: '会话不存在' })

  const { title, messages, model, systemPrompt } = req.body || {}
  if (title !== undefined) session.title = title
  if (model !== undefined) session.model = model
  if (systemPrompt !== undefined) session.systemPrompt = systemPrompt
  if (messages !== undefined) session.messages = messages
  session.updatedAt = new Date().toISOString()

  writeSession(session)
  res.json({ success: true, session: { id: session.id, title: session.title, updatedAt: session.updatedAt, messageCount: session.messages.length } })
})

// ─── 删除会话 ───
router.delete('/sessions/:id', (req, res) => {
  if (!isValidId(req.params.id)) return res.json({ success: false, message: '无效的会话 ID' })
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

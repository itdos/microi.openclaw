/**
 * 日志读取路由
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const { OPENCLAW_HOME } = require('../utils')

// 内存日志缓存
const logBuffer = []
const MAX_BUFFER = 2000

// 监听全局日志
const originalBroadcast = global.broadcastLog
global.broadcastLog = function (msg) {
  const line = typeof msg === 'string' ? msg : JSON.stringify(msg)
  logBuffer.push({
    time: new Date().toTimeString().substring(0, 8),
    level: detectLevel(line),
    message: line
  })
  if (logBuffer.length > MAX_BUFFER) logBuffer.splice(0, 500)
  if (originalBroadcast) originalBroadcast(msg)
}

function detectLevel(text) {
  if (/error|exception|traceback|failed/i.test(text)) return 'ERROR'
  if (/warn/i.test(text)) return 'WARNING'
  if (/debug/i.test(text)) return 'DEBUG'
  return 'INFO'
}

// GET /api/logs/recent - 最近日志
router.get('/recent', (req, res) => {
  const limit = parseInt(req.query.limit) || 200

  // 优先从文件读取
  const logDir = path.join(OPENCLAW_HOME, 'logs')
  if (fs.existsSync(logDir)) {
    try {
      const files = fs.readdirSync(logDir).filter(f => f.endsWith('.log')).sort().reverse()
      if (files.length > 0) {
        const content = fs.readFileSync(path.join(logDir, files[0]), 'utf-8')
        const lines = content.split('\n').filter(Boolean).slice(-limit)
        return res.json({ logs: lines.map(line => {
          const match = line.match(/^(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}\.\d+)\s*\|\s*(DEBUG|INFO|WARNING|ERROR|CRITICAL)\s*\|\s*(\S+)\s*-\s*(.*)$/)
          if (match) return { time: match[1].substring(11, 19), level: match[2], source: match[3], message: match[4] }
          return { time: '', level: 'INFO', message: line }
        })})
      }
    } catch { /* fall through to buffer */ }
  }

  // 从内存buffer读取
  res.json({ logs: logBuffer.slice(-limit) })
})

module.exports = router

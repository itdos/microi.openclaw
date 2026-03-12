/**
 * OpenClaw 本地管理服务端
 * Express + WebSocket 提供API和实时日志推送
 */
const express = require('express')
const http = require('http')
const { WebSocketServer } = require('ws')
const cors = require('cors')
const path = require('path')
const fs = require('fs')

const envRouter = require('./routes/env')
const serviceRouter = require('./routes/service')
const configRouter = require('./routes/config')
const logsRouter = require('./routes/logs')
const remoteRouter = require('./routes/remote')
const statusRouter = require('./routes/status')
const machineRouter = require('./routes/machine')
const actionRouter = require('./routes/action')

const app = express()
const PORT = process.env.PORT || 5567

app.use(cors())
app.use(express.json())

// 生产模式：提供前端静态文件
if (process.argv.includes('--production')) {
  const distPath = path.join(__dirname, '..', 'dist')
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath))
  }
}

// API路由
app.use('/api/env', envRouter)
app.use('/api/service', serviceRouter)
app.use('/api/config', configRouter)
app.use('/api/logs', logsRouter)
app.use('/api/remote', remoteRouter)
app.use('/api/status', statusRouter)
app.use('/api/machine-info', machineRouter)
app.use('/api/action', actionRouter)

// 创建HTTP服务器
const server = http.createServer(app)

// WebSocket 服务
const wss = new WebSocketServer({ server, path: '/ws/logs' })
const outputWss = new WebSocketServer({ server, path: '/ws/output' })

// 全局日志广播
function broadcastLog(message) {
  const data = typeof message === 'string' ? message : JSON.stringify(message)
  wss.clients.forEach(client => {
    if (client.readyState === 1) client.send(data)
  })
}

function broadcastOutput(message) {
  outputWss.clients.forEach(client => {
    if (client.readyState === 1) client.send(message)
  })
}

// 暴露到全局，供其他模块使用
global.broadcastLog = broadcastLog
global.broadcastOutput = broadcastOutput

// 生产模式的 SPA fallback
if (process.argv.includes('--production')) {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'))
  })
}

server.listen(PORT, () => {
  console.log(`🦞 OpenClaw 本地管理服务已启动: http://localhost:${PORT}`)
  console.log(`   API 端口: ${PORT}`)
  console.log(`   WebSocket: ws://localhost:${PORT}/ws/logs`)
})

module.exports = { app, server }

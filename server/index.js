/**
 * OpenClaw 吾码小龙虾 服务端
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
const chatRouter = require('./routes/chat')
const chatHistoryRouter = require('./routes/chat-history')
const pluginsRouter = require('./routes/plugins')
const wechatPadProRouter = require('./routes/wechatpadpro')
const videoRouter = require('./routes/video')
const channelsRouter = require('./routes/channels')
const authRouter = require('./routes/auth')
const fileRouter = require('./routes/file')
const tasksRouter = require('./routes/tasks')
const skillsRouter = require('./routes/skills')

const app = express()
const PORT = process.env.PORT || 5567
const isElectron = !!process.versions.electron
const isProduction = process.argv.includes('--production') || isElectron

app.use(cors())
app.use(express.json())

// 生产/Electron 模式：提供前端静态文件
if (isProduction) {
  // Electron 打包后 dist 在 resources 目录中
  const distPath = isElectron && process.resourcesPath
    ? path.join(process.resourcesPath, 'dist')
    : path.join(__dirname, '..', 'dist')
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
app.use('/api/chat', chatRouter)
app.use('/api/chat-history', chatHistoryRouter)
app.use('/api/plugins', pluginsRouter)
app.use('/api/wechatpadpro', wechatPadProRouter)
app.use('/api/video', videoRouter)
app.use('/api/channels', channelsRouter)
app.use('/api/auth', authRouter)
app.use('/api/file', fileRouter)
app.use('/api/tasks', tasksRouter)
app.use('/api/skills', skillsRouter)

// 网络信息API（内网IP+外网IP+端口+当前模型）
app.get('/api/network-info', async (req, res) => {
  const os = require('os')
  const fs = require('fs')
  const path = require('path')

  // 内网 IP
  let lanIp = '127.0.0.1'
  const ifaces = os.networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) { lanIp = iface.address; break }
    }
  }

  // 外网 IPv4（通过公共 API 获取，强制 IPv4）
  let wanIp = ''
  try {
    const http = require('http')
    wanIp = await new Promise((resolve) => {
      const r = http.get('http://api.ipify.org', { timeout: 3000, family: 4 }, (resp) => {
        let d = ''; resp.on('data', c => d += c); resp.on('end', () => resolve(d.trim()))
      })
      r.on('error', () => resolve(''))
      r.on('timeout', () => { r.destroy(); resolve('') })
    })
  } catch { /* ignore */ }

  // 当前端口
  const port = server.address()?.port || PORT

  // 当前模型
  let model = ''
  try {
    const { OPENCLAW_HOME } = require('./utils')
    const cfgFile = path.join(OPENCLAW_HOME, 'openclaw.json')
    if (fs.existsSync(cfgFile)) {
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf-8'))
      model = cfg.agents?.defaults?.model?.primary || ''
    }
  } catch { /* ignore */ }

  res.json({ lanIp, wanIp, port, model })
})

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

// WebSocket 服务（定时任务日志）
const taskWss = new WebSocketServer({ server, path: '/ws/tasks' })

function broadcastTaskLog(message) {
  const data = typeof message === 'string' ? message : JSON.stringify(message)
  taskWss.clients.forEach(client => {
    if (client.readyState === 1) client.send(data)
  })
}

// 暴露到全局，供其他模块使用
global.broadcastLog = broadcastLog
global.broadcastOutput = broadcastOutput
global.broadcastTaskLog = broadcastTaskLog

// 初始化定时任务调度引擎
const schedulerEngine = require('./scheduler/engine')
const { registerAll } = require('./scheduler/executors')
registerAll(schedulerEngine)
schedulerEngine.init()

// 初始化飞书轮询服务
try { require('./services/feishu-poll').autoStart() } catch (e) {
  if (global.broadcastLog) global.broadcastLog(`[飞书轮询] 自动启动失败: ${e.message}`)
}

// 初始化飞书长连接服务
try { require('./services/feishu-ws').autoStart() } catch (e) {
  if (global.broadcastLog) global.broadcastLog(`[飞书WS] 自动启动失败: ${e.message}`)
}

// 生产/Electron 模式的 SPA fallback
if (isProduction) {
  const distPath = isElectron && process.resourcesPath
    ? path.join(process.resourcesPath, 'dist')
    : path.join(__dirname, '..', 'dist')
  app.get('*', (req, res) => {
    res.sendFile(path.join(distPath, 'index.html'))
  })
}

/** 启动监听（支持指定端口，Electron 模式由 main.js 调用） */
function startListening(port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { server.removeListener('listening', onListening); reject(err) }
    const onListening = () => { server.removeListener('error', onError); resolve(server.address().port) }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port)
  })
}

// 非 Electron 模式自动启动
if (!isElectron) {
  startListening(PORT).then((p) => {
    console.log(`🦞 OpenClaw 本地管理服务已启动: http://localhost:${p}`)
    console.log(`   WebSocket: ws://localhost:${p}/ws/logs`)
  }).catch((err) => {
    console.error('启动失败:', err.message)
    process.exit(1)
  })
}

module.exports = { app, server, startListening }

/**
 * 远程平台连接路由
 */
const express = require('express')
const router = express.Router()
const axios = require('axios')
const os = require('os')
const fs = require('fs')
const path = require('path')

const REMOTE_CONFIG_FILE = path.join(__dirname, '..', '..', 'remote.config.json')

let heartbeatTimer = null
let connected = false
let lastHeartbeat = ''
let remoteConfig = { remoteUrl: '', nodeName: '', secretKey: '', heartbeatInterval: 30, autoConnect: true }

// 加载配置
function loadRemoteConfig() {
  try {
    if (fs.existsSync(REMOTE_CONFIG_FILE)) {
      remoteConfig = JSON.parse(fs.readFileSync(REMOTE_CONFIG_FILE, 'utf-8'))
    }
  } catch { /* ignore */ }
}

function saveRemoteConfig() {
  fs.writeFileSync(REMOTE_CONFIG_FILE, JSON.stringify(remoteConfig, null, 2), 'utf-8')
}

// 发送心跳
async function sendHeartbeat() {
  if (!remoteConfig.remoteUrl) return
  try {
    let machineCode = ''
    try { const { machineIdSync } = require('node-machine-id'); machineCode = machineIdSync() } catch { machineCode = os.hostname() }

    const cpus = os.cpus()
    const totalMem = os.totalmem()
    const freeMem = os.freemem()
    const processInfo = global.getOpenClawProcess ? global.getOpenClawProcess() : { running: false }

    const body = {
      action: 'heartbeat',
      MachineCode: machineCode,
      SecretKey: remoteConfig.secretKey,
      Name: remoteConfig.nodeName,
      IP: getLocalIP(),
      OSType: os.platform() === 'win32' ? 'Windows' : os.platform() === 'darwin' ? 'macOS' : 'Linux',
      CPUUsage: Math.round((1 - cpus.reduce((a, c) => a + c.times.idle / Object.values(c.times).reduce((x, y) => x + y, 0), 0) / cpus.length) * 100),
      MemoryUsage: Math.round(((totalMem - freeMem) / totalMem) * 100),
      DiskUsage: 0,
      NodeVersion: process.version,
      RunningTasks: processInfo.running ? 1 : 0
    }

    const url = remoteConfig.remoteUrl.replace(/\/$/, '') + '/api/apiengine/oc/node-manage'
    await axios.post(url, body, { timeout: 10000 })
    lastHeartbeat = new Date().toLocaleTimeString()
    connected = true
  } catch (e) {
    if (global.broadcastLog) global.broadcastLog(`[WARNING] 心跳发送失败: ${e.message}`)
    connected = false
  }
}

function getLocalIP() {
  const ifaces = os.networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address
    }
  }
  return '127.0.0.1'
}

function startHeartbeat() {
  stopHeartbeat()
  sendHeartbeat()
  heartbeatTimer = setInterval(sendHeartbeat, (remoteConfig.heartbeatInterval || 30) * 1000)
}

function stopHeartbeat() {
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null }
}

// GET /api/remote/status
router.get('/status', (req, res) => {
  let machineCode = ''
  try { const { machineIdSync } = require('node-machine-id'); machineCode = machineIdSync() } catch { machineCode = os.hostname() }

  res.json({
    connected,
    remoteUrl: remoteConfig.remoteUrl,
    nodeId: '',
    machineCode,
    lastHeartbeat,
    config: remoteConfig
  })
})

// POST /api/remote/connect
router.post('/connect', (req, res) => {
  Object.assign(remoteConfig, req.body)
  saveRemoteConfig()
  startHeartbeat()
  res.json({ success: true, message: '已开始心跳连接' })
})

// POST /api/remote/disconnect
router.post('/disconnect', (req, res) => {
  stopHeartbeat()
  connected = false
  res.json({ success: true })
})

// POST /api/remote/config
router.post('/config', (req, res) => {
  Object.assign(remoteConfig, req.body)
  saveRemoteConfig()
  res.json({ success: true })
})

// POST /api/remote/test
router.post('/test', async (req, res) => {
  const { url } = req.body
  if (!url) return res.json({ success: false, message: '请填写平台地址' })
  const start = Date.now()
  try {
    await axios.get(url.replace(/\/$/, '') + '/api/health', { timeout: 10000 })
    res.json({ success: true, latency: Date.now() - start })
  } catch (e) {
    res.json({ success: false, message: e.message, latency: Date.now() - start })
  }
})

// 初始化
loadRemoteConfig()
if (remoteConfig.autoConnect && remoteConfig.remoteUrl) {
  setTimeout(startHeartbeat, 3000)
}

module.exports = router

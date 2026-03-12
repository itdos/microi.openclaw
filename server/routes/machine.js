/**
 * 本机信息路由
 */
const express = require('express')
const router = express.Router()
const os = require('os')

router.get('/', async (req, res) => {
  let machineCode = ''
  try {
    const { machineIdSync } = require('node-machine-id')
    machineCode = machineIdSync()
  } catch {
    machineCode = os.hostname() + '-' + os.platform()
  }

  // 获取本地IP
  let ip = '127.0.0.1'
  const ifaces = os.networkInterfaces()
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ip = iface.address
        break
      }
    }
  }

  // Python 版本
  let pythonVer = ''
  try {
    const { getPythonPath, getVersion } = require('../utils')
    const py = await getPythonPath()
    if (py) pythonVer = await getVersion(py) || ''
  } catch { /* ignore */ }

  res.json({
    os: `${os.platform()} ${os.release()} (${os.arch()})`,
    hostname: os.hostname(),
    machineCode,
    ip,
    cpu: os.cpus()[0]?.model || 'Unknown',
    memory: `${Math.round(os.totalmem() / 1024 / 1024 / 1024)}GB`,
    python: pythonVer,
    node: process.version
  })
})

module.exports = router

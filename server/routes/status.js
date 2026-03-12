/**
 * 系统状态路由
 */
const express = require('express')
const router = express.Router()
const os = require('os')

router.get('/', async (req, res) => {
  const processInfo = global.getOpenClawProcess ? global.getOpenClawProcess() : { running: false, pid: null, startTime: null }

  // 运行时间
  let uptime = ''
  if (processInfo.startTime) {
    const diff = Math.floor((Date.now() - new Date(processInfo.startTime).getTime()) / 1000)
    const h = Math.floor(diff / 3600)
    const m = Math.floor((diff % 3600) / 60)
    const s = diff % 60
    uptime = `${h}h ${m}m ${s}s`
  }

  // 系统指标
  const cpus = os.cpus()
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const memUsage = Math.round(((totalMem - freeMem) / totalMem) * 100)

  let cpuUsage = 0
  try {
    const cpuInfo = cpus.map(c => {
      const total = Object.values(c.times).reduce((a, b) => a + b, 0)
      return { idle: c.times.idle, total }
    })
    const avgIdle = cpuInfo.reduce((a, c) => a + c.idle / c.total, 0) / cpuInfo.length
    cpuUsage = Math.round((1 - avgIdle) * 100)
  } catch { /* ignore */ }

  // Node.js 版本
  let nodeVersion = ''
  try {
    const { getNodePath, checkNodeVersion } = require('../utils')
    const np = await getNodePath()
    if (np) {
      const info = await checkNodeVersion(np)
      nodeVersion = info.version ? `v${info.version}` : ''
    }
  } catch { /* ignore */ }

  // OpenClaw 版本
  let openclawVersion = ''
  try {
    const { checkOpenClawInstalled } = require('../utils')
    const oc = await checkOpenClawInstalled()
    openclawVersion = oc.version || ''
  } catch { /* ignore */ }

  res.json({
    openclaw_running: processInfo.running,
    openclaw_pid: processInfo.pid,
    uptime,
    nodeVersion,
    openclawVersion,
    openclawInstalled: !!openclawVersion,
    cpuUsage,
    memoryUsage: memUsage,
    taskCount: 0,
    metrics: {
      cpu: cpuUsage,
      memory: memUsage,
      threads: 0,
      connections: 0
    }
  })
})

module.exports = router

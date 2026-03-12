/**
 * 系统状态路由
 */
const express = require('express')
const router = express.Router()
const os = require('os')

router.get('/', async (req, res) => {
  const processInfo = global.getOpenClawProcess ? global.getOpenClawProcess() : { running: false, pid: null, startTime: null }

  // 计算运行时间
  let uptime = ''
  if (processInfo.startTime) {
    const diff = Math.floor((Date.now() - new Date(processInfo.startTime).getTime()) / 1000)
    const h = Math.floor(diff / 3600)
    const m = Math.floor((diff % 3600) / 60)
    const s = diff % 60
    uptime = `${h}h ${m}m ${s}s`
  }

  // 简单的系统指标
  const cpus = os.cpus()
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const memUsage = Math.round(((totalMem - freeMem) / totalMem) * 100)

  // CPU 使用率估算
  let cpuUsage = 0
  try {
    const cpuInfo = cpus.map(c => {
      const total = Object.values(c.times).reduce((a, b) => a + b, 0)
      return { idle: c.times.idle, total }
    })
    const avgIdle = cpuInfo.reduce((a, c) => a + c.idle / c.total, 0) / cpuInfo.length
    cpuUsage = Math.round((1 - avgIdle) * 100)
  } catch { /* ignore */ }

  // 尝试获取 Python 版本
  let pythonVersion = ''
  try {
    const { getPythonPath, getVersion } = require('../utils')
    const py = await getPythonPath()
    if (py) pythonVersion = await getVersion(py) || ''
  } catch { /* ignore */ }

  res.json({
    openclaw_running: processInfo.running,
    openclaw_pid: processInfo.pid,
    uptime,
    pythonVersion,
    playwrightInstalled: false, // 在环境检测中确认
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

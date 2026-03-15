/**
 * 系统状态路由
 */
const express = require('express')
const router = express.Router()
const os = require('os')

// ─── 后台 CPU 采样（os.cpus() 返回的是累计值，需双快照差值计算）───
let prevCpuSnapshot = os.cpus()
let currentCpuUsage = 0

function sampleCpu() {
  const curr = os.cpus()
  let totalDiff = 0, idleDiff = 0
  for (let i = 0; i < curr.length; i++) {
    const prevTotal = Object.values(prevCpuSnapshot[i].times).reduce((a, b) => a + b, 0)
    const currTotal = Object.values(curr[i].times).reduce((a, b) => a + b, 0)
    totalDiff += currTotal - prevTotal
    idleDiff += curr[i].times.idle - prevCpuSnapshot[i].times.idle
  }
  currentCpuUsage = totalDiff > 0 ? Math.round((1 - idleDiff / totalDiff) * 100) : 0
  prevCpuSnapshot = curr
}
setInterval(sampleCpu, 3000)
sampleCpu()

// ─── 版本缓存（避免每次请求 spawn 子进程）───
const versionCache = { nodeVersion: '', openclawVersion: '', lastCheck: 0 }
const VERSION_TTL = 300000

// 延迟首次刷新，避免启动时阻塞
let _refreshing = false
async function refreshVersions() {
  if (_refreshing) return
  _refreshing = true
  try {
    const { getNodePath, checkNodeVersion } = require('../utils')
    const np = await getNodePath()
    if (np) {
      const info = await checkNodeVersion(np)
      versionCache.nodeVersion = info.version ? `v${info.version}` : ''
    }
  } catch {}
  try {
    const { checkOpenClawInstalled } = require('../utils')
    const oc = await checkOpenClawInstalled()
    versionCache.openclawVersion = oc.version || ''
  } catch {}
  versionCache.lastCheck = Date.now()
  _refreshing = false
}
setTimeout(refreshVersions, 2000)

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

  // 内存
  const totalMem = os.totalmem()
  const freeMem = os.freemem()
  const memUsage = Math.round(((totalMem - freeMem) / totalMem) * 100)

  // 版本（缓存 60 秒，异步后台刷新）
  if (Date.now() - versionCache.lastCheck > VERSION_TTL) refreshVersions()
  const { nodeVersion, openclawVersion } = versionCache

  // 应用版本
  let appVersion = ''
  try { appVersion = require('../../package.json').version } catch {}

  res.json({
    version: appVersion,
    openclaw_running: processInfo.running,
    openclaw_pid: processInfo.pid,
    startTime: processInfo.startTime || null,
    startupPhase: processInfo.startupPhase || null,
    uptime,
    nodeVersion,
    openclawVersion,
    openclawInstalled: !!openclawVersion,
    cpuUsage: currentCpuUsage,
    memoryUsage: memUsage,
    taskCount: 0,
    lastExitInfo: processInfo.lastExitInfo || null,
    metrics: {
      cpu: currentCpuUsage,
      memory: memUsage,
      threads: 0,
      connections: 0
    }
  })
})

module.exports = router

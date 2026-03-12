/**
 * OpenClaw 服务启动/停止/重启
 */
const express = require('express')
const router = express.Router()
const { spawn } = require('child_process')
const kill = require('tree-kill')
const { getPythonPath, OPENCLAW_DIR } = require('../utils')

let openclawProcess = null
let processStartTime = null

function getProcessInfo() {
  return {
    running: openclawProcess !== null && !openclawProcess.killed,
    pid: openclawProcess?.pid || null,
    startTime: processStartTime
  }
}

// 暴露给其他模块
global.getOpenClawProcess = getProcessInfo

async function startService() {
  if (openclawProcess && !openclawProcess.killed) {
    return { success: false, message: '服务已在运行中' }
  }

  const pythonPath = await getPythonPath()
  if (!pythonPath) {
    return { success: false, message: 'Python 未安装，请先安装环境' }
  }

  return new Promise((resolve) => {
    openclawProcess = spawn(pythonPath, ['main.py'], {
      cwd: OPENCLAW_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
      shell: true
    })

    processStartTime = new Date()

    openclawProcess.stdout.on('data', (data) => {
      const text = data.toString()
      if (global.broadcastLog) global.broadcastLog(text)
      if (global.broadcastOutput) global.broadcastOutput(text)
    })

    openclawProcess.stderr.on('data', (data) => {
      const text = data.toString()
      if (global.broadcastLog) global.broadcastLog(text)
      if (global.broadcastOutput) global.broadcastOutput(text)
    })

    openclawProcess.on('close', (code) => {
      if (global.broadcastLog) global.broadcastLog(`[SYSTEM] OpenClaw 进程退出，代码: ${code}`)
      if (global.broadcastOutput) global.broadcastOutput(`[SYSTEM] 进程已退出 (code: ${code})`)
      openclawProcess = null
      processStartTime = null
    })

    openclawProcess.on('error', (err) => {
      if (global.broadcastLog) global.broadcastLog(`[ERROR] 启动失败: ${err.message}`)
      openclawProcess = null
      processStartTime = null
      resolve({ success: false, message: '启动失败: ' + err.message })
    })

    // 等待短暂时间确认进程已启动
    setTimeout(() => {
      if (openclawProcess && !openclawProcess.killed) {
        resolve({ success: true, message: 'OpenClaw 服务已启动', pid: openclawProcess.pid })
      }
    }, 1000)
  })
}

function stopService() {
  return new Promise((resolve) => {
    if (!openclawProcess || openclawProcess.killed) {
      return resolve({ success: true, message: '服务未在运行' })
    }
    const pid = openclawProcess.pid
    // tree-kill 在 Windows 上使用 taskkill，不传信号名以保证跨平台兼容
    kill(pid, (err) => {
      if (err) {
        try { kill(pid, 'SIGKILL') } catch { /* ignore */ }
      }
      openclawProcess = null
      processStartTime = null
      resolve({ success: true, message: 'OpenClaw 服务已停止' })
    })
  })
}

// POST /api/service/start
router.post('/start', async (req, res) => {
  const result = await startService()
  res.json(result)
})

// POST /api/service/stop
router.post('/stop', async (req, res) => {
  const result = await stopService()
  res.json(result)
})

// POST /api/service/restart
router.post('/restart', async (req, res) => {
  await stopService()
  await new Promise(r => setTimeout(r, 1000))
  const result = await startService()
  res.json(result)
})

module.exports = router

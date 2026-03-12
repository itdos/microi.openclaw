/**
 * OpenClaw Gateway 服务启动/停止/重启
 * 适配 Node.js 版 OpenClaw（openclaw gateway 命令）
 */
const express = require('express')
const router = express.Router()
const { spawn } = require('child_process')
const kill = require('tree-kill')
const path = require('path')
const { getNodePath, getNpxPath, checkNodeVersion, BUNDLED_NODE_DIR, getBundledOpenClawCliPath } = require('../utils')

let openclawProcess = null
let processStartTime = null

function getProcessInfo() {
  return {
    running: openclawProcess !== null && !openclawProcess.killed,
    pid: openclawProcess?.pid || null,
    startTime: processStartTime
  }
}

global.getOpenClawProcess = getProcessInfo

async function startService() {
  if (openclawProcess && !openclawProcess.killed) {
    return { success: false, message: '服务已在运行中' }
  }

  // 确保 Node.js 版本够
  const nodePath = await getNodePath()
  if (nodePath) {
    const info = await checkNodeVersion(nodePath)
    if (!info.ok) {
      return { success: false, message: `Node.js 版本过低 (${info.version})，需要 ≥22。请在环境管理中安装 Node.js 22。` }
    }
  }

  const bundledCli = getBundledOpenClawCliPath()
  let npxPath = null
  if (!bundledCli) {
    npxPath = await getNpxPath()
    if (!npxPath) {
      return { success: false, message: '未检测到 OpenClaw CLI。请先在环境管理中安装 OpenClaw。' }
    }
  }

  return new Promise((resolve) => {
    // 构建 PATH 以确保内置 Node.js 优先
    const envPath = BUNDLED_NODE_DIR
      ? `${BUNDLED_NODE_DIR}${path.delimiter}${process.env.PATH}`
      : process.env.PATH

    // 优先使用内置 (bundled) 的 openclaw CLI
    const nodePath2 = nodePath || 'node'
    if (bundledCli) {
      openclawProcess = spawn(nodePath2, [bundledCli, 'gateway'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath },
        shell: false
      })
    } else {
      openclawProcess = spawn(npxPath, ['--no-install', 'openclaw', 'gateway'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath },
        shell: true
      })
    }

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
      if (global.broadcastLog) global.broadcastLog(`[SYSTEM] OpenClaw Gateway 退出，代码: ${code}`)
      if (global.broadcastOutput) global.broadcastOutput(`[SYSTEM] 进程已退出 (code: ${code})`)
      openclawProcess = null
      processStartTime = null
    })

    openclawProcess.on('error', (err) => {
      if (global.broadcastLog) global.broadcastLog(`[ERROR] Gateway 启动失败: ${err.message}`)
      openclawProcess = null
      processStartTime = null
      resolve({ success: false, message: '启动失败: ' + err.message })
    })

    setTimeout(() => {
      if (openclawProcess && !openclawProcess.killed) {
        resolve({ success: true, message: 'OpenClaw Gateway 已启动', pid: openclawProcess.pid })
      }
    }, 2000)
  })
}

function stopService() {
  return new Promise((resolve) => {
    if (!openclawProcess || openclawProcess.killed) {
      return resolve({ success: true, message: '服务未在运行' })
    }
    const pid = openclawProcess.pid
    kill(pid, (err) => {
      if (err) {
        try { kill(pid, 'SIGKILL') } catch { /* ignore */ }
      }
      openclawProcess = null
      processStartTime = null
      resolve({ success: true, message: 'OpenClaw Gateway 已停止' })
    })
  })
}

router.post('/start', async (req, res) => {
  const result = await startService()
  res.json(result)
})

router.post('/stop', async (req, res) => {
  const result = await stopService()
  res.json(result)
})

router.post('/restart', async (req, res) => {
  await stopService()
  await new Promise(r => setTimeout(r, 1000))
  const result = await startService()
  res.json(result)
})

router.get('/status', (req, res) => {
  res.json(getProcessInfo())
})

module.exports = router

/**
 * OpenClaw Gateway 服务启动/停止/重启
 * 适配 Node.js 版 OpenClaw（openclaw gateway 命令）
 */
const express = require('express')
const router = express.Router()
const { spawn, execSync } = require('child_process')
const kill = require('tree-kill')
const path = require('path')
const net = require('net')
const { getNodePath, getNpxPath, checkNodeVersion, BUNDLED_NODE_DIR, BUNDLED_GIT_DIR, getBundledOpenClawCliPath } = require('../utils')

let openclawProcess = null
let processStartTime = null

// ─── 进程输出缓冲（服务端保留，页面刷新不丢失）───
const MAX_OUTPUT_LINES = 200
const outputBuffer = []
let lastExitInfo = null   // { code, signal, time, lastLines }

function pushOutput(line) {
  outputBuffer.push(line)
  if (outputBuffer.length > MAX_OUTPUT_LINES) outputBuffer.splice(0, outputBuffer.length - MAX_OUTPUT_LINES)
}

function getProcessInfo() {
  return {
    running: openclawProcess !== null && !openclawProcess.killed,
    pid: openclawProcess?.pid || null,
    startTime: processStartTime,
    lastExitInfo
  }
}

global.getOpenClawProcess = getProcessInfo

/**
 * 检查端口是否被占用
 */
function isPortInUse(port) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (err) => {
      resolve(err.code === 'EADDRINUSE')
    })
    server.once('listening', () => {
      server.close(() => resolve(false))
    })
    server.listen(port, '127.0.0.1')
  })
}

/**
 * 强制杀死占用指定端口的进程（跨平台：Windows / macOS / Linux）
 */
function killProcessOnPort(port) {
  try {
    const isWin = process.platform === 'win32'
    let pids = new Set()

    if (isWin) {
      // Windows: netstat + taskkill
      const output = execSync(`netstat -ano | findstr ":${port} "`, { encoding: 'utf8', timeout: 5000 })
      for (const line of output.split('\n')) {
        const m = line.trim().match(/LISTENING\s+(\d+)/)
        if (m) pids.add(m[1])
      }
      for (const pid of pids) {
        if (pid === '0') continue
        const msg = `[清理] 强制终止占用端口 ${port} 的进程 (PID: ${pid})`
        pushOutput(msg)
        if (global.broadcastOutput) global.broadcastOutput(msg)
        try {
          execSync(`taskkill /F /PID ${pid} /T`, { encoding: 'utf8', timeout: 5000 })
        } catch { /* 进程可能已退出 */ }
      }
    } else {
      // macOS / Linux: lsof + kill
      const output = execSync(`lsof -ti :${port}`, { encoding: 'utf8', timeout: 5000 })
      for (const line of output.split('\n')) {
        const pid = line.trim()
        if (pid && pid !== '0') pids.add(pid)
      }
      for (const pid of pids) {
        const msg = `[清理] 强制终止占用端口 ${port} 的进程 (PID: ${pid})`
        pushOutput(msg)
        if (global.broadcastOutput) global.broadcastOutput(msg)
        try {
          execSync(`kill -9 ${pid}`, { encoding: 'utf8', timeout: 5000 })
        } catch { /* 进程可能已退出 */ }
      }
    }

    return pids.size > 0
  } catch {
    return false
  }
}

/**
 * 清理残留的 Gateway 进程（应用重启后旧进程可能仍在后台运行）
 * 1. 先尝试 openclaw gateway stop（正常清理锁文件）
 * 2. 如果端口仍被占用，直接按端口杀进程
 */
function cleanupStaleGateway(bundledCli, npxPath, nodePath) {
  return new Promise(async (resolve) => {
    const GATEWAY_PORT = 18789

    // 先检查端口是否被占用
    const portBusy = await isPortInUse(GATEWAY_PORT)
    if (!portBusy) {
      return resolve() // 端口空闲，无需清理
    }

    const stopMsg = '[系统] 检测到端口 18789 被占用，正在清理残留 Gateway 进程...'
    pushOutput(stopMsg)
    if (global.broadcastOutput) global.broadcastOutput(stopMsg)

    // 第一步：尝试 openclaw gateway stop
    const envPath = BUNDLED_NODE_DIR
      ? `${BUNDLED_NODE_DIR}${path.delimiter}${process.env.PATH}`
      : process.env.PATH
    const nodePath2 = nodePath || 'node'

    await new Promise((res) => {
      let stopProc
      if (bundledCli) {
        stopProc = spawn(nodePath2, [bundledCli, 'gateway', 'stop'], {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, PATH: envPath },
          shell: false
        })
      } else if (npxPath) {
        stopProc = spawn(npxPath, ['--no-install', 'openclaw', 'gateway', 'stop'], {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, PATH: envPath },
          shell: true
        })
      } else {
        return res()
      }

      stopProc.stdout.on('data', (data) => {
        data.toString().split('\n').filter(l => l.trim()).forEach(l => {
          pushOutput(`[清理] ${l}`)
          if (global.broadcastOutput) global.broadcastOutput(`[清理] ${l}`)
        })
      })
      stopProc.stderr.on('data', (data) => {
        data.toString().split('\n').filter(l => l.trim()).forEach(l => {
          pushOutput(`[清理] ${l}`)
          if (global.broadcastOutput) global.broadcastOutput(`[清理] ${l}`)
        })
      })

      stopProc.on('close', () => setTimeout(res, 1000))
      stopProc.on('error', () => res())
      setTimeout(() => { try { stopProc.kill() } catch {} res() }, 6000)
    })

    // 第二步：如果端口仍被占用，强制按端口杀进程
    const stillBusy = await isPortInUse(GATEWAY_PORT)
    if (stillBusy) {
      const msg = '[清理] openclaw gateway stop 未能释放端口，尝试强制终止...'
      pushOutput(msg)
      if (global.broadcastOutput) global.broadcastOutput(msg)
      killProcessOnPort(GATEWAY_PORT)
      // 等待端口释放
      await new Promise(r => setTimeout(r, 2000))
    }

    const doneMsg = '[系统] 残留进程清理完成'
    pushOutput(doneMsg)
    if (global.broadcastOutput) global.broadcastOutput(doneMsg)
    resolve()
  })
}

async function startService() {
  if (openclawProcess && !openclawProcess.killed) {
    return { success: false, message: '服务已在运行中' }
  }

  // 确保 Node.js 版本够
  const nodePath = await getNodePath()
  if (nodePath && nodePath !== 'node') {
    const info = await checkNodeVersion(nodePath)
    if (!info.ok) {
      return { success: false, message: `Node.js 版本过低 (${info.version})，需要 ≥22.16。请在环境管理中重新安装 Node.js。` }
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

  // 清空上次退出记录
  lastExitInfo = null
  outputBuffer.length = 0

  // ── 先清理残留的 Gateway 进程（应用重启后旧进程可能仍在运行）──
  await cleanupStaleGateway(bundledCli, npxPath, nodePath)

  return new Promise((resolve) => {
    // 构建 PATH 以确保内置 Node.js + Git 优先
    const gitCmdDir = path.join(BUNDLED_GIT_DIR, 'cmd')
    const envPath = [BUNDLED_NODE_DIR, gitCmdDir, process.env.PATH].filter(Boolean).join(path.delimiter)

    // 优先使用内置 (bundled) 的 openclaw CLI
    const nodePath2 = nodePath || 'node'
    const launchInfo = bundledCli
      ? `${nodePath2} ${bundledCli} gateway`
      : `${npxPath} --no-install openclaw gateway`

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
    let resolved = false

    // 记录启动命令
    const startMsg = `[启动] ${launchInfo} (Node: ${nodePath2})`
    pushOutput(startMsg)
    if (global.broadcastLog) global.broadcastLog(startMsg)
    if (global.broadcastOutput) global.broadcastOutput(startMsg)

    openclawProcess.stdout.on('data', (data) => {
      const text = data.toString()
      text.split('\n').filter(l => l.trim()).forEach(l => pushOutput(l))
      if (global.broadcastLog) global.broadcastLog(text)
      if (global.broadcastOutput) global.broadcastOutput(text)
    })

    openclawProcess.stderr.on('data', (data) => {
      const text = data.toString()
      // stderr 加 [ERR] 前缀方便识别
      text.split('\n').filter(l => l.trim()).forEach(l => pushOutput(`[ERR] ${l}`))
      if (global.broadcastLog) global.broadcastLog(text)
      if (global.broadcastOutput) global.broadcastOutput(text)
    })

    openclawProcess.on('close', (code, signal) => {
      const exitTime = new Date().toLocaleTimeString()
      const runSeconds = processStartTime ? Math.round((Date.now() - processStartTime.getTime()) / 1000) : 0

      // 分析退出原因
      let reason = ''
      const lastLines = outputBuffer.slice(-20).join('\n')
      if (/Node\.js v22/i.test(lastLines)) reason = 'Node.js 版本过低，需要 ≥22.12'
      else if (/already running|lock timeout/i.test(lastLines)) reason = '端口被占用或已有 Gateway 实例在运行'
      else if (/Unrecognized key|Config invalid/i.test(lastLines)) reason = '配置文件格式错误'
      else if (/EADDRINUSE|already in use/i.test(lastLines)) reason = `端口 18789 被其他程序占用`
      else if (code !== 0 && runSeconds < 5) reason = '启动异常（秒退）'

      const exitMsg = `[退出] Gateway 进程已结束 (code: ${code}, signal: ${signal || '无'}, 运行: ${runSeconds}秒)${reason ? ' — 原因: ' + reason : ''}`
      pushOutput(exitMsg)

      lastExitInfo = {
        code, signal: signal || null, time: exitTime, runSeconds,
        reason: reason || (code === 0 ? '正常退出' : `异常退出 (code: ${code})`),
        lastLines: outputBuffer.slice(-30)
      }

      if (global.broadcastLog) global.broadcastLog(exitMsg)
      if (global.broadcastOutput) global.broadcastOutput(exitMsg)

      openclawProcess = null
      processStartTime = null

      // 如果进程在 resolve 之前就退出了（极速崩溃）
      if (!resolved) {
        resolved = true
        resolve({ success: false, message: exitMsg })
      }
    })

    openclawProcess.on('error', (err) => {
      const errMsg = `[错误] Gateway 进程启动失败: ${err.message}`
      pushOutput(errMsg)
      if (global.broadcastLog) global.broadcastLog(errMsg)
      if (global.broadcastOutput) global.broadcastOutput(errMsg)
      openclawProcess = null
      processStartTime = null
      if (!resolved) { resolved = true; resolve({ success: false, message: errMsg }) }
    })

    setTimeout(() => {
      if (!resolved && openclawProcess && !openclawProcess.killed) {
        resolved = true
        resolve({ success: true, message: 'OpenClaw Gateway 已启动', pid: openclawProcess.pid })
      }
    }, 3000) // 等 3 秒判断是否存活（之前 2 秒太短）
  })
}

function stopService() {
  return new Promise(async (resolve) => {
    // 先用 tree-kill 终止我们管理的进程
    if (openclawProcess && !openclawProcess.killed) {
      const pid = openclawProcess.pid
      kill(pid, (err) => {
        if (err) {
          try { kill(pid, 'SIGKILL') } catch { /* ignore */ }
        }
      })
      openclawProcess = null
      processStartTime = null
    }

    // 再用 openclaw gateway stop 清理锁文件和残留进程
    try {
      const nodePath = await getNodePath()
      const bundledCli = getBundledOpenClawCliPath()
      const npxPath = bundledCli ? null : await getNpxPath()
      await cleanupStaleGateway(bundledCli, npxPath, nodePath)
    } catch { /* ignore */ }

    resolve({ success: true, message: 'OpenClaw Gateway 已停止' })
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

// 获取服务端缓冲的进程输出（页面刷新也能看到历史）
router.get('/output', (req, res) => {
  res.json({ lines: outputBuffer.slice(), lastExitInfo })
})

module.exports = router

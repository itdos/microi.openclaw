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
const { getNodePath, getNpxPath, checkNodeVersion, BUNDLED_NODE_DIR, BUNDLED_GIT_DIR, getBundledOpenClawCliPath, OPENCLAW_HOME } = require('../utils')
const fs = require('fs')
const os = require('os')

let openclawProcess = null
let processStartTime = null
let startupPhase = null    // null | 'starting' | 'ready' | 'timeout' | 'failed'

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
    startupPhase,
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
      // Windows: netstat + taskkill（匹配 LISTENING 和 ESTABLISHED）
      try {
        const output = execSync(`netstat -ano`, { encoding: 'utf8', timeout: 5000 })
        for (const line of output.split('\n')) {
          // 匹配 :port 后跟空格或行尾，多种状态
          if (line.includes(`:${port} `) || line.includes(`:${port}\t`)) {
            const m = line.trim().match(/\s(\d+)\s*$/)
            if (m && m[1] !== '0') pids.add(m[1])
          }
        }
      } catch { /* netstat may fail */ }
      for (const pid of pids) {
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
 * 清理残留的 Gateway 进程和锁文件
 * 核心策略：先杀进程、再清锁文件、最后验证端口
 */
function cleanupStaleGateway(bundledCli, npxPath, nodePath) {
  return new Promise(async (resolve) => {
    const GATEWAY_PORT = 18789

    // 第一步：无论如何，先强制杀掉占用端口 18789 的进程
    const portBusy = await isPortInUse(GATEWAY_PORT)
    if (portBusy) {
      const stopMsg = '[系统] 检测到端口 18789 被占用，正在强制终止旧 Gateway 进程...'
      pushOutput(stopMsg)
      if (global.broadcastOutput) global.broadcastOutput(stopMsg)

      // 直接按端口杀进程（最可靠）
      killProcessOnPort(GATEWAY_PORT)
      await new Promise(r => setTimeout(r, 3000))

      // 如果仍未释放，再用 openclaw gateway stop 尝试
      const stillBusy = await isPortInUse(GATEWAY_PORT)
      if (stillBusy) {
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
            stopProc = spawn(npxPath, ['--yes', 'openclaw', 'gateway', 'stop'], {
              stdio: ['ignore', 'pipe', 'pipe'],
              env: { ...process.env, PATH: envPath, npm_config_registry: 'https://registry.npmmirror.com' },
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

          stopProc.on('close', () => setTimeout(res, 2000))
          stopProc.on('error', () => res())
          setTimeout(() => { try { stopProc.kill() } catch {} res() }, 8000)
        })

        // 最后手段：再杀一次
        const finalCheck = await isPortInUse(GATEWAY_PORT)
        if (finalCheck) {
          killProcessOnPort(GATEWAY_PORT)
          await new Promise(r => setTimeout(r, 2000))
        }
      }
    }

    // 第二步：删除所有可能的锁文件（进程已死，锁文件可安全删除）
    const lockDirs = [OPENCLAW_HOME, path.join(os.tmpdir(), 'openclaw')]
    for (const dir of lockDirs) {
      try {
        if (!fs.existsSync(dir)) continue
        const files = fs.readdirSync(dir).filter(f => /\.(lock|pid)$/i.test(f) || f === 'gateway.lock' || f === 'gateway.pid')
        for (const f of files) {
          try {
            fs.unlinkSync(path.join(dir, f))
            const msg = `[清理] 已删除锁文件: ${f}`
            pushOutput(msg)
            if (global.broadcastOutput) global.broadcastOutput(msg)
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }

    // 如果有过清理，打印完成
    if (portBusy) {
      const doneMsg = '[系统] 残留进程清理完成'
      pushOutput(doneMsg)
      if (global.broadcastOutput) global.broadcastOutput(doneMsg)
    }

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
  startupPhase = 'starting'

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
      : `${npxPath} --yes openclaw gateway`

    if (bundledCli) {
      openclawProcess = spawn(nodePath2, [bundledCli, 'gateway'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath },
        shell: false
      })
    } else {
      openclawProcess = spawn(npxPath, ['--yes', 'openclaw', 'gateway'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PATH: envPath, npm_config_registry: 'https://registry.npmmirror.com' },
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

    // ── 就绪检测（后台异步，不阻塞 HTTP 响应）──
    const READY_RE = /\[gateway\] listening on/i
    const STARTUP_TIMEOUT = 120000 // 120 秒超时

    openclawProcess.stdout.on('data', (data) => {
      const text = data.toString()
      text.split('\n').filter(l => l.trim()).forEach(l => pushOutput(l))
      if (global.broadcastLog) global.broadcastLog(text)
      if (global.broadcastOutput) global.broadcastOutput(text)

      // 检测到 Gateway 真正开始监听 → 标记就绪
      if (startupPhase === 'starting' && READY_RE.test(text)) {
        startupPhase = 'ready'
        const readyMsg = '[系统] ✅ Gateway 启动成功，服务已就绪'
        pushOutput(readyMsg)
        if (global.broadcastOutput) global.broadcastOutput(readyMsg)
      }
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
      if (startupPhase === 'starting') startupPhase = 'failed'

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
      startupPhase = 'failed'
      if (!resolved) { resolved = true; resolve({ success: false, message: errMsg }) }
    })

    // 超时兜底：120 秒内没检测到 listening 但进程仍在
    setTimeout(() => {
      if (startupPhase === 'starting' && openclawProcess && !openclawProcess.killed) {
        startupPhase = 'timeout'
        const timeoutMsg = '[系统] ⚠️ 启动等待超时（120秒），进程仍在运行，请查看日志确认状态'
        pushOutput(timeoutMsg)
        if (global.broadcastOutput) global.broadcastOutput(timeoutMsg)
      }
    }, STARTUP_TIMEOUT)

    // ── HTTP 立即返回：2 秒后进程仍活着就返回成功（就绪信号由轮询感知）──
    setTimeout(() => {
      if (!resolved) {
        resolved = true
        if (openclawProcess && !openclawProcess.killed) {
          resolve({ success: true, message: 'Gateway 进程已启动，正在等待服务就绪…', pid: openclawProcess.pid })
        } else {
          resolve({ success: false, message: 'Gateway 进程启动后立即退出' })
        }
      }
    }, 2000)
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

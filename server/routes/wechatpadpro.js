/**
 * WeChatPadPro 一键配置管理
 * 下载、配置、启动 WeChatPadPro 服务 + Redis 自动安装 + 自动写入 OpenClaw 微信通道配置
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawn } = require('child_process')
const axios = require('axios')
const { USER_DATA_DIR, OPENCLAW_HOME, downloadFile, extractZip, execAsync } = require('../utils')
const { readAppConfig, saveAppConfig } = require('../app-config')

/** WeChatPadPro 安装目录 */
const PADPRO_DIR = path.join(USER_DATA_DIR, 'tools', 'wechatpadpro')
/** 便携版 Redis 安装目录 */
const REDIS_DIR = path.join(USER_DATA_DIR, 'tools', 'redis')

/** 查找目录内的 WeChatPadPro 可执行文件 */
function findExe(dir) {
  if (!fs.existsSync(dir)) return null
  // 可能在根目录或子目录中
  const candidates = []
  try {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (name.match(/^wechatpadpro.*\.exe$/i)) candidates.push(full)
      if (fs.statSync(full).isDirectory()) {
        try {
          for (const sub of fs.readdirSync(full)) {
            if (sub.match(/^wechatpadpro.*\.exe$/i)) candidates.push(path.join(full, sub))
          }
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
  return candidates[0] || null
}

/** 获取 .env 文件路径（与 exe 同目录） */
function getEnvFilePath() {
  const exe = findExe(PADPRO_DIR)
  if (exe) return path.join(path.dirname(exe), '.env')
  return path.join(PADPRO_DIR, '.env')
}

/** 解析 .env 文件为 key-value 对象 */
function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {}
  const content = fs.readFileSync(filePath, 'utf-8')
  const result = {}
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx > 0) {
      result[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim()
    }
  }
  return result
}

/** 更新 .env 文件中的指定 key（保留注释和结构） */
function updateEnvFile(filePath, updates) {
  if (!fs.existsSync(filePath)) return false
  let content = fs.readFileSync(filePath, 'utf-8')
  for (const [key, value] of Object.entries(updates)) {
    // 匹配 KEY=... 行（可能前面有 # 注释）
    const regex = new RegExp(`^(${key})=.*$`, 'm')
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`)
    } else {
      // key 不存在则追加
      content += `\n${key}=${value}`
    }
  }
  fs.writeFileSync(filePath, content, 'utf-8')
  return true
}

// ---------- Redis 管理 ----------

/** 查找 Redis 可执行文件 */
function findRedisExe(dir) {
  if (!fs.existsSync(dir)) return null
  // 可能在根目录或子目录中
  const check = (d) => {
    const p = path.join(d, 'redis-server.exe')
    return fs.existsSync(p) ? p : null
  }
  const direct = check(dir)
  if (direct) return direct
  try {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) {
        const found = check(full)
        if (found) return found
      }
    }
  } catch { /* ignore */ }
  return null
}

let redisProcess = null

/** 检查 Redis 是否在运行 */
async function isRedisRunning(host, port) {
  try {
    // 尝试用 TCP 连接检测
    const net = require('net')
    return new Promise((resolve) => {
      const sock = new net.Socket()
      sock.setTimeout(1500)
      sock.on('connect', () => { sock.destroy(); resolve(true) })
      sock.on('timeout', () => { sock.destroy(); resolve(false) })
      sock.on('error', () => { sock.destroy(); resolve(false) })
      sock.connect(parseInt(port) || 6379, host || '127.0.0.1')
    })
  } catch { return false }
}

// ---------- 进程管理 ----------

let padProProcess = null

/** 检查 WeChatPadPro 进程是否在运行（通过端口或进程对象） */
async function isRunning() {
  // 先检查我们管理的进程
  if (padProProcess && !padProProcess.killed) {
    try { process.kill(padProProcess.pid, 0); return { running: true, pid: padProProcess.pid } }
    catch { padProProcess = null }
  }
  // 检查端口占用（可能是手动启动的）
  const envFile = getEnvFilePath()
  const env = parseEnvFile(envFile)
  const port = env.PORT || '1238'
  try {
    await axios.get(`http://127.0.0.1:${port}/`, { timeout: 2000 })
    return { running: true, pid: null, externalProcess: true }
  } catch (e) {
    // 如果是连接拒绝，说明没在运行；如果是其他响应码，说明服务器在运行
    if (e.response) return { running: true, pid: null, externalProcess: true }
    return { running: false }
  }
}

// ---------- API 路由 ----------

// GET /api/wechatpadpro/status - 综合状态
router.get('/status', async (req, res) => {
  const exe = findExe(PADPRO_DIR)
  const installed = !!exe
  const envFile = getEnvFilePath()
  const envConfig = parseEnvFile(envFile)
  const runStatus = await isRunning()

  // 读取 version.txt
  let version = ''
  if (installed) {
    const verFile = path.join(path.dirname(exe), 'version.txt')
    if (fs.existsSync(verFile)) {
      version = fs.readFileSync(verFile, 'utf-8').trim()
    }
  }

  // 读取应用配置中的 wechat 相关
  const appCfg = readAppConfig()
  const wechatCfg = appCfg.wechatPadPro || {}

  // Redis 状态
  const redisExe = findRedisExe(REDIS_DIR)
  const redisHost = envConfig.REDIS_HOST || '127.0.0.1'
  const redisPort = envConfig.REDIS_PORT || '6379'
  const redisRunning = await isRedisRunning(redisHost, redisPort)

  // MySQL 分解字段（从 Go DSN 解析）
  const mysql = parseMysqlDsn(envConfig.MYSQL_CONNECT_STR || '')

  res.json({
    installed,
    exePath: exe,
    version,
    running: runStatus.running,
    pid: runStatus.pid,
    port: envConfig.PORT || '1238',
    adminKey: envConfig.ADMIN_KEY || '',
    token: wechatCfg.token || '',
    serverUrl: `http://127.0.0.1:${envConfig.PORT || '1238'}`,
    redis: {
      installed: !!redisExe,
      running: redisRunning,
      host: redisHost,
      port: redisPort,
      pass: envConfig.REDIS_PASS || ''
    },
    mysql,
    envConfig: {
      PORT: envConfig.PORT || '1238',
      ADMIN_KEY: envConfig.ADMIN_KEY || '99999',
      REDIS_HOST: redisHost,
      REDIS_PORT: redisPort,
      REDIS_PASS: envConfig.REDIS_PASS || '',
      MYSQL_CONNECT_STR: envConfig.MYSQL_CONNECT_STR || ''
    }
  })
})

// POST /api/wechatpadpro/download - 从 CDN 下载并解压
router.post('/download', async (req, res) => {
  const exe = findExe(PADPRO_DIR)
  if (exe) {
    return res.json({ success: true, message: 'WeChatPadPro 已存在，无需重复下载', exePath: exe })
  }

  const appCfg = readAppConfig()
  const cdnBase = (appCfg.download?.cdnBaseUrl || 'https://static.itdos.com/openclaw').replace(/\/+$/, '')
  const zipUrl = `${cdnBase}/tools/wechatpadpro/windows-amd64.zip`

  const tmpZip = path.join(os.tmpdir(), 'wechatpadpro-download.zip')

  try {
    if (global.broadcastOutput) global.broadcastOutput('[WeChatPadPro] 正在从 CDN 下载...')
    if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] ${zipUrl}`)

    await downloadFile(zipUrl, tmpZip, (pct) => {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] 下载进度: ${pct}%`)
    })

    if (global.broadcastOutput) global.broadcastOutput('[WeChatPadPro] 下载完成，正在解压...')
    fs.mkdirSync(PADPRO_DIR, { recursive: true })
    await extractZip(tmpZip, PADPRO_DIR)
    try { fs.unlinkSync(tmpZip) } catch {}

    const newExe = findExe(PADPRO_DIR)
    if (!newExe) {
      return res.json({ success: false, message: '解压完成但未找到可执行文件' })
    }

    if (global.broadcastOutput) global.broadcastOutput('[WeChatPadPro] 安装完成')
    res.json({ success: true, message: '下载安装完成', exePath: newExe })
  } catch (e) {
    try { fs.unlinkSync(tmpZip) } catch {}
    if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] 下载失败: ${e.message}`)
    res.json({ success: false, message: `下载失败: ${e.message}` })
  }
})

// ---------- MySQL DSN 工具 ----------

/** 解析 Go MySQL DSN 为友好字段：user:pass@tcp(host:port)/db?params → { host, port, user, password, database } */
function parseMysqlDsn(dsn) {
  const result = { host: '', port: '3306', user: '', password: '', database: '' }
  if (!dsn) return result
  // 格式: user:pass@tcp(host:port)/db?...
  const m = dsn.match(/^([^:]*):([^@]*)@tcp\(([^:)]+):?(\d*)\)\/([^?]*)/)
  if (m) {
    result.user = m[1] || ''
    result.password = m[2] || ''
    result.host = m[3] || ''
    result.port = m[4] || '3306'
    result.database = m[5] || ''
  }
  return result
}

/** 从友好字段构建 Go MySQL DSN */
function buildMysqlDsn({ host, port, user, password, database }) {
  return `${user || 'root'}:${password || ''}@tcp(${host || '127.0.0.1'}:${port || '3306'})/${database || 'weixin'}?charset=utf8mb4&parseTime=true&loc=Local`
}

// ---------- Redis 路由 ----------

// POST /api/wechatpadpro/redis/download - 下载便携版 Redis
router.post('/redis/download', async (req, res) => {
  const existing = findRedisExe(REDIS_DIR)
  if (existing) {
    return res.json({ success: true, message: 'Redis 已安装', exePath: existing })
  }

  const appCfg = readAppConfig()
  const cdnBase = (appCfg.download?.cdnBaseUrl || 'https://static.itdos.com/openclaw').replace(/\/+$/, '')
  const zipUrl = `${cdnBase}/tools/redis/windows-amd64.zip`
  const tmpZip = path.join(os.tmpdir(), 'redis-portable-download.zip')

  try {
    if (global.broadcastOutput) global.broadcastOutput('[Redis] 正在从 CDN 下载便携版 Redis...')
    if (global.broadcastOutput) global.broadcastOutput(`[Redis] ${zipUrl}`)

    await downloadFile(zipUrl, tmpZip, (pct) => {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis] 下载进度: ${pct}%`)
    })

    if (global.broadcastOutput) global.broadcastOutput('[Redis] 下载完成，正在解压...')
    fs.mkdirSync(REDIS_DIR, { recursive: true })
    await extractZip(tmpZip, REDIS_DIR)
    try { fs.unlinkSync(tmpZip) } catch {}

    const newExe = findRedisExe(REDIS_DIR)
    if (!newExe) {
      return res.json({ success: false, message: '解压完成但未找到 redis-server.exe' })
    }
    if (global.broadcastOutput) global.broadcastOutput('[Redis] 安装完成')
    res.json({ success: true, message: 'Redis 安装完成', exePath: newExe })
  } catch (e) {
    try { fs.unlinkSync(tmpZip) } catch {}
    if (global.broadcastOutput) global.broadcastOutput(`[Redis] 下载失败: ${e.message}`)
    res.json({ success: false, message: `下载失败: ${e.message}` })
  }
})

// POST /api/wechatpadpro/redis/start - 启动 Redis
router.post('/redis/start', async (req, res) => {
  const envConfig = parseEnvFile(getEnvFilePath())
  const redisPort = envConfig.REDIS_PORT || '6379'
  const running = await isRedisRunning('127.0.0.1', redisPort)
  if (running) {
    return res.json({ success: true, message: `Redis 已在端口 ${redisPort} 运行` })
  }

  const redisExe = findRedisExe(REDIS_DIR)
  if (!redisExe) {
    return res.json({ success: false, message: '未找到 Redis，请先下载' })
  }

  try {
    const args = ['--port', redisPort, '--daemonize', 'no', '--save', '60', '1']
    redisProcess = spawn(redisExe, args, {
      cwd: path.dirname(redisExe),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
      shell: false
    })
    redisProcess.stdout.on('data', (d) => {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis] ${d.toString().trim()}`)
    })
    redisProcess.stderr.on('data', (d) => {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis:ERR] ${d.toString().trim()}`)
    })
    redisProcess.on('close', (code) => {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis] 进程已退出 (code=${code})`)
      redisProcess = null
    })
    redisProcess.on('error', (err) => {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis] 启动错误: ${err.message}`)
      redisProcess = null
    })

    // 等待 Redis 就绪
    let ready = false
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 300))
      if (await isRedisRunning('127.0.0.1', redisPort)) { ready = true; break }
    }

    // 自动回填 .env
    const envFile = getEnvFilePath()
    if (fs.existsSync(envFile)) {
      updateEnvFile(envFile, { REDIS_HOST: '127.0.0.1', REDIS_PORT: redisPort, REDIS_PASS: '' })
    }

    if (ready) {
      if (global.broadcastOutput) global.broadcastOutput(`[Redis] 已启动，端口 ${redisPort}`)
      res.json({ success: true, message: `Redis 已启动 (端口 ${redisPort})` })
    } else {
      res.json({ success: true, message: '进程已启动，可能尚未就绪' })
    }
  } catch (e) {
    res.json({ success: false, message: `启动失败: ${e.message}` })
  }
})

// POST /api/wechatpadpro/redis/stop - 停止 Redis
router.post('/redis/stop', async (req, res) => {
  if (redisProcess && !redisProcess.killed) {
    try {
      if (os.platform() === 'win32') {
        try { await execAsync(`taskkill /PID ${redisProcess.pid} /T /F`, { timeout: 5000 }) } catch {}
      } else {
        redisProcess.kill('SIGTERM')
      }
      redisProcess = null
      if (global.broadcastOutput) global.broadcastOutput('[Redis] 已停止')
      return res.json({ success: true, message: 'Redis 已停止' })
    } catch (e) {
      return res.json({ success: false, message: `停止失败: ${e.message}` })
    }
  }
  res.json({ success: true, message: 'Redis 未在运行' })
})

// ---------- MySQL DSN 路由 ----------

// POST /api/wechatpadpro/mysql/build-dsn - 从友好字段构建 Go DSN 并写入 .env
router.post('/mysql/build-dsn', (req, res) => {
  const { host, port, user, password, database } = req.body
  if (!host || !user || !database) {
    return res.json({ success: false, message: '请填写主机、用户名和数据库名' })
  }
  const dsn = buildMysqlDsn({ host, port, user, password, database })
  const envFile = getEnvFilePath()
  if (fs.existsSync(envFile)) {
    updateEnvFile(envFile, { MYSQL_CONNECT_STR: dsn })
  }
  res.json({ success: true, dsn, message: 'MySQL 连接已保存' })
})

// GET /api/wechatpadpro/env - 读取 .env 配置
router.get('/env', (req, res) => {
  const envFile = getEnvFilePath()
  const config = parseEnvFile(envFile)
  res.json({ success: true, config, filePath: envFile })
})

// POST /api/wechatpadpro/env - 更新 .env 配置
router.post('/env', (req, res) => {
  const { updates } = req.body
  if (!updates || typeof updates !== 'object') {
    return res.json({ success: false, message: '缺少 updates 参数' })
  }
  // 安全校验：只允许修改白名单内的配置项
  const ALLOWED_KEYS = ['PORT', 'ADMIN_KEY', 'REDIS_HOST', 'REDIS_PORT', 'REDIS_PASS', 'REDIS_DB', 'MYSQL_CONNECT_STR', 'DEBUG', 'HOST']
  const safeUpdates = {}
  for (const [k, v] of Object.entries(updates)) {
    if (ALLOWED_KEYS.includes(k) && typeof v === 'string') {
      safeUpdates[k] = v
    }
  }
  const envFile = getEnvFilePath()
  if (!fs.existsSync(envFile)) {
    return res.json({ success: false, message: '.env 文件不存在，请先下载 WeChatPadPro' })
  }
  updateEnvFile(envFile, safeUpdates)
  res.json({ success: true, message: '配置已保存' })
})

// POST /api/wechatpadpro/start - 启动服务
router.post('/start', async (req, res) => {
  const runStatus = await isRunning()
  if (runStatus.running) {
    return res.json({ success: true, message: '服务已在运行中', pid: runStatus.pid })
  }

  const exe = findExe(PADPRO_DIR)
  if (!exe) {
    return res.json({ success: false, message: '未找到 WeChatPadPro 可执行文件，请先下载' })
  }

  try {
    const workDir = path.dirname(exe)
    padProProcess = spawn(exe, [], {
      cwd: workDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
      shell: false
    })

    padProProcess.stdout.on('data', (d) => {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] ${d.toString().trim()}`)
    })
    padProProcess.stderr.on('data', (d) => {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro:ERR] ${d.toString().trim()}`)
    })
    padProProcess.on('close', (code) => {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] 进程已退出 (code=${code})`)
      padProProcess = null
    })
    padProProcess.on('error', (err) => {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] 启动错误: ${err.message}`)
      padProProcess = null
    })

    // 等待服务就绪（最多 10 秒）
    const envConfig = parseEnvFile(getEnvFilePath())
    const port = envConfig.PORT || '1238'
    let ready = false
    for (let i = 0; i < 20; i++) {
      await new Promise(r => setTimeout(r, 500))
      try {
        await axios.get(`http://127.0.0.1:${port}/`, { timeout: 1000 })
        ready = true
        break
      } catch (e) {
        if (e.response) { ready = true; break }
      }
    }

    if (ready) {
      if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] 服务已启动，端口 ${port}`)
      res.json({ success: true, message: `服务已启动 (端口 ${port})`, pid: padProProcess?.pid })
    } else {
      res.json({ success: true, message: '进程已启动，但服务可能尚未就绪', pid: padProProcess?.pid })
    }
  } catch (e) {
    res.json({ success: false, message: `启动失败: ${e.message}` })
  }
})

// POST /api/wechatpadpro/stop - 停止服务
router.post('/stop', async (req, res) => {
  if (padProProcess && !padProProcess.killed) {
    try {
      // Windows 下用 taskkill 杀进程树
      if (os.platform() === 'win32') {
        const { execAsync } = require('../utils')
        try { await execAsync(`taskkill /PID ${padProProcess.pid} /T /F`, { timeout: 5000 }) } catch {}
      } else {
        padProProcess.kill('SIGTERM')
      }
      padProProcess = null
      if (global.broadcastOutput) global.broadcastOutput('[WeChatPadPro] 服务已停止')
      return res.json({ success: true, message: '服务已停止' })
    } catch (e) {
      return res.json({ success: false, message: `停止失败: ${e.message}` })
    }
  }
  res.json({ success: true, message: '服务未在运行' })
})

// POST /api/wechatpadpro/gen-token - 生成 WeChatPadPro 授权 Token
router.post('/gen-token', async (req, res) => {
  const envConfig = parseEnvFile(getEnvFilePath())
  const port = envConfig.PORT || '1238'
  const adminKey = envConfig.ADMIN_KEY || '99999'
  const days = req.body.days || 365

  const apiUrl = `http://127.0.0.1:${port}/admin/GenAuthKey1`

  try {
    const resp = await axios.post(apiUrl, { Count: 1, Days: days }, {
      params: { key: adminKey },
      timeout: 10000
    })
    // 响应中提取 token — 实际响应格式: { Code: 200, Data: { authKeys: ['xxx'] }, Text: '...' }
    const data = resp.data
    let token = ''
    if (data && data.Data && data.Data.authKeys && data.Data.authKeys.length) {
      token = data.Data.authKeys[0]
    } else if (typeof data === 'string') {
      token = data.trim()
    } else if (data && data.data) {
      token = Array.isArray(data.data) ? data.data[0] : String(data.data)
    } else {
      token = JSON.stringify(data)
    }

    // 保存 token 到应用配置
    const appCfg = readAppConfig()
    appCfg.wechatPadPro = appCfg.wechatPadPro || {}
    appCfg.wechatPadPro.token = token
    appCfg.wechatPadPro.serverUrl = `http://127.0.0.1:${port}`
    saveAppConfig(appCfg)

    if (global.broadcastOutput) global.broadcastOutput(`[WeChatPadPro] Token 已生成 (有效期 ${days} 天)`)
    res.json({ success: true, token, message: `Token 已生成（有效期 ${days} 天）` })
  } catch (e) {
    const msg = e.response ? `服务返回错误 ${e.response.status}` : e.message
    res.json({ success: false, message: `生成 Token 失败: ${msg}（请确保服务已启动）` })
  }
})

// POST /api/wechatpadpro/apply-config - 将 wechat 通道配置写入 openclaw.json
router.post('/apply-config', (req, res) => {
  const appCfg = readAppConfig()
  const wechatPadPro = appCfg.wechatPadPro || {}
  const envConfig = parseEnvFile(getEnvFilePath())
  const port = envConfig.PORT || '1238'

  const serverUrl = wechatPadPro.serverUrl || `http://127.0.0.1:${port}`
  const token = req.body.token || wechatPadPro.token || ''

  if (!token) {
    return res.json({ success: false, message: '缺少 Token，请先生成' })
  }

  // 读取或创建 openclaw.json
  const configFile = path.join(OPENCLAW_HOME, 'openclaw.json')
  let config = {}
  if (fs.existsSync(configFile)) {
    try { config = JSON.parse(fs.readFileSync(configFile, 'utf-8')) } catch {}
  }

  // 写入/更新 channels.wechat
  config.channels = config.channels || {}
  config.channels.wechat = config.channels.wechat || {}
  config.channels.wechat.enabled = true
  config.channels.wechat.serverUrl = serverUrl
  config.channels.wechat.token = token

  // 设置合理的默认值（如果用户之前没配过）
  if (!config.channels.wechat.dmPolicy) config.channels.wechat.dmPolicy = 'pairing'
  if (!config.channels.wechat.groupPolicy) config.channels.wechat.groupPolicy = 'allowlist'
  if (config.channels.wechat.requireMention === undefined) config.channels.wechat.requireMention = true
  if (!config.channels.wechat.historyLimit) config.channels.wechat.historyLimit = 10

  fs.mkdirSync(OPENCLAW_HOME, { recursive: true })
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2), 'utf-8')

  // 同步保存到应用配置
  appCfg.wechatPadPro = appCfg.wechatPadPro || {}
  appCfg.wechatPadPro.token = token
  appCfg.wechatPadPro.serverUrl = serverUrl
  saveAppConfig(appCfg)

  if (global.broadcastOutput) global.broadcastOutput('[WeChatPadPro] 微信通道配置已写入 openclaw.json')
  res.json({ success: true, message: '微信通道配置已应用到 OpenClaw' })
})

// 应用退出时清理进程
process.on('exit', () => {
  if (padProProcess && !padProProcess.killed) {
    try { padProProcess.kill() } catch {}
  }
  if (redisProcess && !redisProcess.killed) {
    try { redisProcess.kill() } catch {}
  }
})

module.exports = router

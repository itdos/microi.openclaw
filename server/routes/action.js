/**
 * 快捷操作路由
 */
const express = require('express')
const router = express.Router()
const { exec } = require('child_process')
const os = require('os')
const path = require('path')
const { execAsync, getNpmPath, getNpxPath, getGitPath, getNodePath, getBundledOpenClawCliPath, OPENCLAW_HOME, BUNDLED_NODE_DIR } = require('../utils')

router.post('/', async (req, res) => {
  const { action } = req.body

  // 构建 PATH 确保内置 Node.js 优先
  const envPath = BUNDLED_NODE_DIR
    ? `${BUNDLED_NODE_DIR}${path.delimiter}${process.env.PATH}`
    : process.env.PATH

  switch (action) {
    case 'install_env': {
      try {
        const bundledCli = getBundledOpenClawCliPath()
        if (bundledCli) {
          if (global.broadcastLog) global.broadcastLog('[INFO] 已检测到内置 OpenClaw CLI，无需在线安装')
          return res.json({ success: true, message: '已使用内置 OpenClaw CLI' })
        }

        const npmPath = await getNpmPath()
        if (!npmPath) return res.json({ success: false, message: 'Node.js 未安装，请先在环境管理中安装 Node.js' })
        // 修复 git SSH → HTTPS
        const gitPath = await getGitPath()
        if (gitPath) {
          try {
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "ssh://git@github.com/"`)
            await execAsync(`"${gitPath}" config --global url."https://github.com/".insteadOf "git@github.com:"`)
          } catch { /* ignore */ }
        }
        if (global.broadcastLog) global.broadcastLog('[INFO] 开始在线安装 OpenClaw（使用 npmmirror）...')
        await execAsync(`"${npmPath}" install -g openclaw@latest --registry=https://registry.npmmirror.com`, {
          timeout: 180000,
          env: { ...process.env, PATH: envPath, npm_config_registry: 'https://registry.npmmirror.com' }
        })
        if (global.broadcastLog) global.broadcastLog('[INFO] OpenClaw 安装完成 ✅')
        res.json({ success: true, message: 'OpenClaw 安装完成' })
      } catch (e) {
        const msg = e.stderr || e.message || '安装失败'
        if (global.broadcastLog) global.broadcastLog('[ERROR] 安装失败: ' + msg)
        res.json({ success: false, message: msg })
      }
      break
    }
    case 'start':
    case 'stop':
    case 'restart': {
      try {
        const http = require('http')
        const port = process.env.PORT || 5567
        const options = { hostname: '127.0.0.1', port, path: `/api/service/${action}`, method: 'POST', headers: { 'Content-Type': 'application/json' } }
        const proxyReq = http.request(options, (proxyRes) => {
          let body = ''
          proxyRes.on('data', chunk => { body += chunk })
          proxyRes.on('end', () => {
            try { res.json(JSON.parse(body)) } catch { res.json({ success: false, message: body }) }
          })
        })
        proxyReq.on('error', () => {
          res.json({ success: false, message: '请通过服务管理页面操作' })
        })
        proxyReq.end()
      } catch {
        res.json({ success: false, message: '请通过服务管理页面操作' })
      }
      break
    }
    case 'update': {
      try {
        const npmPath = await getNpmPath()
        if (!npmPath) return res.json({ success: false, message: 'Node.js 未安装，请先安装环境' })
        if (global.broadcastLog) global.broadcastLog('[INFO] 正在更新 OpenClaw...')
        const { stdout } = await execAsync(`"${npmPath}" update -g openclaw`, {
          timeout: 300000,
          env: { ...process.env, PATH: envPath }
        })
        if (global.broadcastLog) global.broadcastLog(`[INFO] 更新完成: ${stdout}`)
        res.json({ success: true, message: stdout || '已是最新版本' })
      } catch (e) {
        res.json({ success: false, message: e.stderr || e.message })
      }
      break
    }
    case 'open_dir': {
      const dir = OPENCLAW_HOME
      const cmd = os.platform() === 'win32' ? `explorer "${dir}"`
        : os.platform() === 'darwin' ? `open "${dir}"`
          : `xdg-open "${dir}"`
      exec(cmd)
      res.json({ success: true, message: '已打开目录' })
      break
    }
    case 'onboard': {
      // 运行 openclaw onboard 初始化向导
      try {
        const bundledCli = getBundledOpenClawCliPath()
        const nodePath = await getNodePath()
        const npxPath = await getNpxPath()
        if (!bundledCli && !npxPath) return res.json({ success: false, message: 'Node.js 未安装' })
        if (global.broadcastLog) global.broadcastLog('[INFO] 正在运行 OpenClaw 初始化向导...')
        const cmd = bundledCli && nodePath
          ? `"${nodePath}" "${bundledCli}" onboard`
          : `"${npxPath}" --no-install openclaw onboard`
        const { stdout } = await execAsync(cmd, { timeout: 120000, env: { ...process.env, PATH: envPath } })
        res.json({ success: true, message: stdout || '初始化完成' })
      } catch (e) {
        res.json({ success: false, message: e.stderr || e.message })
      }
      break
    }
    default:
      res.json({ success: false, message: '未知操作: ' + action })
  }
})

module.exports = router

/**
 * 快捷操作路由
 */
const express = require('express')
const router = express.Router()
const { exec } = require('child_process')
const os = require('os')
const path = require('path')
const { execAsync, getPythonPath, getPipPath, getGitPath, OPENCLAW_DIR } = require('../utils')

router.post('/', async (req, res) => {
  const { action } = req.body

  switch (action) {
    case 'install_env': {
      // 一键安装全部依赖
      try {
        const pythonPath = await getPythonPath()
        if (!pythonPath) return res.json({ success: false, message: 'Python 未安装，请先在环境管理中安装 Python' })
        if (global.broadcastLog) global.broadcastLog('[INFO] 开始安装 OpenClaw 依赖...')
        const reqFile = path.join(OPENCLAW_DIR, 'requirements.txt')
        const fs = require('fs')
        if (fs.existsSync(reqFile)) {
          await execAsync(`"${pythonPath}" -m pip install -r requirements.txt`, { cwd: OPENCLAW_DIR, timeout: 300000 })
          if (global.broadcastLog) global.broadcastLog('[INFO] Python 依赖安装完成')
        }
        if (global.broadcastLog) global.broadcastLog('[INFO] 开始安装 Playwright + Chromium...')
        await execAsync(`"${pythonPath}" -m pip install playwright`, { cwd: OPENCLAW_DIR, timeout: 300000 })
        await execAsync(`"${pythonPath}" -m playwright install chromium`, { timeout: 600000 })
        if (global.broadcastLog) global.broadcastLog('[INFO] 环境安装完成 ✅')
        res.json({ success: true, message: '环境安装完成' })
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
      // 转发到 service 路由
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
        const gitPath = await getGitPath()
        if (!gitPath) return res.json({ success: false, message: 'Git 未安装，请先在环境管理中安装 Git' })
        const { stdout } = await execAsync(`"${gitPath}" pull`, { cwd: OPENCLAW_DIR })
        if (global.broadcastLog) global.broadcastLog(`[INFO] Git pull: ${stdout}`)
        res.json({ success: true, message: stdout || '已是最新版本' })
      } catch (e) {
        res.json({ success: false, message: e.stderr || e.message })
      }
      break
    }
    case 'open_dir': {
      const cmd = os.platform() === 'win32' ? `explorer "${OPENCLAW_DIR}"`
        : os.platform() === 'darwin' ? `open "${OPENCLAW_DIR}"`
          : `xdg-open "${OPENCLAW_DIR}"`
      exec(cmd)
      res.json({ success: true, message: '已打开目录' })
      break
    }
    default:
      res.json({ success: false, message: '未知操作: ' + action })
  }
})

module.exports = router

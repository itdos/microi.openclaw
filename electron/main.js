/**
 * Electron 主进程
 * 启动内嵌 Express 服务 → 打开桌面窗口
 */
const { app, BrowserWindow, shell, dialog, Tray, Menu, nativeImage } = require('electron')
const path = require('path')
const fs = require('fs')
const http = require('http')

// 根据是否打包确定资源路径
const isPacked = app.isPackaged
const rootDir = isPacked ? process.resourcesPath : path.resolve(__dirname, '..')

// 设置 OpenClaw 目录（打包后在用户数据目录下）
const userDataDir = app.getPath('userData')
const openclawDir = isPacked
  ? path.join(userDataDir, 'OpenClaw')
  : path.join(rootDir, 'OpenClaw')

// 注入给 server/utils.js 使用
process.env.OPENCLAW_DIR = openclawDir
process.env.APP_ROOT = rootDir
process.env.USER_DATA_DIR = userDataDir

let mainWindow = null
let serverInstance = null
let actualPort = null
let tray = null
let isQuitting = false

const BASE_PORT = 5567
const MAX_PORT_RETRIES = 10

/** 启动内嵌 Express 服务器（自动端口重试） */
function startServer() {
  return new Promise(async (resolve, reject) => {
    try {
      const serverIndex = path.join(__dirname, '..', 'server', 'index.js')
      const { server, startListening } = require(serverIndex)
      serverInstance = server

      for (let i = 0; i < MAX_PORT_RETRIES; i++) {
        const port = BASE_PORT + i
        try {
          const actualPort = await startListening(port)
          console.log(`[Electron] Express 服务已启动: http://localhost:${actualPort}`)
          resolve(actualPort)
          return
        } catch (err) {
          if (err.code === 'EADDRINUSE' && i < MAX_PORT_RETRIES - 1) {
            console.warn(`[Electron] 端口 ${port} 被占用，尝试 ${port + 1}`)
            continue
          }
          throw err
        }
      }
      reject(new Error(`端口 ${BASE_PORT}-${BASE_PORT + MAX_PORT_RETRIES - 1} 全部被占用`))
    } catch (err) {
      reject(err)
    }
  })
}

/** 创建主窗口 */
function createWindow(port) {
  const appVersion = require('../package.json').version
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: `OpenClaw 吾码小龙虾 V${appVersion}`,
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0a0a0f',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    },
    // 无标题栏样式（可选，保持原生体验）
    // frame: false,
    // titleBarStyle: 'hiddenInset',
  })

  // 加载页面
  const loadUrl = `http://localhost:${port}`
  mainWindow.loadURL(loadUrl)

  // 开发模式打开 DevTools
  if (!isPacked) {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  // 外部链接用系统浏览器打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // 阻止 HTML <title> 标签覆盖窗口标题
  mainWindow.on('page-title-updated', (e) => e.preventDefault())

  // 点击关闭按钮时最小化到托盘（而不是退出）
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault()
      mainWindow.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

/** 创建系统托盘 */
function createTray() {
  // 使用 icon.png 创建托盘图标
  const iconPath = path.join(__dirname, 'icon.png')
  let trayIcon
  try {
    trayIcon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
  } catch {
    trayIcon = nativeImage.createEmpty()
  }

  tray = new Tray(trayIcon)
  tray.setToolTip('Microi.OpenClaw 吾码小龙虾')

  updateTrayMenu()

  // 双击托盘图标显示窗口
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show()
      mainWindow.focus()
    }
  })
}

/** 更新托盘菜单 */
function updateTrayMenu() {
  if (!tray) return
  const menu = Menu.buildFromTemplate([
    {
      label: '显示窗口',
      click: () => { if (mainWindow) { mainWindow.show(); mainWindow.focus() } }
    },
    { type: 'separator' },
    {
      label: '启动 Gateway',
      click: () => { if (actualPort) callApi('POST', '/api/service/start') }
    },
    {
      label: '停止 Gateway',
      click: () => { if (actualPort) callApi('POST', '/api/service/stop') }
    },
    {
      label: '重启 Gateway',
      click: () => { if (actualPort) callApi('POST', '/api/service/restart') }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => { isQuitting = true; app.quit() }
    }
  ])
  tray.setContextMenu(menu)
}

/** 调用内嵌 Express API */
function callApi(method, apiPath) {
  const options = {
    hostname: '127.0.0.1',
    port: actualPort,
    path: apiPath,
    method,
    headers: { 'Content-Type': 'application/json' }
  }
  const req = http.request(options)
  req.on('error', () => {})
  if (method === 'POST') req.write('{}')
  req.end()
}

// ──── 应用生命周期 ────

app.whenReady().then(async () => {
  try {
    actualPort = await startServer()
    createTray()
    createWindow(actualPort)
  } catch (err) {
    dialog.showErrorBox('启动失败', `Express 服务器启动失败:\n${err.message}`)
    app.quit()
  }
})

app.on('window-all-closed', () => {
  // 托盘模式下不退出
  if (process.platform === 'darwin') return
  // Windows/Linux：如果不是主动退出，不真正关闭
  if (!isQuitting) return
  app.quit()
})

app.on('activate', () => {
  if (mainWindow === null && actualPort) {
    createWindow(actualPort)
  }
})

app.on('before-quit', () => {
  // 清理 OpenClaw Gateway 进程
  try {
    const pi = global.getOpenClawProcess ? global.getOpenClawProcess() : null
    if (pi && pi.running && pi.pid) require('tree-kill')(pi.pid)
  } catch {}
  // 关闭 Express 服务器
  if (serverInstance) {
    try { serverInstance.close() } catch {}
  }
})

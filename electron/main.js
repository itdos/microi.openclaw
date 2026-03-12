/**
 * Electron 主进程
 * 启动内嵌 Express 服务 → 打开桌面窗口
 */
const { app, BrowserWindow, shell, dialog } = require('electron')
const path = require('path')
const fs = require('fs')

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

let mainWindow = null
let serverInstance = null

function getServerPort() {
  return process.env.PORT || 5567
}

/** 启动内嵌 Express 服务器 */
function startServer() {
  return new Promise((resolve, reject) => {
    try {
      // 服务端代码路径
      const serverPath = isPacked
        ? path.join(process.resourcesPath, 'server')
        : path.join(__dirname, '..', 'server')

      // 清除 require cache 以便重新加载
      const serverIndex = path.join(serverPath, 'index.js')
      const { server } = require(serverIndex)

      server.on('listening', () => {
        const port = server.address().port
        console.log(`[Electron] Express 服务已启动: http://localhost:${port}`)
        resolve(port)
      })

      server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          // 端口被占用，尝试另一个
          console.warn(`[Electron] 端口 ${getServerPort()} 被占用，使用随机端口`)
          process.env.PORT = '0'
          server.listen(0)
        } else {
          reject(err)
        }
      })

      serverInstance = server
    } catch (err) {
      reject(err)
    }
  })
}

/** 创建主窗口 */
function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Microi.OpenClaw',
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

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

// ──── 应用生命周期 ────

app.whenReady().then(async () => {
  try {
    const port = await startServer()
    createWindow(port)
  } catch (err) {
    dialog.showErrorBox('启动失败', `Express 服务器启动失败:\n${err.message}`)
    app.quit()
  }
})

app.on('window-all-closed', () => {
  // macOS 上通常不退出
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (mainWindow === null) {
    const port = serverInstance?.address()?.port || getServerPort()
    createWindow(port)
  }
})

app.on('before-quit', () => {
  // 关闭 Express 服务器
  if (serverInstance) {
    try { serverInstance.close() } catch {}
  }
})

/**
 * 应用持久化配置
 * 存储在用户数据目录，重装 exe 不会覆盖：
 *   Windows: %APPDATA%/microi-openclaw/config.json
 *   macOS:   ~/Library/Application Support/microi-openclaw/config.json
 *   Linux:   ~/.config/microi-openclaw/config.json
 */
const fs = require('fs')
const path = require('path')
const os = require('os')

const APP_NAME = 'microi-openclaw'

/** 获取跨平台持久化配置目录 */
function getAppConfigDir() {
  const platform = os.platform()
  if (platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), APP_NAME)
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME)
  }
  // Linux / 其他
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), APP_NAME)
}

const CONFIG_DIR = getAppConfigDir()
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json')

/** 当前配置版本，新增字段时递增 */
const CONFIG_VERSION = 2

/** 默认配置 */
const DEFAULT_CONFIG = {
  _version: CONFIG_VERSION,
  provider: 'deepseek',
  apiKey: '',
  apiKeys: {},
  model: 'deepseek/deepseek-chat',
  baseUrl: 'https://api.deepseek.com/v1',
  gatewayPort: 18789,
  logLevel: 'info',
  // 远程连接
  remote: {
    serverUrl: '',
    secretKey: ''
  },
  // 下载源配置
  download: {
    source: 'cdn',          // 'npm' | 'cdn'
    cdnBaseUrl: 'https://static.itdos.com/openclaw'
  },
  // WeChatPadPro 配置
  wechatPadPro: {
    token: '',
    serverUrl: 'http://127.0.0.1:1238'
  }
}

/** 读取应用配置（自动补齐新增字段） */
function readAppConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return { ...DEFAULT_CONFIG }
    const raw = fs.readFileSync(CONFIG_FILE, 'utf-8')
    const saved = JSON.parse(raw)
    // 以 DEFAULT_CONFIG 为基底，合并用户保存的值（补齐将来新增的字段）
    const merged = { ...DEFAULT_CONFIG, ...saved }
    // 递归合并嵌套对象（如 remote）
    for (const key of Object.keys(DEFAULT_CONFIG)) {
      if (DEFAULT_CONFIG[key] && typeof DEFAULT_CONFIG[key] === 'object' && !Array.isArray(DEFAULT_CONFIG[key])) {
        merged[key] = { ...DEFAULT_CONFIG[key], ...(saved[key] || {}) }
      }
    }
    merged._version = CONFIG_VERSION
    return merged
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

/** 保存应用配置 */
function saveAppConfig(config) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true })
  const toSave = { ...config, _version: CONFIG_VERSION }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(toSave, null, 2), 'utf-8')
}

module.exports = {
  CONFIG_DIR,
  CONFIG_FILE,
  DEFAULT_CONFIG,
  readAppConfig,
  saveAppConfig,
  getAppConfigDir
}

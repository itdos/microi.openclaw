/**
 * OpenClaw 配置读写（~/.openclaw/openclaw.json）
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const os = require('os')
const { OPENCLAW_HOME } = require('../utils')
const { readAppConfig, saveAppConfig, CONFIG_FILE: APP_CONFIG_FILE } = require('../app-config')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

/**
 * Provider 配置注册表
 * OpenClaw 需要在 models.providers 中注册自定义 provider（baseUrl + apiKey + models），
 * 否则 Gateway 无法识别模型（报 Unknown model 错误）。
 */
const PROVIDER_REGISTRY = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com/v1',
    api: 'openai-completions',
    envKey: 'DEEPSEEK_API_KEY',
    defaultModels: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', api: 'openai-completions', input: ['text'], contextWindow: 65536 },
      { id: 'deepseek-reasoner', name: 'DeepSeek R1', api: 'openai-completions', reasoning: true, input: ['text'], contextWindow: 65536 }
    ]
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    envKey: 'OPENAI_API_KEY',
    defaultModels: [
      { id: 'gpt-4o', name: 'GPT-4o', input: ['text', 'image'], contextWindow: 128000 },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', input: ['text', 'image'], contextWindow: 128000 }
    ]
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com/v1',
    envKey: 'ANTHROPIC_API_KEY',
    defaultModels: [
      { id: 'claude-opus-4-6', name: 'Claude Opus', input: ['text', 'image'], contextWindow: 200000 },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet', input: ['text', 'image'], contextWindow: 200000 }
    ]
  },
  qwen: {
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    api: 'openai-completions',
    envKey: 'QWEN_PORTAL_API_KEY',
    defaultModels: [
      { id: 'qwen-plus', name: 'Qwen Plus', api: 'openai-completions', input: ['text'], contextWindow: 131072 },
      { id: 'qwen-max', name: 'Qwen Max', api: 'openai-completions', input: ['text'], contextWindow: 131072 }
    ]
  },
  ollama: {
    baseUrl: 'http://localhost:11434/v1',
    api: 'openai-completions',
    envKey: '',
    defaultModels: [
      { id: 'llama3.1', name: 'Llama 3.1', api: 'openai-completions', input: ['text'], contextWindow: 8192 }
    ]
  }
}

/**
 * 从应用配置构建 OpenClaw 配置（重装恢复用）
 */
function buildOpenClawConfig(appCfg) {
  const provider = appCfg.provider || 'deepseek'
  const registry = PROVIDER_REGISTRY[provider] || PROVIDER_REGISTRY.deepseek
  const baseUrl = appCfg.baseUrl || registry.baseUrl
  const modelStr = appCfg.model || 'deepseek/deepseek-chat'
  const shortModel = modelStr.includes('/') ? modelStr.split('/').slice(1).join('/') : modelStr
  let modelsToRegister = [...registry.defaultModels]
  if (!modelsToRegister.find(m => m.id === shortModel)) {
    modelsToRegister.push({ id: shortModel, name: shortModel, input: ['text'], contextWindow: 65536 })
  }
  const providerEntry = { baseUrl, apiKey: appCfg.apiKey || '', models: modelsToRegister }
  if (registry.api) providerEntry.api = registry.api
  return {
    models: { providers: { [provider]: providerEntry } },
    agents: { defaults: { model: { primary: modelStr.includes('/') ? modelStr : `${provider}/${modelStr}` } } },
    gateway: { mode: 'local', port: appCfg.gatewayPort || 18789, http: { endpoints: { chatCompletions: { enabled: true } } } },
    logging: { level: appCfg.logLevel || 'info' }
  }
}

// 默认 DeepSeek 配置模板
const DEEPSEEK_TEMPLATE = {
  models: {
    providers: {
      deepseek: {
        baseUrl: 'https://api.deepseek.com/v1',
        api: 'openai-completions',
        apiKey: '',
        models: PROVIDER_REGISTRY.deepseek.defaultModels
      }
    }
  },
  agents: {
    defaults: {
      model: { primary: 'deepseek/deepseek-chat' }
    }
  },
  gateway: {
    mode: 'local',
    port: 18789,
    http: { endpoints: { chatCompletions: { enabled: true } } }
  },
  logging: { level: 'info' }
}

// GET /api/config - 读取配置
router.get('/', (req, res) => {
  try {
    if (!fs.existsSync(CONFIG_FILE)) {
      // OpenClaw 配置不存在，尝试从应用持久化配置恢复
      const appCfg = readAppConfig()
      if (appCfg.apiKey) {
        // 有保存过的配置，自动重建 OpenClaw 配置文件
        const restored = buildOpenClawConfig(appCfg)
        fs.mkdirSync(OPENCLAW_HOME, { recursive: true })
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(restored, null, 2), 'utf-8')
        return res.json({ json: JSON.stringify(restored, null, 2), parsed: restored, isDefault: false, restored: true })
      }
      return res.json({ json: JSON.stringify(DEEPSEEK_TEMPLATE, null, 2), parsed: DEEPSEEK_TEMPLATE, isDefault: true })
    }
    const content = fs.readFileSync(CONFIG_FILE, 'utf-8')
    let parsed = {}
    try { parsed = JSON.parse(content) || {} } catch { /* ignore */ }
    res.json({ json: content, parsed, isDefault: false })
  } catch (e) {
    res.json({ json: '', parsed: {}, error: e.message })
  }
})

// POST /api/config - 保存配置
router.post('/', (req, res) => {
  try {
    const { json: jsonContent, config } = req.body
    let content = ''

    if (jsonContent) {
      // 验证 JSON 格式
      JSON.parse(jsonContent)
      content = jsonContent
    } else if (config) {
      // 从可视化编辑器构建
      let base = {}
      if (fs.existsSync(CONFIG_FILE)) {
        try { base = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) || {} } catch { /* ignore */ }
      }

      // 合并模型配置
      if (config.provider || config.apiKey || config.model) {
        const provider = config.provider || 'deepseek'
        const registry = PROVIDER_REGISTRY[provider] || PROVIDER_REGISTRY.deepseek
        const baseUrl = config.baseUrl || registry.baseUrl

        // ── models.providers: 注册自定义 provider（OpenClaw 核心需求）──
        base.models = base.models || {}
        base.models.providers = base.models.providers || {}

        // 获取当前已注册的 models，保留用户可能手动添加的
        const existingProvider = base.models.providers[provider] || {}
        const existingModels = existingProvider.models || []

        // 确定要注册的模型列表
        const modelStr = config.model || 'deepseek-chat'
        const shortModel = modelStr.includes('/') ? modelStr.split('/').slice(1).join('/') : modelStr
        let modelsToRegister = [...registry.defaultModels]
        // 如果用户指定的模型不在默认列表中，添加进去
        if (!modelsToRegister.find(m => m.id === shortModel)) {
          modelsToRegister.push({ id: shortModel, name: shortModel, input: ['text'], contextWindow: 65536 })
        }
        // 合并已有的自定义模型
        for (const em of existingModels) {
          if (!modelsToRegister.find(m => m.id === em.id)) {
            modelsToRegister.push(em)
          }
        }

        const providerEntry = {
          baseUrl,
          apiKey: config.apiKey || existingProvider.apiKey || '',
          models: modelsToRegister
        }
        // 非 OpenAI/Anthropic 原生 provider 需要显式指定 api 类型，
        // 否则 OpenClaw 默认使用 openai-responses（Responses API），
        // 而 DeepSeek/Qwen/Ollama 等只支持 openai-completions（Chat Completions API）
        if (registry.api) {
          providerEntry.api = registry.api
        }
        base.models.providers[provider] = providerEntry

        // ── agents.defaults.model: 设置默认模型 ──
        base.agents = base.agents || {}
        base.agents.defaults = base.agents.defaults || {}
        base.agents.defaults.model = {
          primary: modelStr.includes('/') ? modelStr : `${provider}/${modelStr}`
        }
      }

      // 合并 Gateway 配置（只取 port）
      if (config.gateway) {
        base.gateway = base.gateway || {}
        if (config.gateway.port) base.gateway.port = config.gateway.port
      }

      // logLevel → 顶层 logging（非 gateway 下）
      if (config.logLevel) {
        base.logging = { level: config.logLevel }
      }

      // browser → 浏览器自动化配置
      if (config.browser) {
        base.browser = base.browser || {}
        base.browser.enabled = config.browser.enabled !== false
        if (config.browser.executablePath) {
          base.browser.executablePath = config.browser.executablePath
        }
        if (config.browser.headless !== undefined) {
          base.browser.headless = config.browser.headless
        }
        // 默认配置文件
        base.browser.defaultProfile = base.browser.defaultProfile || 'openclaw'
      }

      // 确保 gateway.mode = local 且启用 chatCompletions
      base.gateway = base.gateway || {}
      base.gateway.mode = 'local'
      base.gateway.http = base.gateway.http || {}
      base.gateway.http.endpoints = base.gateway.http.endpoints || {}
      base.gateway.http.endpoints.chatCompletions = { enabled: true }

      content = JSON.stringify(base, null, 2)
    }

    if (!content) {
      return res.json({ success: false, message: '配置内容为空' })
    }

    // 确保目录存在
    fs.mkdirSync(OPENCLAW_HOME, { recursive: true })

    // 备份旧配置
    if (fs.existsSync(CONFIG_FILE)) {
      fs.copyFileSync(CONFIG_FILE, CONFIG_FILE + '.bak')
    }
    fs.writeFileSync(CONFIG_FILE, content, 'utf-8')

    // 同步保存到应用持久化配置（重装后可自动恢复）
    if (config) {
      try {
        const appCfg = readAppConfig()
        if (config.provider) appCfg.provider = config.provider
        if (config.apiKey) appCfg.apiKey = config.apiKey
        if (config.model) appCfg.model = config.model
        if (config.baseUrl) appCfg.baseUrl = config.baseUrl
        if (config.gateway && config.gateway.port) appCfg.gatewayPort = config.gateway.port
        if (config.logLevel) appCfg.logLevel = config.logLevel
        saveAppConfig(appCfg)
      } catch { /* 持久化失败不影响主流程 */ }
    }

    if (global.broadcastLog) global.broadcastLog('[INFO] 配置文件已保存')
    res.json({ success: true })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// GET /api/config/templates - 获取预置模板
router.get('/templates', (req, res) => {
  res.json({
    templates: [
      {
        name: 'DeepSeek V3',
        provider: 'deepseek',
        model: 'deepseek/deepseek-chat',
        baseUrl: 'https://api.deepseek.com/v1',
        desc: '推荐 - 高性价比国产大模型'
      },
      {
        name: '通义千问 (Qwen)',
        provider: 'qwen',
        model: 'qwen/qwen-plus',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        desc: '阿里云通义千问，需设置 DashScope API Key'
      },
      {
        name: 'OpenAI GPT-4o',
        provider: 'openai',
        model: 'openai/gpt-4o',
        baseUrl: 'https://api.openai.com/v1',
        desc: 'OpenAI GPT-4o'
      },
      {
        name: 'Claude Opus',
        provider: 'anthropic',
        model: 'anthropic/claude-opus-4-6',
        baseUrl: 'https://api.anthropic.com/v1',
        desc: 'Anthropic Claude'
      },
      {
        name: 'Ollama 本地模型',
        provider: 'ollama',
        model: 'ollama/llama3.1',
        baseUrl: 'http://localhost:11434/v1',
        desc: '本地运行，完全离线，隐私安全'
      }
    ]
  })
})

module.exports = router

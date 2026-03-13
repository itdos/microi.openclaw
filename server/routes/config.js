/**
 * OpenClaw 配置读写（~/.openclaw/openclaw.json）
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const os = require('os')
const { OPENCLAW_HOME } = require('../utils')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

// provider → 环境变量名映射（OpenClaw 通过 env.vars 读取密钥）
const PROVIDER_ENV_KEY = {
  deepseek: 'DEEPSEEK_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  qwen: 'QWEN_PORTAL_API_KEY',
  ollama: '',
  custom: 'OPENAI_API_KEY'
}

// 默认 DeepSeek 配置模板
const DEEPSEEK_TEMPLATE = {
  auth: {
    profiles: {
      'deepseek:default': {
        provider: 'deepseek',
        mode: 'api_key'
      }
    }
  },
  env: { vars: { DEEPSEEK_API_KEY: '' } },
  agents: {
    defaults: {
      model: {
        primary: 'deepseek/deepseek-chat'
      }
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
        const profileKey = `${provider}:default`

        // auth.profiles 只存元数据（不存 apiKey，OpenClaw 不允许）
        base.auth = base.auth || {}
        base.auth.profiles = base.auth.profiles || {}
        base.auth.profiles[profileKey] = { provider, mode: 'api_key' }

        // API Key 存到 env.vars（OpenClaw 从环境变量读取密钥）
        if (config.apiKey) {
          base.env = base.env || {}
          base.env.vars = base.env.vars || {}
          const envKey = PROVIDER_ENV_KEY[provider] || 'OPENAI_API_KEY'
          if (envKey) base.env.vars[envKey] = config.apiKey
        }

        // 自定义 baseUrl 存到 env.vars
        if (config.baseUrl) {
          base.env = base.env || {}
          base.env.vars = base.env.vars || {}
          // 常见的 base URL 环境变量
          const baseEnvKey = provider === 'openai' ? 'OPENAI_API_BASE'
            : provider === 'anthropic' ? 'ANTHROPIC_API_BASE'
            : `${provider.toUpperCase()}_API_BASE`
          base.env.vars[baseEnvKey] = config.baseUrl
        }

        base.agents = base.agents || {}
        base.agents.defaults = base.agents.defaults || {}
        const modelStr = config.model || 'deepseek-chat'
        // OpenClaw 要求 provider/model 格式，自动补全前缀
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
        baseUrl: '',
        desc: '推荐 - 高性价比国产大模型'
      },
      {
        name: '通义千问 (Qwen)',
        provider: 'openai',
        model: 'openai/qwen-plus',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        desc: '阿里云通义千问，需设置 DashScope API Key'
      },
      {
        name: 'OpenAI GPT-4o',
        provider: 'openai',
        model: 'openai/gpt-4o',
        baseUrl: '',
        desc: 'OpenAI GPT-4o'
      },
      {
        name: 'Claude Opus',
        provider: 'anthropic',
        model: 'anthropic/claude-opus-4-6',
        baseUrl: '',
        desc: 'Anthropic Claude'
      },
      {
        name: 'Ollama 本地模型',
        provider: 'openai',
        model: 'openai/llama3.1',
        baseUrl: 'http://localhost:11434',
        desc: '本地运行，完全离线，隐私安全'
      }
    ]
  })
})

module.exports = router

/**
 * 消息平台配置路由
 * 管理飞书、企业微信、钉钉、QQ 等消息平台接入配置
 */
const express = require('express')
const router = express.Router()
const { readAppConfig, saveAppConfig } = require('../app-config')

/**
 * 消息平台注册表（定义每个平台需要的配置字段）
 */
const CHANNEL_REGISTRY = {
  feishu: {
    name: '飞书',
    icon: '🐦',
    fields: [
      { key: 'appId', label: 'App ID', placeholder: '飞书开放平台 → 应用凭证 → App ID' },
      { key: 'appSecret', label: 'App Secret', placeholder: '飞书开放平台 → 应用凭证 → App Secret', secret: true },
      { key: 'encryptKey', label: 'Encrypt Key', placeholder: '事件订阅加密密钥（可选）', secret: true, optional: true },
      { key: 'verificationToken', label: 'Verification Token', placeholder: '事件订阅验证 Token（可选）', optional: true }
    ],
    docs: 'https://open.feishu.cn/document'
  },
  wecom: {
    name: '企业微信',
    icon: '💬',
    fields: [
      { key: 'corpId', label: 'Corp ID', placeholder: '企业微信管理后台 → 我的企业 → 企业ID' },
      { key: 'agentId', label: 'Agent ID', placeholder: '应用管理 → 自建应用 → AgentId' },
      { key: 'secret', label: 'Secret', placeholder: '应用管理 → 自建应用 → Secret', secret: true },
      { key: 'token', label: 'Token', placeholder: '接收消息 API → Token', optional: true },
      { key: 'encodingAESKey', label: 'EncodingAESKey', placeholder: '接收消息 API → EncodingAESKey', secret: true, optional: true }
    ],
    docs: 'https://developer.work.weixin.qq.com/document'
  },
  dingtalk: {
    name: '钉钉',
    icon: '🔔',
    fields: [
      { key: 'appKey', label: 'App Key', placeholder: '钉钉开放平台 → 应用凭证 → AppKey' },
      { key: 'appSecret', label: 'App Secret', placeholder: '钉钉开放平台 → 应用凭证 → AppSecret', secret: true },
      { key: 'robotCode', label: 'Robot Code', placeholder: '机器人 → robotCode（可选）', optional: true },
      { key: 'webhookUrl', label: 'Webhook URL', placeholder: '群机器人 Webhook 地址（可选）', optional: true }
    ],
    docs: 'https://open.dingtalk.com/document'
  },
  qq: {
    name: 'QQ',
    icon: '🐧',
    fields: [
      { key: 'appId', label: 'App ID', placeholder: 'QQ 开放平台 → 应用管理 → AppID' },
      { key: 'appSecret', label: 'App Secret', placeholder: 'QQ 开放平台 → 应用管理 → AppSecret', secret: true },
      { key: 'token', label: 'Token', placeholder: '机器人 → Token', optional: true }
    ],
    docs: 'https://bot.q.qq.com/wiki'
  }
}

// GET /api/channels - 获取消息平台注册表 + 当前配置
router.get('/', (req, res) => {
  try {
    const appCfg = readAppConfig()
    const channels = appCfg.channels || {}
    const result = {}
    for (const [id, registry] of Object.entries(CHANNEL_REGISTRY)) {
      const saved = channels[id] || {}
      result[id] = {
        ...registry,
        enabled: saved.enabled || false,
        config: {}
      }
      // 填充已保存的字段值
      for (const field of registry.fields) {
        result[id].config[field.key] = saved[field.key] || ''
      }
    }
    res.json({ success: true, channels: result })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// POST /api/channels - 保存消息平台配置
router.post('/', (req, res) => {
  try {
    const { channelId, enabled, config } = req.body
    if (!channelId || !CHANNEL_REGISTRY[channelId]) {
      return res.json({ success: false, message: '无效的平台标识' })
    }
    const appCfg = readAppConfig()
    appCfg.channels = appCfg.channels || {}
    appCfg.channels[channelId] = appCfg.channels[channelId] || {}
    if (typeof enabled === 'boolean') {
      appCfg.channels[channelId].enabled = enabled
    }
    if (config && typeof config === 'object') {
      const registry = CHANNEL_REGISTRY[channelId]
      for (const field of registry.fields) {
        if (config[field.key] !== undefined) {
          appCfg.channels[channelId][field.key] = config[field.key]
        }
      }
    }
    saveAppConfig(appCfg)
    if (global.broadcastLog) global.broadcastLog(`[INFO] 消息平台 [${CHANNEL_REGISTRY[channelId].name}] 配置已保存`)
    res.json({ success: true })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// POST /api/channels/test - 测试消息平台连接
router.post('/test', async (req, res) => {
  const { channelId } = req.body
  if (!channelId || !CHANNEL_REGISTRY[channelId]) {
    return res.json({ success: false, message: '无效的平台标识' })
  }
  // 简单验证必填字段是否已填写
  const appCfg = readAppConfig()
  const saved = (appCfg.channels || {})[channelId] || {}
  const registry = CHANNEL_REGISTRY[channelId]
  const missing = registry.fields.filter(f => !f.optional && !saved[f.key])
  if (missing.length) {
    return res.json({ success: false, message: `缺少必填字段: ${missing.map(f => f.label).join(', ')}` })
  }
  res.json({ success: true, message: '配置校验通过，必填字段已填写' })
})

module.exports = router

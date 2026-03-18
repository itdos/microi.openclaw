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

  // 飞书：尝试获取 tenant_access_token 验证凭证
  if (channelId === 'feishu') {
    try {
      const feishuPoll = require('../services/feishu-poll')
      await feishuPoll.getTenantToken()
      return res.json({ success: true, message: '✅ 飞书凭证验证通过，已成功获取 tenant_access_token' })
    } catch (e) {
      return res.json({ success: false, message: `飞书凭证验证失败: ${e.message}` })
    }
  }

  res.json({ success: true, message: '配置校验通过，必填字段已填写' })
})

// ─── 飞书轮询 API ───
const feishuPoll = require('../services/feishu-poll')

// GET /api/channels/feishu-poll - 获取飞书轮询状态
router.get('/feishu-poll', (req, res) => {
  res.json({ success: true, ...feishuPoll.getStatus() })
})

// POST /api/channels/feishu-poll - 设置飞书轮询配置
router.post('/feishu-poll', (req, res) => {
  try {
    const { enabled, interval, includeGroup } = req.body
    const appCfg = readAppConfig()
    appCfg.feishuPoll = appCfg.feishuPoll || {}
    if (typeof enabled === 'boolean') appCfg.feishuPoll.enabled = enabled
    if (typeof interval === 'number' && interval >= 10) appCfg.feishuPoll.interval = interval
    if (typeof includeGroup === 'boolean') appCfg.feishuPoll.includeGroup = includeGroup
    saveAppConfig(appCfg)

    // 根据配置启停轮询
    if (appCfg.feishuPoll.enabled) {
      const feishuCfg = (appCfg.channels || {}).feishu || {}
      if (feishuCfg.appId && feishuCfg.appSecret) {
        feishuPoll.startPolling((appCfg.feishuPoll.interval || 30) * 1000)
        return res.json({ success: true, message: '飞书轮询已启动' })
      } else {
        return res.json({ success: false, message: '请先配置飞书 App ID 和 App Secret' })
      }
    } else {
      feishuPoll.stopPolling()
      return res.json({ success: true, message: '飞书轮询已停止' })
    }
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// POST /api/channels/feishu-poll/test - 飞书轮询测试（立即执行一次）
router.post('/feishu-poll/test', async (req, res) => {
  try {
    await feishuPoll.doPoll()
    res.json({ success: true, message: '轮询测试完成，请查看实时日志' })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// POST /api/channels/feishu-poll/send-test - 飞书发送测试消息
router.post('/feishu-poll/send-test', async (req, res) => {
  try {
    const token = await feishuPoll.getTenantToken()

    // 获取会话列表，找到第一个 p2p 会话
    const chatListRes = await feishuPoll.feishuRequest('GET', '/im/v1/chats?page_size=20', null, token)
    const chats = (chatListRes?.data?.items || [])
    // 优先找 p2p 单聊，没有则找群聊
    const targetChat = chats.find(c => c.chat_type === 'p2p') || chats.find(c => c.chat_type === 'group')

    if (!targetChat) {
      return res.json({ success: false, message: '未找到可用的会话。\n\n请先打开飞书，搜索该机器人的名称，给它发送一条任意消息以建立会话，然后再点击此按钮重试。\n\n提示：在飞书「工作台」→「搜索」中输入机器人名称即可找到。' })
    }

    const chatLabel = targetChat.chat_type === 'p2p' ? '单聊' : '群聊'
    const testMsg = `🤖 OpenClaw 飞书机器人测试消息\n\n✅ 飞书 App 凭证验证通过\n✅ 消息发送功能正常\n📍 会话类型: ${chatLabel}\n⏰ ${new Date().toLocaleString('zh-CN')}`
    await feishuPoll.sendMessage(targetChat.chat_id, testMsg)

    res.json({ success: true, message: `测试消息已发送到${chatLabel}「${targetChat.name || targetChat.chat_id}」，请在飞书中查看` })
  } catch (e) {
    res.json({ success: false, message: '发送失败: ' + e.message })
  }
})

// ─── 飞书长连接 (WebSocket) API ───
const feishuWs = require('../services/feishu-ws')

// GET /api/channels/feishu-ws - 获取长连接状态
router.get('/feishu-ws', (req, res) => {
  res.json({ success: true, ...feishuWs.getStatus() })
})

// POST /api/channels/feishu-ws - 启停长连接
router.post('/feishu-ws', async (req, res) => {
  try {
    const { enabled, includeGroup } = req.body
    const appCfg = readAppConfig()
    appCfg.feishuWs = appCfg.feishuWs || {}
    if (typeof enabled === 'boolean') appCfg.feishuWs.enabled = enabled
    if (typeof includeGroup === 'boolean') appCfg.feishuWs.includeGroup = includeGroup
    saveAppConfig(appCfg)

    if (appCfg.feishuWs.enabled) {
      const feishuCfg = (appCfg.channels || {}).feishu || {}
      if (!feishuCfg.appId || !feishuCfg.appSecret) {
        return res.json({ success: false, message: '请先配置飞书 App ID 和 App Secret' })
      }
      // 启动长连接前先停止轮询（两者互斥）
      feishuPoll.stopPolling()
      const pollCfg = readAppConfig()
      if (pollCfg.feishuPoll) { pollCfg.feishuPoll.enabled = false; saveAppConfig(pollCfg) }

      await feishuWs.start()
      return res.json({ success: true, message: '飞书长连接已启动' })
    } else {
      feishuWs.stop()
      return res.json({ success: true, message: '飞书长连接已停止' })
    }
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// POST /api/channels/feishu-ws/reconnect - 手动重连飞书长连接
router.post('/feishu-ws/reconnect', async (req, res) => {
  try {
    const appCfg = readAppConfig()
    const feishuCfg = (appCfg.channels || {}).feishu || {}
    if (!feishuCfg.appId || !feishuCfg.appSecret) {
      return res.json({ success: false, message: '请先配置飞书 App ID 和 App Secret' })
    }
    await feishuWs.reconnect()
    res.json({ success: true, message: '飞书长连接正在重新连接' })
  } catch (e) {
    res.json({ success: false, message: '重连失败: ' + e.message })
  }
})

// POST /api/channels/feishu-ws/disconnect - 手动断开飞书长连接（不改变 enabled 配置）
router.post('/feishu-ws/disconnect', (req, res) => {
  feishuWs.stop()
  res.json({ success: true, message: '飞书长连接已断开' })
})

module.exports = router

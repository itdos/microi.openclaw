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

  // 飞书：全面检测凭证 + 权限 + 机器人能力
  if (channelId === 'feishu') {
    try {
      const feishuPoll = require('../services/feishu-poll')
      const token = await feishuPoll.getTenantToken()
      const checks = ['✅ 飞书凭证验证通过（tenant_access_token 获取成功）']

      // 检测机器人能力：尝试获取 bot info
      try {
        const botRes = await feishuPoll.feishuRequest('GET', '/bot/v3/info', null, token)
        const bot = botRes?.bot
        if (bot) {
          checks.push(`✅ 机器人「${bot.app_name || '未知'}」能力已启用（open_id: ${bot.open_id || 'N/A'}）`)
        } else {
          checks.push('⚠️ 机器人信息返回为空，请确认已启用「机器人」能力')
        }
      } catch (e) {
        checks.push(`❌ 机器人能力检测失败（${e.message}）\n→ 请在飞书开放平台「应用能力」中添加「机器人」能力`)
      }

      // 检测 im:chat 权限（能否拉取会话列表）
      try {
        const chatRes = await feishuPoll.feishuRequest('GET', '/im/v1/chats?page_size=5', null, token)
        const chatCount = chatRes?.data?.items?.length || 0
        if (chatCount > 0) {
          checks.push(`✅ 会话权限正常（发现 ${chatCount} 个群聊）`)
        } else {
          checks.push('ℹ️ 群聊列表为空（飞书接口仅返回群聊，不含私聊，这是正常的）\n  · 如果只使用私聊，请先开启下方「长连接」或「轮询」模式，给机器人发条消息即可验证')
        }
      } catch (e) {
        checks.push(`❌ 会话权限检测失败（${e.message}）\n→ 请开通权限「im:chat:readonly」并由管理员审批`)
      }

      return res.json({ success: true, message: checks.join('\n') })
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
    const testMsg = `🤖 OpenClaw 飞书机器人测试消息\n\n✅ 飞书 App 凭证验证通过\n✅ 消息发送功能正常\n⏰ ${new Date().toLocaleString('zh-CN')}`

    // ── 方案1：从群聊列表中寻找（/im/v1/chats 只返回群聊，不含单聊） ──
    const chatListRes = await feishuPoll.feishuRequest('GET', '/im/v1/chats?page_size=20', null, token)
    const chats = (chatListRes?.data?.items || [])
    const targetChat = chats.find(c => c.chat_type === 'p2p') || chats.find(c => c.chat_type === 'group')

    if (targetChat) {
      await feishuPoll.sendMessage(targetChat.chat_id, testMsg + `\n📍 会话类型: ${targetChat.chat_type === 'p2p' ? '单聊' : '群聊'}`)
      return res.json({ success: true, message: `测试消息已发送到「${targetChat.name || targetChat.chat_id}」，请在飞书中查看` })
    }

    // ── 方案2：使用之前收到消息时保存的联系人 ──
    const lastContact = feishuPoll.getLastContact()
    if (lastContact?.chatId) {
      try {
        await feishuPoll.sendMessage(lastContact.chatId, testMsg + '\n📍 发送方式: 最近联系人')
        return res.json({ success: true, message: '测试消息已发送给最近联系的用户，请在飞书中查看' })
      } catch (e) {
        if (global.broadcastLog) global.broadcastLog(`[飞书] 通过 chatId 发送失败: ${e.message}`)
      }
    }
    if (lastContact?.openId) {
      try {
        await feishuPoll.sendMessageByOpenId(lastContact.openId, testMsg + '\n📍 发送方式: 最近联系人(open_id)')
        return res.json({ success: true, message: '测试消息已发送给最近联系的用户，请在飞书中查看' })
      } catch (e) {
        if (global.broadcastLog) global.broadcastLog(`[飞书] 通过 openId 发送失败: ${e.message}`)
      }
    }

    // ── 方案3：尝试通过通讯录 API 找到组织中的用户 ──
    try {
      const deptRes = await feishuPoll.feishuRequest('GET', '/contact/v3/users?department_id=0&page_size=1', null, token)
      const firstUser = deptRes?.data?.items?.[0]
      if (firstUser?.open_id) {
        await feishuPoll.sendMessageByOpenId(firstUser.open_id, testMsg + `\n📍 发送给: ${firstUser.name || firstUser.open_id}`)
        return res.json({ success: true, message: `测试消息已发送给「${firstUser.name || '组织用户'}」，请在飞书中查看` })
      }
    } catch (e) {
      if (global.broadcastLog) global.broadcastLog(`[飞书] 通讯录查找用户失败（可能缺少 contact 权限）: ${e.message}`)
    }

    // ── 所有方案都失败 ──
    let msg = '暂时无法自动找到消息接收目标。'
    msg += '\n\n📌 这是因为飞书 API 的限制——机器人无法主动发现私聊会话，只有收到用户消息后才能回复。'
    msg += '\n\n建议通过以下方式验证机器人是否正常工作：'
    msg += '\n\n✅ 方法一（推荐）：'
    msg += '\n  1. 在下方开启「长连接」或「轮询」模式'
    msg += '\n  2. 在飞书中给机器人发一条消息'
    msg += '\n  3. 如果 AI 自动回复了，说明一切正常'
    msg += '\n  4. 之后再点「📤 发送测试消息」就能成功了'
    msg += '\n\n✅ 方法二：把机器人拉入一个群聊'
    msg += '\n  在飞书群设置 → 群机器人 → 添加本应用，然后重试'

    return res.json({ success: false, message: msg })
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

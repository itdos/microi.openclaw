<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">📡 消息平台</h1>
        <p class="subtitle">配置飞书、企业微信、钉钉、QQ 等消息平台接入 AI 对话</p>
      </div>
    </div>

    <div class="channel-list">
      <div v-for="(ch, id) in channels" :key="id" class="channel-card">
        <div class="channel-header">
          <div class="channel-info">
            <span class="channel-icon">{{ ch.icon }}</span>
            <div>
              <div class="channel-name">{{ ch.name }}</div>
              <a :href="ch.docs" target="_blank" class="channel-docs">📖 查看文档</a>
            </div>
          </div>
          <el-switch v-model="ch.enabled" @change="saveChannel(id)" />
        </div>

        <div v-if="ch.enabled" class="channel-fields">
          <div v-for="field in ch.fields" :key="field.key" class="cfg-row">
            <span class="cfg-label">
              {{ field.label }}
              <span v-if="field.optional" class="cfg-optional">（选填）</span>
            </span>
            <el-input
              v-model="ch.config[field.key]"
              :type="field.secret ? 'password' : 'text'"
              :show-password="field.secret"
              :placeholder="field.placeholder"
              class="cfg-input"
            />
          </div>
          <div class="channel-actions">
            <el-button class="btn-ghost" @click="testChannel(id)" :loading="testing === id">🔍 测试连接</el-button>
            <el-button v-if="id === 'feishu'" class="btn-ghost" @click="sendFeishuTestMsg" :loading="feishuSending">📤 发送测试消息</el-button>
            <el-button class="btn-glow" @click="saveChannel(id)" :loading="saving === id">💾 保存配置</el-button>
          </div>
          <div v-if="testResult[id]" :class="['test-result', testResult[id].ok ? 'ok' : 'fail']">
            {{ testResult[id].ok ? '✅' : '❌' }} {{ testResult[id].msg }}
          </div>
          <div v-if="id === 'feishu'" class="feishu-hint">
            <div class="feishu-checklist">
              <div class="checklist-title">📋 飞书机器人配置清单（按顺序操作）</div>
              <ol>
                <li>飞书开放平台 → 创建「企业自建应用」→ 获取 App ID、App Secret 填入上方</li>
                <li>应用能力 → 添加「<b>机器人</b>」能力</li>
                <li>权限管理 → 开通以下权限并由管理员审批：
                  <div class="perm-tags">
                    <code>im:chat:readonly</code> <code>im:message</code> <code>im:message:send_as_bot</code> <code>im:resource</code>
                  </div>
                </li>
                <li>事件订阅 → 请求方式选「<b>长连接</b>」→ 添加事件 <code>im.message.receive_v1</code>（接收消息）</li>
                <li>版本管理与发布 → <b>创建版本</b> → <b>申请发布</b>（管理员审批上线）</li>
                <li>发布后打开飞书搜索机器人名称，发送一条消息，然后点「📤 发送测试消息」验证</li>
              </ol>
            </div>
          </div>

          <!-- ========== 飞书消息接收模式（内嵌在飞书配置卡片中） ========== -->
          <div v-if="id === 'feishu'" class="feishu-recv-section">
            <h4 class="recv-title">🐦 消息接收（无需公网 IP）</h4>

            <!-- 模式切换 -->
            <div class="cfg-row">
              <span class="cfg-label">接收模式</span>
              <el-radio-group v-model="feishuMode" @change="switchFeishuMode" class="feishu-mode-radio">
                <el-radio value="ws">长连接（推荐）</el-radio>
                <el-radio value="poll">轮询</el-radio>
              </el-radio-group>
            </div>

            <!-- 长连接模式 -->
            <template v-if="feishuMode === 'ws'">
              <p class="sec-desc">通过 WebSocket 长连接实时接收飞书消息，需在飞书开放平台 → 事件订阅 → 选择「长连接」模式</p>
              <div class="cfg-row"><span class="cfg-label">启用长连接</span><el-switch v-model="feishuWs.enabled" @change="saveFeishuWs" /></div>
              <div class="cfg-row" v-if="feishuWs.enabled"><span class="cfg-label">监听群消息</span><el-switch v-model="feishuWs.includeGroup" @change="saveFeishuWs" /><span class="cfg-hint-inline">开启后 AI 也会回复群聊中 @机器人 的消息</span></div>
              <div class="cfg-row" v-if="feishuWs.enabled">
                <span class="cfg-label">连接状态</span>
                <span v-if="feishuWs.running" class="poll-status-on">🟢 已连接</span>
                <span v-else-if="feishuWs.connecting" class="poll-status-connecting">🟡 连接中...</span>
                <span v-else class="poll-status-off">🔴 未连接</span>
                <el-button v-if="feishuWs.running || feishuWs.connecting" class="btn-ghost" size="small" :loading="feishuWsDisconnecting" @click="disconnectFeishuWs" style="margin-left:12px">⏹ 断开</el-button>
                <el-button v-if="!feishuWs.connecting" class="btn-ghost" size="small" :loading="feishuWsReconnecting" @click="reconnectFeishuWs" style="margin-left:8px">🔄 {{ feishuWs.running ? '重连' : '连接' }}</el-button>
              </div>
            </template>

            <!-- 轮询模式 -->
            <template v-if="feishuMode === 'poll'">
              <p class="sec-desc">定时拉取飞书新消息并转发给 AI 处理，适合不便开启长连接的场景</p>
              <div class="cfg-row"><span class="cfg-label">启用轮询</span><el-switch v-model="feishuPoll.enabled" @change="saveFeishuPoll" /></div>
              <div class="cfg-row" v-if="feishuPoll.enabled"><span class="cfg-label">轮询间隔</span><el-select v-model="feishuPoll.interval" class="cfg-input" style="width:160px" @change="saveFeishuPoll">
                <el-option :label="'10 秒'" :value="10" />
                <el-option :label="'20 秒'" :value="20" />
                <el-option :label="'30 秒（推荐）'" :value="30" />
                <el-option :label="'60 秒'" :value="60" />
                <el-option :label="'120 秒'" :value="120" />
              </el-select></div>
              <div class="cfg-row" v-if="feishuPoll.enabled"><span class="cfg-label">监听群消息</span><el-switch v-model="feishuPoll.includeGroup" @change="saveFeishuPoll" /><span class="cfg-hint-inline">开启后 AI 也会回复群聊中的消息</span></div>
              <div class="cfg-row" v-if="feishuPoll.enabled">
                <span class="cfg-label">运行状态</span>
                <span :class="feishuPoll.running ? 'poll-status-on' : 'poll-status-off'">{{ feishuPoll.running ? '🟢 轮询中' : '🔴 已停止' }}</span>
                <el-button class="btn-ghost" size="small" :loading="feishuPollTesting" @click="testFeishuPoll" style="margin-left:12px">🔍 立即测试一次</el-button>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <div class="tip-section">
      <h3 class="sec-title">💡 使用说明</h3>
      <ul class="tip-list">
        <li>启用消息平台后，用户可通过对应平台直接与 AI 对话</li>
        <li>每个平台需要在对应的开放平台创建应用并获取凭证</li>
        <li>配置完成后需重启 Gateway 服务使配置生效</li>
        <li>Webhook 回调地址格式：<code>http://你的服务器IP:端口/api/channels/webhook/平台ID</code></li>
      </ul>
    </div>

  </div>
</template>

<script setup>
import { ref, reactive, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const channels = reactive({})
const saving = ref('')
const testing = ref('')
const testResult = reactive({})

// 飞书接收模式
const feishuMode = ref('ws')

// 飞书轮询
const feishuPoll = reactive({ enabled: false, interval: 30, includeGroup: false, running: false })
const feishuPollTesting = ref(false)
const feishuSending = ref(false)

// 飞书长连接
const feishuWs = reactive({ enabled: false, includeGroup: false, running: false, connecting: false })
const feishuWsReconnecting = ref(false)
const feishuWsDisconnecting = ref(false)

async function loadChannels() {
  try {
    const res = await fetch('/api/channels')
    const data = await res.json()
    if (data.success && data.channels) {
      // 清空后填充
      for (const key of Object.keys(channels)) delete channels[key]
      Object.assign(channels, data.channels)
    }
  } catch (e) { ElMessage.error('加载配置失败: ' + e.message) }
}

async function loadFeishuPoll() {
  try {
    const res = await fetch('/api/channels/feishu-poll')
    const data = await res.json()
    if (data.success) {
      feishuPoll.enabled = data.enabled || false
      feishuPoll.interval = data.interval || 30
      feishuPoll.includeGroup = data.includeGroup || false
      feishuPoll.running = data.running || false
    }
  } catch {}
}

async function saveFeishuPoll() {
  try {
    const res = await fetch('/api/channels/feishu-poll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: feishuPoll.enabled, interval: feishuPoll.interval, includeGroup: feishuPoll.includeGroup })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(data.message)
      await loadFeishuPoll()
    } else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
}

async function testFeishuPoll() {
  feishuPollTesting.value = true
  try {
    const res = await fetch('/api/channels/feishu-poll/test', { method: 'POST' })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message)
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('测试失败: ' + e.message) }
  finally { feishuPollTesting.value = false }
}

async function sendFeishuTestMsg() {
  feishuSending.value = true
  try {
    const res = await fetch('/api/channels/feishu-poll/send-test', { method: 'POST' })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message)
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('发送失败: ' + e.message) }
  finally { feishuSending.value = false }
}

async function loadFeishuWs() {
  try {
    const res = await fetch('/api/channels/feishu-ws')
    const data = await res.json()
    if (data.success) {
      feishuWs.enabled = data.enabled || false
      feishuWs.includeGroup = data.includeGroup || false
      feishuWs.running = data.running || false
      feishuWs.connecting = data.connecting || false
    }
  } catch {}
}

async function saveFeishuWs() {
  try {
    const res = await fetch('/api/channels/feishu-ws', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: feishuWs.enabled, includeGroup: feishuWs.includeGroup })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(data.message)
      await loadFeishuWs()
      // 如果开启了长连接，轮询自动关闭，刷新轮询状态
      await loadFeishuPoll()
    } else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
}

async function disconnectFeishuWs() {
  feishuWsDisconnecting.value = true
  try {
    const res = await fetch('/api/channels/feishu-ws/disconnect', { method: 'POST' })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message)
    else ElMessage.error(data.message)
    await loadFeishuWs()
  } catch (e) { ElMessage.error('断开失败: ' + e.message) }
  finally { feishuWsDisconnecting.value = false }
}

async function reconnectFeishuWs() {
  feishuWsReconnecting.value = true
  try {
    const res = await fetch('/api/channels/feishu-ws/reconnect', { method: 'POST' })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message)
    else ElMessage.error(data.message)
    // 延迟一下再刷新状态，给连接建立时间
    setTimeout(() => loadFeishuWs(), 2000)
  } catch (e) { ElMessage.error('重连失败: ' + e.message) }
  finally { feishuWsReconnecting.value = false }
}

function switchFeishuMode(mode) {
  // 切换时如果另一个模式正在运行，提示用户
  if (mode === 'ws' && feishuPoll.running) {
    ElMessage.info('切换到长连接模式后，轮询将自动停止')
  }
  if (mode === 'poll' && feishuWs.running) {
    ElMessage.info('切换到轮询模式后，请手动关闭长连接')
  }
}

async function saveChannel(id) {
  saving.value = id
  try {
    const ch = channels[id]
    const res = await fetch('/api/channels', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: id, enabled: ch.enabled, config: ch.config })
    })
    const data = await res.json()
    if (data.success) ElMessage.success(`${ch.name} 配置已保存`)
    else ElMessage.error(data.message || '保存失败')
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
  finally { saving.value = '' }
}

async function testChannel(id) {
  testing.value = id
  testResult[id] = null
  try {
    const res = await fetch('/api/channels/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: id })
    })
    const data = await res.json()
    testResult[id] = { ok: data.success, msg: data.message }
  } catch (e) { testResult[id] = { ok: false, msg: '测试失败: ' + e.message } }
  finally { testing.value = '' }
}

onActivated(async () => {
  await loadChannels()
  await Promise.all([loadFeishuPoll(), loadFeishuWs()])
  // 根据当前启用状态自动选择模式
  if (feishuWs.enabled || feishuWs.running) feishuMode.value = 'ws'
  else if (feishuPoll.enabled || feishuPoll.running) feishuMode.value = 'poll'
  else feishuMode.value = 'ws' // 默认推荐长连接
})
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.channel-list { display: flex; flex-direction: column; gap: 14px; }
.channel-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; transition: border-color 0.2s; }
.channel-card:hover { border-color: rgba(255,255,255,0.1); }
.channel-header { display: flex; justify-content: space-between; align-items: center; }
.channel-info { display: flex; align-items: center; gap: 12px; }
.channel-icon { font-size: 28px; }
.channel-name { font-size: 15px; font-weight: 600; color: #d0d4e0; }
.channel-docs { font-size: 11px; color: #6b7280; text-decoration: none; }
.channel-docs:hover { color: #f97316; }

.channel-fields { margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.06); }
.cfg-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.cfg-label { font-size: 13px; color: #8b8fa3; min-width: 140px; }
.cfg-optional { font-size: 11px; color: #4b5563; }
.cfg-input { max-width: 420px; }
:deep(.cfg-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }

.channel-actions { display: flex; gap: 10px; margin-top: 8px; }
.btn-glow { background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 10px !important; font-weight: 600; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 10px !important; }

.feishu-poll-section { margin-top: 20px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; }
.feishu-recv-section { margin-top: 16px; padding-top: 16px; border-top: 1px solid rgba(255,255,255,0.06); }
.recv-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin: 0 0 12px 0; }
.sec-desc { font-size: 12px; color: #6b7280; margin-bottom: 14px; }
.poll-status-on { color: #22c55e; font-size: 13px; }
.poll-status-off { color: #6b7280; font-size: 13px; }
.poll-status-connecting { color: #eab308; font-size: 13px; }
.cfg-hint-inline { font-size: 12px; color: #6b7280; margin-left: 8px; }
.feishu-mode-radio { --el-radio-text-color: #d0d4e0; }
:deep(.feishu-mode-radio .el-radio__label) { color: #d0d4e0; }
:deep(.feishu-mode-radio .el-radio__input.is-checked .el-radio__inner) { background: #ef4444; border-color: #ef4444; }
:deep(.feishu-mode-radio .el-radio__input.is-checked + .el-radio__label) { color: #f0f0f5; }

.test-result { margin-top: 10px; font-size: 12px; padding: 8px 12px; border-radius: 8px; white-space: pre-line; line-height: 1.8; }
.test-result.ok { color: #22c55e; background: rgba(34,197,94,0.08); }
.test-result.fail { color: #ef4444; background: rgba(239,68,68,0.08); }
.feishu-hint { font-size: 12px; color: #6b7280; margin-top: 12px; line-height: 1.6; }
.feishu-checklist { background: rgba(249,115,22,0.04); border: 1px solid rgba(249,115,22,0.12); border-radius: 8px; padding: 12px 14px; }
.checklist-title { font-size: 13px; font-weight: 600; color: #d0d4e0; margin-bottom: 8px; }
.feishu-checklist ol { margin: 0; padding-left: 20px; font-size: 12px; color: #8b8fa3; line-height: 2.2; }
.feishu-checklist li { margin-bottom: 2px; }
.feishu-checklist b { color: #f97316; font-weight: 600; }
.perm-tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 2px; }
.perm-tags code { background: rgba(255,255,255,0.06); padding: 1px 6px; border-radius: 4px; font-size: 11px; color: #f97316; }

.tip-section { margin-top: 20px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; }
.sec-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin: 0 0 12px 0; }
.tip-list { margin: 0; padding-left: 20px; font-size: 12px; color: #6b7280; line-height: 2; }
.tip-list code { background: rgba(255,255,255,0.06); padding: 2px 6px; border-radius: 4px; font-size: 11px; color: #f97316; }
</style>

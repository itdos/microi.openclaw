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
            <el-button class="btn-glow" @click="saveChannel(id)" :loading="saving === id">💾 保存配置</el-button>
          </div>
          <div v-if="testResult[id]" :class="['test-result', testResult[id].ok ? 'ok' : 'fail']">
            {{ testResult[id].ok ? '✅' : '❌' }} {{ testResult[id].msg }}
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

onActivated(() => loadChannels())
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

.test-result { margin-top: 10px; font-size: 12px; padding: 8px 12px; border-radius: 8px; }
.test-result.ok { color: #22c55e; background: rgba(34,197,94,0.08); }
.test-result.fail { color: #ef4444; background: rgba(239,68,68,0.08); }

.tip-section { margin-top: 20px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; }
.sec-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin: 0 0 12px 0; }
.tip-list { margin: 0; padding-left: 20px; font-size: 12px; color: #6b7280; line-height: 2; }
.tip-list code { background: rgba(255,255,255,0.06); padding: 2px 6px; border-radius: 4px; font-size: 11px; color: #f97316; }
</style>

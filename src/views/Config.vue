<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">⚙️ AI 模型配置</h1>
        <p class="subtitle">编辑 OpenClaw openclaw.json 配置文件</p>
      </div>
      <div style="display:flex;gap:10px">
        <el-button class="btn-ghost" @click="loadConfig">🔄 重新加载</el-button>
        <el-button class="btn-glow" @click="saveConfig" :loading="saving">💾 保存配置</el-button>
      </div>
    </div>

    <!-- 可视化编辑模式 -->
    <div class="config-tabs">
      <div :class="['tab', { active: mode === 'visual' }]" @click="mode = 'visual'">📋 可视化编辑</div>
      <div :class="['tab', { active: mode === 'json' }]" @click="mode = 'json'">📝 JSON源码</div>
    </div>

    <!-- 可视化编辑 -->
    <div v-show="mode === 'visual'" class="visual-editor">
      <!-- 模型模板 -->
      <div class="config-section">
        <h3 class="sec-title">🎯 选择 AI 模型</h3>
        <p class="sec-desc">点击切换模型厂商，各厂商的 API Key 会分别记忆</p>
        <div class="template-grid">
          <div v-for="t in templates" :key="t.name" :class="['template-card', { selected: visual.provider === t.provider }]" @click="applyTemplate(t)">
            <span class="template-icon">{{ t.icon }}</span>
            <span class="template-name">{{ t.name }}</span>
            <span class="template-check" v-if="visual.provider === t.provider">✓</span>
          </div>
        </div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">🤖 {{ currentTemplateName }} 配置</h3>
        <div class="cfg-row"><span class="cfg-label">API Key</span><el-input v-model="visual.apiKey" class="cfg-input" type="password" show-password :placeholder="visual.provider === 'ollama' ? '本地模型无需 API Key' : '填入 API Key'" @input="onApiKeyInput" /></div>
        <div class="cfg-row"><span class="cfg-label">模型</span><el-select v-model="visual.model" class="cfg-input" filterable allow-create default-first-option placeholder="选择或输入模型名称">
          <el-option v-for="m in modelOptions" :key="m" :label="m" :value="m" />
        </el-select></div>
        <div class="cfg-row"><span class="cfg-label">API 地址</span><el-input v-model="visual.baseUrl" class="cfg-input" placeholder="https://api.deepseek.com/v1" /></div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">🌐 Gateway 配置</h3>
        <div class="cfg-row"><span class="cfg-label">端口</span><el-input-number v-model="visual.gatewayPort" :min="1024" :max="65535" /></div>
        <div class="cfg-row"><span class="cfg-label">日志等级</span><el-select v-model="visual.logLevel" class="cfg-input" style="width:140px">
          <el-option label="debug" value="debug" /><el-option label="info" value="info" /><el-option label="warn" value="warn" /><el-option label="error" value="error" />
        </el-select></div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">🌍 浏览器自动化</h3>
        <p class="sec-desc">启用后 AI 可控制浏览器执行网页操作（如自动登录、发布文章等），基于 CDP 协议</p>
        <div class="cfg-row"><span class="cfg-label">启用浏览器</span><el-switch v-model="visual.browserEnabled" /></div>
        <div class="cfg-row" v-if="visual.browserEnabled"><span class="cfg-label">浏览器路径</span><el-input v-model="visual.browserPath" class="cfg-input" placeholder="留空自动检测 Chrome/Edge"><template #append><el-button @click="detectBrowser" :loading="detectingBrowser">🔍 检测</el-button></template></el-input></div>
        <div class="cfg-row browser-detect-hint" v-if="visual.browserEnabled && browserDetectResult">
          <span :class="browserDetectResult.ok ? 'detect-ok' : 'detect-fail'">{{ browserDetectResult.ok ? '✅' : '❌' }} {{ browserDetectResult.msg }}</span>
        </div>
        <div class="cfg-row" v-if="visual.browserEnabled"><span class="cfg-label">无头模式</span><el-switch v-model="visual.browserHeadless" /><span class="cfg-hint-inline">关闭后可看到浏览器操作过程</span></div>
        <div class="cfg-row browser-tip" v-if="visual.browserEnabled && !visual.browserPath && !browserDetectResult">
          <span class="cfg-hint-inline">💡 未配置浏览器路径？前往「环境管理」一键安装便携版 Chromium</span>
        </div>
      </div>
    </div>

    <!-- JSON源码编辑 -->
    <div v-show="mode === 'json'" class="yaml-editor">
      <textarea v-model="jsonContent" class="yaml-textarea" spellcheck="false"></textarea>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const mode = ref('visual')
const saving = ref(false)
const jsonContent = ref('')
const templates = ref([])
/** 各厂商 API Key 缓存（provider → key） */
const apiKeys = reactive({})
const visual = reactive({ provider: 'deepseek', apiKey: '', model: 'deepseek/deepseek-chat', baseUrl: '', gatewayPort: 18789, logLevel: 'info', browserEnabled: true, browserPath: '', browserHeadless: false })
const detectingBrowser = ref(false)
const browserDetectResult = ref(null)

const currentTemplateName = computed(() => {
  const t = templates.value.find(t => t.provider === visual.provider)
  return t ? t.name : visual.provider
})

const modelOptions = computed(() => {
  const t = templates.value.find(t => t.provider === visual.provider)
  return t?.models || []
})

async function loadConfig() {
  try {
    const res = await fetch('/api/config')
    const data = await res.json()
    if (data.json) jsonContent.value = data.json
    // 加载 per-provider API Key 缓存
    if (data.apiKeys) {
      Object.assign(apiKeys, data.apiKeys)
    }
    if (data.parsed) {
      const p = data.parsed
      // 从 agents.defaults.model.primary 提取 provider
      const primaryModel = p.agents?.defaults?.model?.primary || ''
      if (primaryModel.includes('/')) {
        visual.provider = primaryModel.split('/')[0]
      }
      // 从 models.providers 读取 apiKey 和 baseUrl（OpenClaw 标准格式）
      const provCfg = p.models?.providers?.[visual.provider]
      if (provCfg) {
        visual.apiKey = provCfg.apiKey || ''
        visual.baseUrl = provCfg.baseUrl || ''
      } else {
        visual.apiKey = ''
        visual.baseUrl = ''
      }
      // 把当前配置中读到的 key 写入缓存
      if (visual.provider && visual.apiKey) {
        apiKeys[visual.provider] = visual.apiKey
      }
      // 也把 per-provider 缓存的 key 同步给当前显示
      if (!visual.apiKey && apiKeys[visual.provider]) {
        visual.apiKey = apiKeys[visual.provider]
      }
      // model
      if (primaryModel) visual.model = primaryModel
      // gateway
      if (p.gateway?.port) visual.gatewayPort = p.gateway.port
      // logLevel 从顶层 logging 读取
      if (p.logging?.level) visual.logLevel = p.logging.level
      // browser
      if (p.browser) {
        visual.browserEnabled = p.browser.enabled !== false
        visual.browserPath = p.browser.executablePath || ''
        visual.browserHeadless = p.browser.headless === true
      }
    }
  } catch (e) { ElMessage.error('加载配置失败: ' + e.message) }
}

async function loadTemplates() {
  try {
    const res = await fetch('/api/config/templates')
    const data = await res.json()
    templates.value = data.templates || []
  } catch { /* ignore */ }
}

function applyTemplate(t) {
  // 先保存当前 provider 的 API Key
  if (visual.provider && visual.apiKey) {
    apiKeys[visual.provider] = visual.apiKey
  }
  // 切换到新 provider
  visual.provider = t.provider || 'deepseek'
  visual.model = t.model || ''
  visual.baseUrl = t.baseUrl || ''
  // 从缓存读取该 provider 之前保存的 API Key
  visual.apiKey = apiKeys[visual.provider] || ''
  ElMessage.success(`已切换到 ${t.name}${visual.apiKey ? '' : '，请填写 API Key'}`)
}

/** 实时同步 API Key 到缓存 */
function onApiKeyInput() {
  if (visual.provider) {
    apiKeys[visual.provider] = visual.apiKey
  }
}

/** 检测浏览器可用性 */
async function detectBrowser() {
  detectingBrowser.value = true
  browserDetectResult.value = null
  try {
    const res = await fetch('/api/env/check')
    const data = await res.json()
    if (data.chromium?.installed) {
      browserDetectResult.value = { ok: true, msg: `已检测到: ${data.chromium.version || '可用'}${data.chromium.path ? ' (' + data.chromium.path + ')' : ''}` }
      // 如果用户没有手动填写路径，自动填入检测到的路径
      if (!visual.browserPath && data.chromium.path) {
        visual.browserPath = data.chromium.path
      }
    } else {
      browserDetectResult.value = { ok: false, msg: '未检测到可用的浏览器，请前往「环境管理」安装便携版 Chromium' }
    }
  } catch (e) {
    browserDetectResult.value = { ok: false, msg: '检测失败: ' + e.message }
  } finally {
    detectingBrowser.value = false
  }
}

async function saveConfig() {
  saving.value = true
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    let body
    if (mode.value === 'json') {
      body = { json: jsonContent.value }
    } else {
      // 保存前先确保当前 key 同步到缓存
      if (visual.provider && visual.apiKey) {
        apiKeys[visual.provider] = visual.apiKey
      }
      body = {
        config: {
          provider: visual.provider,
          apiKey: visual.apiKey,
          apiKeys: { ...apiKeys },
          model: visual.model,
          baseUrl: visual.baseUrl,
          gateway: { port: visual.gatewayPort },
          logLevel: visual.logLevel,
          browser: {
            enabled: visual.browserEnabled,
            executablePath: visual.browserPath || undefined,
            headless: visual.browserHeadless
          }
        }
      }
    }
    const res = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
    const data = await res.json()
    if (data.success) {
      ElMessage.success('配置已保存')
      await loadConfig()
    } else {
      ElMessage.error(data.message || '保存失败')
    }
  } catch (e) {
    if (e.name === 'AbortError') ElMessage.error('保存超时（5秒），请检查服务是否正常运行')
    else ElMessage.error('保存失败: ' + e.message)
  } finally {
    clearTimeout(timeout)
    saving.value = false
  }
}

onActivated(() => { loadConfig(); loadTemplates() })
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }
.btn-glow { background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 10px !important; font-weight: 600; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 10px !important; }

.config-tabs { display: flex; gap: 4px; margin-bottom: 16px; }
.tab { padding: 8px 16px; border-radius: 8px; font-size: 13px; color: #8b8fa3; cursor: pointer; transition: all 0.2s; }
.tab:hover { background: rgba(255,255,255,0.04); }
.tab.active { background: rgba(249,115,22,0.1); color: #f97316; font-weight: 600; }

.config-section { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; margin-bottom: 14px; }
.sec-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin: 0 0 14px 0; }
.cfg-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.cfg-label { font-size: 13px; color: #8b8fa3; min-width: 100px; }
.cfg-input { max-width: 400px; }
.cfg-hint { font-size: 11px; color: #f59e0b; margin-top: 4px; }
.cfg-hint-inline { font-size: 11px; color: #6b7280; margin-left: 8px; }
.sec-desc { font-size: 12px; color: #6b7280; margin: -8px 0 14px 0; }
:deep(.cfg-input .el-input__wrapper), :deep(.cfg-input .el-textarea__inner) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }

.template-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
.template-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px; text-align: center; cursor: pointer; transition: all 0.2s; position: relative; }
.template-card:hover { border-color: rgba(249,115,22,0.3); transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.3); }
.template-card.selected { border-color: rgba(249,115,22,0.6); background: rgba(249,115,22,0.08); box-shadow: 0 0 16px rgba(249,115,22,0.15); }
.template-check { position: absolute; top: 6px; right: 8px; font-size: 12px; color: #f97316; font-weight: 700; }
.template-icon { font-size: 24px; display: block; margin-bottom: 6px; }
.template-name { font-size: 12px; color: #d0d4e0; font-weight: 600; }

.yaml-textarea { width: 100%; min-height: 500px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 13px; color: #d0d4e0; resize: vertical; outline: none; }
.yaml-textarea:focus { border-color: rgba(249,115,22,0.3); }

/* 浏览器检测 */
.browser-detect-hint { margin-top: -4px; }
.detect-ok { font-size: 12px; color: #22c55e; }
.detect-fail { font-size: 12px; color: #ef4444; }
.browser-tip { margin-top: -4px; }
</style>

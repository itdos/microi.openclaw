<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">⚙️ 配置编辑</h1>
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
        <h3 class="sec-title">🎯 快捷模板</h3>
        <div class="template-grid">
          <div v-for="t in templates" :key="t.name" class="template-card" @click="applyTemplate(t)">
            <span class="template-icon">{{ t.icon }}</span>
            <span class="template-name">{{ t.name }}</span>
          </div>
        </div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">🤖 AI 模型配置</h3>
        <div class="cfg-row"><span class="cfg-label">Provider</span><el-select v-model="visual.provider" class="cfg-input" placeholder="选择提供商">
          <el-option label="DeepSeek" value="deepseek" /><el-option label="Qwen (通义千问)" value="qwen" /><el-option label="Ollama 本地" value="ollama" /><el-option label="OpenAI" value="openai" /><el-option label="Anthropic" value="anthropic" /><el-option label="自定义" value="custom" />
        </el-select></div>
        <div class="cfg-row"><span class="cfg-label">API Key</span><el-input v-model="visual.apiKey" class="cfg-input" type="password" show-password placeholder="sk-..." /></div>
        <div class="cfg-row"><span class="cfg-label">Model</span><el-input v-model="visual.model" class="cfg-input" placeholder="deepseek/deepseek-chat"><template #prepend v-if="visual.model && !visual.model.includes('/')">{{ visual.provider }}/</template></el-input><div class="cfg-hint" v-if="visual.model && !visual.model.includes('/')">⚠ 保存时将自动补全为 {{ visual.provider }}/{{ visual.model }}</div></div>
        <div class="cfg-row"><span class="cfg-label">Base URL</span><el-input v-model="visual.baseUrl" class="cfg-input" placeholder="https://api.deepseek.com/v1" /></div>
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
        <div class="cfg-row" v-if="visual.browserEnabled"><span class="cfg-label">浏览器路径</span><el-input v-model="visual.browserPath" class="cfg-input" placeholder="留空自动检测 Chrome/Edge" /></div>
        <div class="cfg-row" v-if="visual.browserEnabled"><span class="cfg-label">无头模式</span><el-switch v-model="visual.browserHeadless" /><span class="cfg-hint-inline">关闭后可看到浏览器操作过程</span></div>
      </div>
    </div>

    <!-- JSON源码编辑 -->
    <div v-show="mode === 'json'" class="yaml-editor">
      <textarea v-model="jsonContent" class="yaml-textarea" spellcheck="false"></textarea>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const mode = ref('visual')
const saving = ref(false)
const jsonContent = ref('')
const templates = ref([])
const visual = reactive({ provider: 'deepseek', apiKey: '', model: 'deepseek/deepseek-chat', baseUrl: '', gatewayPort: 18789, logLevel: 'info', browserEnabled: false, browserPath: '', browserHeadless: false })

async function loadConfig() {
  try {
    const res = await fetch('/api/config')
    const data = await res.json()
    if (data.json) jsonContent.value = data.json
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
        // 兼容旧配置：从 env.vars 读取
        const envVars = p.env?.vars || {}
        const provEnvMap = { deepseek: 'DEEPSEEK_API_KEY', openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', qwen: 'QWEN_PORTAL_API_KEY' }
        visual.apiKey = envVars[provEnvMap[visual.provider]] || Object.values(envVars).find(v => typeof v === 'string' && v.startsWith('sk-')) || ''
        visual.baseUrl = ''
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
  visual.provider = t.provider || 'deepseek'
  visual.model = t.model || ''
  visual.baseUrl = t.baseUrl || ''
  ElMessage.success(`已应用 ${t.name} 模板，请填写 API Key 后保存`)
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
      body = {
        config: {
          provider: visual.provider,
          apiKey: visual.apiKey,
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
.template-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px; text-align: center; cursor: pointer; transition: all 0.2s; }
.template-card:hover { border-color: rgba(249,115,22,0.3); transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.3); }
.template-icon { font-size: 24px; display: block; margin-bottom: 6px; }
.template-name { font-size: 12px; color: #d0d4e0; font-weight: 600; }

.yaml-textarea { width: 100%; min-height: 500px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 13px; color: #d0d4e0; resize: vertical; outline: none; }
.yaml-textarea:focus { border-color: rgba(249,115,22,0.3); }
</style>

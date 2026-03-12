<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">⚙️ 配置编辑</h1>
        <p class="subtitle">编辑 OpenClaw config.yaml 配置文件</p>
      </div>
      <div style="display:flex;gap:10px">
        <el-button class="btn-ghost" @click="loadConfig">🔄 重新加载</el-button>
        <el-button class="btn-glow" @click="saveConfig" :loading="saving">💾 保存配置</el-button>
      </div>
    </div>

    <!-- 可视化编辑模式 -->
    <div class="config-tabs">
      <div :class="['tab', { active: mode === 'visual' }]" @click="mode = 'visual'">📋 可视化编辑</div>
      <div :class="['tab', { active: mode === 'yaml' }]" @click="mode = 'yaml'">📝 YAML源码</div>
    </div>

    <!-- 可视化编辑 -->
    <div v-show="mode === 'visual'" class="visual-editor">
      <div class="config-section">
        <h3 class="sec-title">🤖 LLM 配置</h3>
        <div class="cfg-row"><span class="cfg-label">Base URL</span><el-input v-model="config.llm.base_url" class="cfg-input" placeholder="https://api.deepseek.com/v1" /></div>
        <div class="cfg-row"><span class="cfg-label">API Key</span><el-input v-model="config.llm.api_key" class="cfg-input" type="password" show-password /></div>
        <div class="cfg-row"><span class="cfg-label">Model</span><el-input v-model="config.llm.model" class="cfg-input" placeholder="deepseek-chat" /></div>
        <div class="cfg-row"><span class="cfg-label">Temperature</span><el-slider v-model="config.llm.temperature" :min="0" :max="2" :step="0.1" style="width:200px" /></div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">🕷️ 爬虫配置</h3>
        <div class="cfg-row"><span class="cfg-label">爬取URL</span><el-input v-model="config.crawler.urls" type="textarea" :rows="3" class="cfg-input" placeholder="每行一个URL" /></div>
        <div class="cfg-row"><span class="cfg-label">爬取深度</span><el-input-number v-model="config.crawler.depth" :min="1" :max="10" /></div>
        <div class="cfg-row"><span class="cfg-label">请求间隔(秒)</span><el-input-number v-model="config.crawler.interval" :min="1" :max="60" /></div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">📤 发布配置</h3>
        <div class="cfg-row"><span class="cfg-label">启用平台</span><el-input v-model="config.publish.platforms" class="cfg-input" placeholder="csdn,juejin" /></div>
        <div class="cfg-row"><span class="cfg-label">发布间隔(分)</span><el-input-number v-model="config.publish.interval" :min="1" :max="120" /></div>
      </div>

      <div class="config-section">
        <h3 class="sec-title">⏰ 调度时间</h3>
        <div class="cfg-row"><span class="cfg-label">执行时间</span><el-input v-model="config.schedule.run_times" class="cfg-input" placeholder='["09:00","14:00","20:00"]' /></div>
      </div>
    </div>

    <!-- YAML源码编辑 -->
    <div v-show="mode === 'yaml'" class="yaml-editor">
      <textarea v-model="yamlContent" class="yaml-textarea" spellcheck="false"></textarea>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'

const mode = ref('visual')
const saving = ref(false)
const yamlContent = ref('')
const config = reactive({
  llm: { base_url: '', api_key: '', model: '', temperature: 0.7 },
  crawler: { urls: '', depth: 3, interval: 3 },
  publish: { platforms: 'csdn', interval: 30 },
  schedule: { run_times: '["09:00","14:00","20:00"]' }
})

async function loadConfig() {
  try {
    const res = await fetch('/api/config')
    const data = await res.json()
    if (data.yaml) yamlContent.value = data.yaml
    if (data.parsed) {
      if (data.parsed.llm) Object.assign(config.llm, data.parsed.llm)
      if (data.parsed.crawler) {
        config.crawler.urls = Array.isArray(data.parsed.crawler.urls) ? data.parsed.crawler.urls.join('\n') : data.parsed.crawler.urls || ''
        config.crawler.depth = data.parsed.crawler.depth || 3
        config.crawler.interval = data.parsed.crawler.interval || 3
      }
      if (data.parsed.publish) Object.assign(config.publish, data.parsed.publish)
      if (data.parsed.schedule) {
        config.schedule.run_times = JSON.stringify(data.parsed.schedule.run_times || [])
      }
    }
  } catch (e) { ElMessage.error('加载配置失败: ' + e.message) }
}

async function saveConfig() {
  saving.value = true
  try {
    const body = mode.value === 'yaml' ? { yaml: yamlContent.value } : { config: config }
    const res = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = await res.json()
    if (data.success) ElMessage.success('配置已保存')
    else ElMessage.error(data.message || '保存失败')
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
  finally { saving.value = false }
}

onMounted(loadConfig)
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
:deep(.cfg-input .el-input__wrapper), :deep(.cfg-input .el-textarea__inner) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }

.yaml-textarea { width: 100%; min-height: 500px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 13px; color: #d0d4e0; resize: vertical; outline: none; }
.yaml-textarea:focus { border-color: rgba(249,115,22,0.3); }
</style>

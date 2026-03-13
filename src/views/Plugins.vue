<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">🧩 插件管理</h1>
        <p class="subtitle">安装和管理 OpenClaw 插件，扩展 AI 能力（微信、浏览器、语音等）</p>
      </div>
      <el-button class="btn-ghost" @click="loadPlugins">🔄 刷新</el-button>
    </div>

    <!-- 已安装插件 -->
    <div class="section">
      <h3 class="section-title">📦 已安装插件</h3>
      <div v-if="loadingInstalled" class="loading-text">加载中...</div>
      <div v-else-if="!installedPlugins.length" class="empty-text">暂无已安装的插件</div>
      <div v-else class="plugin-grid">
        <div v-for="p in installedPlugins" :key="p.name" class="plugin-card installed">
          <div class="plugin-icon">✅</div>
          <div class="plugin-info">
            <div class="plugin-name">{{ p.name }}</div>
            <div class="plugin-version" v-if="p.version">v{{ p.version }}</div>
            <div class="plugin-desc" v-if="p.description">{{ p.description }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 推荐插件 -->
    <div class="section">
      <h3 class="section-title">⭐ 推荐插件</h3>
      <div class="plugin-grid">
        <div v-for="p in recommendedPlugins" :key="p.name" class="plugin-card">
          <div class="plugin-icon">{{ p.icon }}</div>
          <div class="plugin-info">
            <div class="plugin-name">{{ p.displayName }}</div>
            <div class="plugin-pkg">{{ p.name }}</div>
            <div class="plugin-desc">{{ p.desc }}</div>
          </div>
          <el-button
            size="small"
            :class="isInstalled(p.name) ? 'btn-installed' : 'btn-install'"
            :loading="installing === p.name"
            :disabled="isInstalled(p.name)"
            @click="installPlugin(p.name)"
          >
            {{ isInstalled(p.name) ? '已安装' : '安装' }}
          </el-button>
        </div>
      </div>
    </div>

    <!-- 下载源设置 -->
    <div class="section">
      <h3 class="section-title">⚡ 下载源</h3>
      <div class="source-row">
        <el-radio-group v-model="downloadSource" @change="switchSource" class="source-radio">
          <el-radio value="npm">npm 官方源</el-radio>
          <el-radio value="cdn">CDN 加速源</el-radio>
        </el-radio-group>
        <div v-if="downloadSource === 'cdn'" class="cdn-url-row">
          <el-input v-model="cdnBaseUrl" class="cdn-input" placeholder="CDN 地址" @blur="switchSource(downloadSource)" />
        </div>
        <span class="source-hint" v-if="downloadSource === 'cdn'">插件将从 CDN 下载 tgz 包安装，适合国内网络</span>
        <span class="source-hint" v-else>使用 openclaw CLI 原生 npm 安装</span>
      </div>
    </div>

    <!-- 手动安装 -->
    <div class="section">
      <h3 class="section-title">🔧 手动安装</h3>
      <div class="manual-install">
        <el-input v-model="manualPkg" class="manual-input" placeholder="输入包名，如 @icesword760/openclaw-wechat" />
        <el-button class="btn-glow" :loading="installing === manualPkg" @click="installPlugin(manualPkg)" :disabled="!manualPkg.trim()">📥 安装</el-button>
      </div>
    </div>

    <!-- 安装日志 -->
    <div class="section" v-if="installLog.length">
      <h3 class="section-title">📋 安装日志</h3>
      <div class="install-log">
        <div v-for="(line, i) in installLog" :key="i" :class="'log-line ' + line.type">{{ line.text }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const installedPlugins = ref([])
const recommendedPlugins = ref([])
const loadingInstalled = ref(false)
const installing = ref('')
const manualPkg = ref('')
const installLog = ref([])
const downloadSource = ref('npm')
const cdnBaseUrl = ref('https://static.itdos.com/openclaw')

function isInstalled(name) {
  return installedPlugins.value.some(p => p.name === name)
}

async function loadSourceConfig() {
  try {
    const res = await fetch('/api/plugins/source')
    const data = await res.json()
    downloadSource.value = data.source || 'npm'
    cdnBaseUrl.value = data.cdnBaseUrl || 'https://static.itdos.com/openclaw'
  } catch {}
}

async function switchSource(val) {
  try {
    const res = await fetch('/api/plugins/source', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: downloadSource.value, cdnBaseUrl: cdnBaseUrl.value })
    })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message)
    else ElMessage.error(data.message)
  } catch (e) {
    ElMessage.error('切换失败: ' + e.message)
  }
}

async function loadPlugins() {
  loadingInstalled.value = true
  try {
    const [instRes, recRes] = await Promise.all([
      fetch('/api/plugins').then(r => r.json()),
      fetch('/api/plugins/recommended').then(r => r.json())
    ])
    installedPlugins.value = instRes.plugins || []
    recommendedPlugins.value = recRes.plugins || []
  } catch (e) {
    ElMessage.error('加载插件列表失败: ' + e.message)
  } finally {
    loadingInstalled.value = false
  }
}

async function installPlugin(name) {
  if (!name || !name.trim()) return
  installing.value = name
  installLog.value.push({ type: 'info', text: `[开始] 正在安装 ${name}...` })
  try {
    const res = await fetch('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(data.message || '安装成功')
      installLog.value.push({ type: 'success', text: `[完成] ${name} 安装成功` })
      if (data.output) installLog.value.push({ type: 'info', text: data.output })
      await loadPlugins()
    } else {
      ElMessage.error(data.message || '安装失败')
      installLog.value.push({ type: 'error', text: `[失败] ${data.message}` })
    }
  } catch (e) {
    ElMessage.error('安装失败: ' + e.message)
    installLog.value.push({ type: 'error', text: `[错误] ${e.message}` })
  } finally {
    installing.value = ''
  }
}

onActivated(() => { loadPlugins(); loadSourceConfig() })
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 10px !important; }
.btn-glow { background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 10px !important; font-weight: 600; }

.section { margin-bottom: 24px; }
.section-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin-bottom: 14px; }

.loading-text, .empty-text { color: #6b7280; font-size: 13px; padding: 20px; text-align: center; background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px solid rgba(255,255,255,0.06); }

.plugin-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.plugin-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; display: flex; align-items: center; gap: 12px; transition: all 0.2s; }
.plugin-card:hover { border-color: rgba(255,255,255,0.12); }
.plugin-card.installed { border-color: rgba(34,197,94,0.15); }
.plugin-icon { font-size: 28px; flex-shrink: 0; }
.plugin-info { flex: 1; min-width: 0; }
.plugin-name { font-size: 14px; font-weight: 600; color: #f0f0f5; }
.plugin-pkg { font-size: 11px; color: #6b7280; font-family: 'Fira Code', 'Consolas', monospace; }
.plugin-version { font-size: 11px; color: #6b7280; }
.plugin-desc { font-size: 12px; color: #8b8fa3; margin-top: 2px; }

.btn-install { background: rgba(59,130,246,0.15) !important; color: #3b82f6 !important; border: none !important; border-radius: 8px !important; font-weight: 600 !important; }
.btn-installed { background: rgba(34,197,94,0.1) !important; color: #22c55e !important; border: none !important; border-radius: 8px !important; }

.manual-install { display: flex; gap: 12px; align-items: center; }
.manual-input { max-width: 400px; }
:deep(.manual-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }

.install-log { background: rgba(0,0,0,0.3); border-radius: 10px; padding: 14px; max-height: 200px; overflow-y: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }
.log-line { padding: 2px 0; color: #8b8fa3; }
.log-line.success { color: #22c55e; }
.log-line.error { color: #ef4444; }
.log-line.info { color: #8b8fa3; }

.source-row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.source-radio { --el-radio-text-color: #d0d4e0; }
:deep(.source-radio .el-radio__label) { color: #d0d4e0; }
:deep(.source-radio .el-radio__input.is-checked .el-radio__inner) { background: #ef4444; border-color: #ef4444; }
:deep(.source-radio .el-radio__input.is-checked + .el-radio__label) { color: #f0f0f5; }
.cdn-url-row { display: flex; align-items: center; }
.cdn-input { width: 320px; }
:deep(.cdn-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }
.source-hint { font-size: 12px; color: #6b7280; }
</style>

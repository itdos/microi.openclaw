<template>
  <div class="page">
    <div class="page-header">
      <h1 class="title">📦 环境管理</h1>
      <p class="subtitle">检测与安装 Node.js、OpenClaw CLI 等运行依赖</p>
    </div>

    <div class="env-list">
      <div v-for="item in envItems" :key="item.key" class="env-card">
        <div class="env-left">
          <span class="env-icon">{{ item.icon }}</span>
          <div>
            <div class="env-name">{{ item.name }}</div>
            <div class="env-desc">{{ item.desc }}</div>
          </div>
        </div>
        <div class="env-right">
          <span :class="'env-status ' + (item.status === 'installed' ? 'ok' : item.status === 'checking' ? 'checking' : 'missing')">
            {{ item.status === 'installed' ? '✅ ' + (item.version || '已安装') : item.status === 'checking' ? '⏳ 检测中' : '❌ 未安装' }}
          </span>
          <el-button v-if="item.status !== 'installed'" size="small" class="install-btn" @click="installItem(item)" :loading="item.installing">
            安装
          </el-button>
        </div>
      </div>
    </div>

    <!-- 一键安装全部 -->
    <div class="section">
      <el-button class="full-install-btn" @click="installAll" :loading="installingAll" :disabled="allInstalled">
        🚀 一键安装全部依赖
      </el-button>
    </div>

    <!-- 安装输出 -->
    <div class="section" v-if="installOutput.length">
      <h3 class="section-title">📋 安装日志</h3>
      <div class="install-log" ref="logRef">
        <div v-for="(line, i) in installOutput" :key="i" class="log-line">{{ line }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { ElMessage } from 'element-plus'

const envItems = reactive([
  { key: 'nodejs', name: 'Node.js 22.16+', desc: 'JavaScript 运行环境 (自动下载便携版)', icon: '🟢', status: 'checking', version: '', installing: false },
  { key: 'npm', name: 'npm', desc: 'Node.js 包管理器 (随 Node.js 附带)', icon: '📦', status: 'checking', version: '', installing: false },
  { key: 'git', name: 'Git', desc: '版本控制工具 (自动下载 MinGit)', icon: '📂', status: 'checking', version: '', installing: false },
  { key: 'openclaw', name: 'OpenClaw CLI', desc: 'AI 助手网关 (自动下载安装)', icon: '🦞', status: 'checking', version: '', installing: false },
  { key: 'python', name: 'Python 3.10+', desc: 'Python 运行环境 (自动下载嵌入式版)', icon: '🐍', status: 'checking', version: '', installing: false },
  { key: 'chromium', name: 'Chromium 浏览器', desc: 'AI 浏览器自动化 (自动下载便携版，安装后自动关联配置)', icon: '🌐', status: 'checking', version: '', installing: false }
])

const installOutput = ref([])
const installingAll = ref(false)
const logRef = ref(null)

const allInstalled = computed(() => envItems.every(i => i.status === 'installed'))

// WebSocket 监听实时下载日志
let ws = null
function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  ws = new WebSocket(`${proto}://${location.host}/ws/logs`)
  ws.onmessage = (e) => {
    const msg = e.data
    // 更新型日志（同一组件的进度替换最后一行）
    if (msg.includes('% |') && installOutput.value.length > 0) {
      const last = installOutput.value[installOutput.value.length - 1]
      if (last.includes('% |')) {
        installOutput.value[installOutput.value.length - 1] = msg
        scrollLog()
        return
      }
    }
    installOutput.value.push(msg)
    scrollLog()
  }
  ws.onclose = () => { setTimeout(() => { if (ws) connectWs() }, 2000) }
}
onMounted(() => { connectWs() })
onUnmounted(() => { const w = ws; ws = null; if (w) w.close() })

async function checkEnvironment() {
  try {
    const res = await fetch('/api/env/check')
    const data = await res.json()
    envItems.forEach(item => {
      if (data[item.key]) {
        item.status = data[item.key].installed ? 'installed' : 'missing'
        item.version = data[item.key].version || ''
      } else { item.status = 'missing' }
    })
  } catch { envItems.forEach(item => { item.status = 'missing' }) }
}

async function installItem(item) {
  item.installing = true
  installOutput.value.push(`[INFO] 开始安装 ${item.name}...`)
  try {
    const timeout = item.key === 'openclaw' ? 600000 : 300000
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    const res = await fetch('/api/env/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ component: item.key }),
      signal: controller.signal
    })
    clearTimeout(timer)

    // 流式读取安装进度
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let result = null

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (line.startsWith('RESULT:')) {
          try { result = JSON.parse(line.slice(7)) } catch {}
        } else if (line.startsWith('LOG:')) {
          const msg = line.slice(4)
          if (msg.includes('% |') && installOutput.value.length > 0 && installOutput.value[installOutput.value.length - 1].includes('% |')) {
            installOutput.value[installOutput.value.length - 1] = msg
          } else {
            installOutput.value.push(msg)
          }
          scrollLog()
        }
      }
    }
    // 处理 buffer 中可能残留的最后一行
    if (buffer.startsWith('RESULT:')) {
      try { result = JSON.parse(buffer.slice(7)) } catch {}
    }

    if (result) {
      if (result.success) {
        installOutput.value.push(`[SUCCESS] ${item.name} 安装成功`)
        item.status = 'installed'
        item.version = result.version || ''
        ElMessage.success(`${item.name} 安装成功`)
      } else {
        installOutput.value.push(`[ERROR] ${item.name} 安装失败: ${result.message}`)
        ElMessage.error(`${item.name} 安装失败`)
      }
      if (result.output) installOutput.value.push(result.output)
    }
  } catch (e) {
    const msg = e.name === 'AbortError' ? '安装超时，请重试' : e.message
    installOutput.value.push(`[ERROR] ${item.name}: ${msg}`)
  }
  finally { item.installing = false; scrollLog() }
}

async function installAll() {
  installingAll.value = true
  for (const item of envItems) {
    if (item.status !== 'installed') await installItem(item)
  }
  installingAll.value = false
}

function scrollLog() {
  nextTick(() => { if (logRef.value) logRef.value.scrollTop = logRef.value.scrollHeight })
}

onMounted(checkEnvironment)
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.env-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px; }
.env-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px 18px; display: flex; justify-content: space-between; align-items: center; }
.env-left { display: flex; align-items: center; gap: 12px; }
.env-icon { font-size: 24px; }
.env-name { font-size: 14px; font-weight: 600; color: #f0f0f5; }
.env-desc { font-size: 11px; color: #6b7280; }
.env-right { display: flex; align-items: center; gap: 12px; }
.env-status { font-size: 12px; }
.env-status.ok { color: #22c55e; }
.env-status.missing { color: #ef4444; }
.env-status.checking { color: #f59e0b; }
.install-btn { background: rgba(249,115,22,0.1) !important; color: #f97316 !important; border: 1px solid rgba(249,115,22,0.3) !important; border-radius: 8px !important; }

.full-install-btn { width: 100%; background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 12px !important; padding: 14px !important; font-size: 15px !important; font-weight: 600; box-shadow: 0 4px 15px rgba(239,68,68,0.3); }

.section { margin-bottom: 20px; }
.section-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin-bottom: 10px; }
.install-log { background: rgba(0,0,0,0.3); border-radius: 10px; padding: 14px; max-height: 300px; overflow-y: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }
.log-line { padding: 1px 0; color: #8b8fa3; }
</style>

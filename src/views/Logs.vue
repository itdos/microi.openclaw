<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">📋 实时日志</h1>
        <p class="subtitle">查看 OpenClaw 运行日志</p>
      </div>
      <div style="display:flex;gap:10px">
        <el-select v-model="logLevel" size="small" class="level-select" style="width:100px">
          <el-option label="全部" value="all" /><el-option label="INFO" value="INFO" />
          <el-option label="WARNING" value="WARNING" /><el-option label="ERROR" value="ERROR" /><el-option label="DEBUG" value="DEBUG" />
        </el-select>
        <el-switch v-model="autoScroll" active-text="自动滚动" inactive-text="" size="small" :active-color="'#f97316'" />
        <el-button size="small" class="btn-ghost" @click="clearLogs">🗑️ 清除</el-button>
      </div>
    </div>

    <div class="log-container" ref="logContainer">
      <div v-for="(line, i) in filteredLogs" :key="i" :class="'log-line level-' + (line.level || 'info').toLowerCase()">
        <span class="log-time">{{ line.time }}</span>
        <span :class="'log-level level-' + (line.level || 'INFO').toLowerCase()">{{ line.level || 'INFO' }}</span>
        <span class="log-source" v-if="line.source">{{ line.source }}</span>
        <span class="log-msg">{{ line.message }}</span>
      </div>
      <div v-if="!filteredLogs.length" class="empty">
        <span>暂无日志{{ logLevel !== 'all' ? ` (筛选: ${logLevel})` : '' }}</span>
      </div>
    </div>

    <div class="log-footer">
      <span class="log-count">共 {{ logs.length }} 条日志 | 显示 {{ filteredLogs.length }} 条</span>
      <span v-if="wsConnected" class="ws-status connected">🟢 实时连接中</span>
      <span v-else class="ws-status disconnected">🔴 连接断开</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onActivated, onDeactivated, onUnmounted, nextTick } from 'vue'

const logs = ref([])
const logLevel = ref('all')
const autoScroll = ref(true)
const wsConnected = ref(false)
const logContainer = ref(null)
let ws = null
let wsActive = false

const filteredLogs = computed(() => {
  if (logLevel.value === 'all') return logs.value
  return logs.value.filter(l => l.level === logLevel.value)
})

watch(filteredLogs, () => {
  if (autoScroll.value) scrollToBottom()
})

function scrollToBottom() {
  nextTick(() => { if (logContainer.value) logContainer.value.scrollTop = logContainer.value.scrollHeight })
}

function clearLogs() { logs.value = [] }

function parseLine(raw) {
  // 尝试解析 JSON
  try { return JSON.parse(raw) } catch {}
  // 尝试匹配 loguru格式: 2024-01-01 12:00:00.000 | INFO     | module:func:10 - message
  const match = raw.match(/^(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}\.\d+)\s*\|\s*(DEBUG|INFO|WARNING|ERROR|CRITICAL)\s*\|\s*(\S+)\s*-\s*(.*)$/)
  if (match) return { time: match[1].substring(5, 19), level: match[2], source: match[3], message: match[4] }
  // 简单时间匹配
  const simpleMatch = raw.match(/^(\d{2}:\d{2}:\d{2})\s*(.*)$/)
  if (simpleMatch) return { time: simpleMatch[1], level: 'INFO', message: simpleMatch[2] }
  return { time: new Date().toTimeString().substring(0, 8), level: 'INFO', message: raw }
}

function connectWS() {
  if (!wsActive) return
  try {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    ws = new WebSocket(`${protocol}//${location.host}/ws/logs`)
    ws.onopen = () => { wsConnected.value = true }
    ws.onmessage = (event) => {
      const lines = event.data.split('\n').filter(Boolean)
      lines.forEach(line => {
        logs.value.push(parseLine(line))
      })
      if (logs.value.length > 2000) logs.value.splice(0, 500)
    }
    ws.onclose = () => {
      wsConnected.value = false
      if (wsActive) setTimeout(connectWS, 3000)
    }
    ws.onerror = () => { wsConnected.value = false }
  } catch { wsConnected.value = false }
}

async function loadHistory() {
  try {
    const res = await fetch('/api/logs/recent?limit=200')
    const data = await res.json()
    if (data.logs) {
      logs.value = data.logs.map(l => typeof l === 'string' ? parseLine(l) : l)
      scrollToBottom()
    }
  } catch { /* ignore */ }
}

onActivated(() => { wsActive = true; loadHistory(); connectWS() })
onDeactivated(() => { wsActive = false; if (ws) { ws.close(); ws = null } })
onUnmounted(() => { wsActive = false; if (ws) { ws.close(); ws = null } })
</script>

<style scoped>
.page { padding: 24px 28px; display: flex; flex-direction: column; height: 100%; }
.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-shrink: 0; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 8px !important; }

.log-container { flex: 1; background: #06060a; border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 14px; overflow-y: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; min-height: 0; }

.log-line { display: flex; gap: 8px; padding: 2px 0; border-bottom: 1px solid rgba(255,255,255,0.015); }
.log-time { color: #4b5563; min-width: 75px; flex-shrink: 0; }
.log-level { min-width: 55px; font-weight: 700; flex-shrink: 0; }
.level-info .log-level, .level-info { color: #3b82f6; }
.level-warning .log-level, .level-warning { color: #f59e0b; }
.level-error .log-level, .level-error { color: #ef4444; }
.level-critical .log-level, .level-critical { color: #dc2626; }
.level-debug .log-level, .level-debug { color: #6b7280; }
.log-source { color: #a78bfa; min-width: 80px; flex-shrink: 0; font-size: 11px; }
.log-msg { color: #d0d4e0; flex: 1; word-break: break-all; }
.empty { text-align: center; padding: 40px; color: #4b5563; }

.log-footer { display: flex; justify-content: space-between; margin-top: 10px; flex-shrink: 0; }
.log-count { font-size: 11px; color: #6b7280; }
.ws-status { font-size: 11px; }
.ws-status.connected { color: #22c55e; }
.ws-status.disconnected { color: #ef4444; }

:deep(.level-select .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; }
</style>

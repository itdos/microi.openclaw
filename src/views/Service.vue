<template>
  <div class="page">
    <div class="page-header">
      <h1 class="title">🚀 服务管理</h1>
      <p class="subtitle">启动、停止与监控 OpenClaw 服务进程</p>
    </div>

    <!-- 服务状态大卡片 -->
    <div class="service-status-card" :class="starting ? 'starting' : serviceRunning ? 'running' : 'stopped'">
      <div class="service-main">
        <div class="service-indicator">
          <span :class="'big-dot ' + (starting ? 'starting' : serviceRunning ? 'running' : 'stopped')"></span>
        </div>
        <div class="service-info">
          <div class="service-name">OpenClaw 主服务</div>
          <div class="service-state">{{ starting ? '◐ 启动中…' : serviceRunning ? '● 运行中' : '○ 已停止' }}</div>
          <div class="service-pid" v-if="serviceRunning">PID: {{ servicePid }} | 运行时间: {{ uptime }}</div>
        </div>
      </div>
      <div class="service-actions">
        <el-button v-if="!serviceRunning && !starting" class="action-btn start" @click="handleAction('start')" :loading="actionLoading">▶ 启动</el-button>
        <el-button v-if="starting" class="action-btn starting" :loading="true" disabled>启动中…</el-button>
        <el-button v-if="serviceRunning && !starting" class="action-btn stop" @click="handleAction('stop')" :loading="actionLoading">⏹ 停止</el-button>
        <el-button v-if="serviceRunning && !starting" class="action-btn restart" @click="handleAction('restart')" :loading="actionLoading">🔄 重启</el-button>
      </div>
    </div>

    <!-- 异常退出提醒 -->
    <div class="exit-alert" v-if="!serviceRunning && exitInfo">
      <div class="exit-alert-header">⚠️ Gateway 已停止</div>
      <div class="exit-alert-body">
        <div class="exit-reason">{{ exitInfo.reason }}</div>
        <div class="exit-detail">退出码: {{ exitInfo.code }} | 运行 {{ exitInfo.runSeconds }}秒 | {{ exitInfo.time }}</div>
      </div>
    </div>

    <!-- 快捷操作 -->
    <div class="section">
      <h3 class="section-title">⚡ 快捷操作</h3>
      <div class="quick-actions">
        <el-button class="quick-btn" @click="quickAction('update')" :loading="quickLoading === 'update'">📥 更新 OpenClaw</el-button>
        <el-button class="quick-btn" @click="quickAction('open_dir')" :loading="quickLoading === 'open_dir'">📁 打开配置目录</el-button>
      </div>
    </div>

    <!-- 进程资源监控 -->
    <div class="section">
      <h3 class="section-title">📊 资源占用</h3>
      <div class="metrics-row">
        <div class="metric-card">
          <div class="metric-label">CPU 使用</div>
          <el-progress type="dashboard" :percentage="metrics.cpu" :width="90" :stroke-width="6" :color="barColor(metrics.cpu)" />
        </div>
        <div class="metric-card">
          <div class="metric-label">内存使用</div>
          <el-progress type="dashboard" :percentage="metrics.memory" :width="90" :stroke-width="6" :color="barColor(metrics.memory)" />
        </div>
        <div class="metric-card">
          <div class="metric-label">线程数</div>
          <div class="metric-big-val">{{ metrics.threads || 0 }}</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">网络连接</div>
          <div class="metric-big-val">{{ metrics.connections || 0 }}</div>
        </div>
      </div>
    </div>

    <!-- 最近运行输出 -->
    <div class="section">
      <h3 class="section-title">📋 进程输出</h3>
      <div class="process-output" ref="outputRef">
        <template v-for="(line, i) in filteredOutput" :key="i">
          <div v-if="line._qrUrl" class="output-qr">
            <div class="qr-hint">📱 请用微信扫描二维码登录：</div>
            <img :src="line._qrUrl" class="qr-img" alt="微信登录二维码" />
          </div>
          <div v-else :class="'output-line ' + classifyLine(line.text)">{{ line.text }}</div>
        </template>
        <div v-if="!filteredOutput.length" class="empty">服务未运行，暂无输出</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onActivated, onDeactivated, onUnmounted, nextTick } from 'vue'
import { ElMessage } from 'element-plus'

const serviceRunning = ref(false)
const servicePid = ref(0)
const uptime = ref('')
const actionLoading = ref(false)
const starting = ref(false)
const quickLoading = ref('')
const exitInfo = ref(null)
const metrics = reactive({ cpu: 0, memory: 0, threads: 0, connections: 0 })
const processOutput = ref([])
const outputRef = ref(null)
let pollTimer = null
let startupPollTimer = null
let uptimeTimer = null
let serviceStartTime = null
let wsConnection = null
let wsActive = false

function barColor(val) { return val >= 90 ? '#ef4444' : val >= 70 ? '#f59e0b' : '#22c55e' }

function formatUptime(startTime) {
  if (!startTime) return ''
  const diff = Math.floor((Date.now() - new Date(startTime).getTime()) / 1000)
  const h = Math.floor(diff / 3600)
  const m = Math.floor((diff % 3600) / 60)
  const s = diff % 60
  return `${h}h ${m}m ${s}s`
}

function startUptimeTimer() {
  stopUptimeTimer()
  uptimeTimer = setInterval(() => {
    if (serviceStartTime) uptime.value = formatUptime(serviceStartTime)
  }, 1000)
}

function stopUptimeTimer() {
  if (uptimeTimer) { clearInterval(uptimeTimer); uptimeTimer = null }
}
function classifyLine(line) {
  if (/error|exception|traceback|\[ERR\]|\[错误\]|\[退出\].*异常|failed/i.test(line)) return 'error'
  if (/warn|⚠/i.test(line)) return 'warning'
  if (/success|started|listening|完成|已启动|heartbeat/i.test(line)) return 'success'
  if (/\[启动\]/i.test(line)) return 'info-highlight'
  return 'info'
}

/** QR URL 正则 */
const QR_URL_RE = /QR URL:\s*(https?:\/\/\S+)/
/** 应过滤的噪音行 */
const NOISE_PATTERNS = [
  /^[\s|+o\-]+$/, // 纯 box-drawing 行
  /^\[ERR\]\s*[-|+o]/, // [ERR] 开头的 box-drawing
  /^\[\u6e05\u7406\]/, // [清理] 前缀行
  /Config warnings/, /Doctor warnings/,
  /plugins\.entries\./, /plugins\.allow is empty/,
  /duplicate plugin id/, /plugin id mismatch/,
  /may be overridden/, /entry hints/,
  /[\u2580-\u259F]{3,}/, // Unicode block 字符（QR 码文本）
  /^\[ERR\]\s*$/,
]
function isNoise(line) {
  return NOISE_PATTERNS.some(re => re.test(line))
}

const filteredOutput = computed(() => {
  const result = []
  for (const raw of processOutput.value) {
    // 多行消息拆开处理
    const lines = raw.includes('\n') ? raw.split('\n') : [raw]
    for (const line of lines) {
      if (!line.trim()) continue
      if (isNoise(line)) continue
      const m = QR_URL_RE.exec(line)
      if (m) {
        // 渲染为二维码图片
        result.push({ _qrUrl: m[1] })
        continue
      }
      if (/scan this QR code/i.test(line)) continue // 跳过文字提示，图片已替代
      if (/waiting for QR code scan/i.test(line)) continue
      result.push({ text: line })
    }
  }
  return result
})

async function loadStatus() {
  try {
    const res = await fetch('/api/status')
    const data = await res.json()
    const wasRunning = serviceRunning.value
    serviceRunning.value = data.openclaw_running || false
    servicePid.value = data.openclaw_pid || 0
    if (data.metrics) Object.assign(metrics, data.metrics)

    // 启动阶段跟踪：服务端 startupPhase 驱动 UI 状态
    const phase = data.startupPhase || null
    if (phase === 'starting') {
      starting.value = true
      startFastPoll() // 启动期间快速轮询日志
    } else if (phase === 'ready' || phase === 'timeout' || phase === 'failed' || !data.openclaw_running) {
      if (starting.value) {
        starting.value = false
        stopFastPoll()
        loadBufferedOutput() // 启动结束，拉取完整日志
        if (phase === 'ready') ElMessage.success('Gateway 启动成功，服务已就绪')
        else if (phase === 'failed') ElMessage.error('Gateway 启动失败，请查看日志')
      }
    }

    // 用服务端 startTime 在本地每秒计算 uptime，避免频繁请求
    if (data.startTime && serviceRunning.value) {
      serviceStartTime = data.startTime
      uptime.value = formatUptime(serviceStartTime)
      if (!uptimeTimer) startUptimeTimer()
    } else {
      serviceStartTime = null
      uptime.value = data.uptime || ''
      stopUptimeTimer()
    }

    // 如果刚刚从运行变为停止，自动拉取最新的服务端缓冲输出
    if (wasRunning && !serviceRunning.value) loadBufferedOutput()
  } catch { /* ignore */ }
}

/** 启动期间快速轮询：每 1.5 秒拉取缓冲日志 + 状态 */
function startFastPoll() {
  if (startupPollTimer) return
  startupPollTimer = setInterval(() => {
    loadBufferedOutput()
    loadStatus()
  }, 1500)
}
function stopFastPoll() {
  if (startupPollTimer) { clearInterval(startupPollTimer); startupPollTimer = null }
}

let lastBufferedCount = 0

async function loadBufferedOutput() {
  try {
    const res = await fetch('/api/service/output')
    const data = await res.json()
    if (data.lines && data.lines.length) {
      if (data.lines.length > lastBufferedCount) {
        // 只追加新增的行
        const newLines = data.lines.slice(lastBufferedCount)
        for (const line of newLines) processOutput.value.push(line)
        lastBufferedCount = data.lines.length
        if (processOutput.value.length > 500) processOutput.value.splice(0, processOutput.value.length - 500)
        scrollOutput()
      }
    }
    if (data.lastExitInfo) exitInfo.value = data.lastExitInfo
  } catch { /* ignore */ }
}

async function handleAction(action) {
  actionLoading.value = true
  if (action === 'start' || action === 'restart') {
    exitInfo.value = null
    starting.value = true
  }
  processOutput.value.push(`[系统] 正在${action === 'start' ? '启动' : action === 'stop' ? '停止' : '重启'}服务...`)
  lastBufferedCount = 0
  scrollOutput()
  try {
    const res = await fetch('/api/service/' + action, { method: 'POST' })
    const data = await res.json()
    if (data.success) {
      // 启动操作：HTTP 立即返回，就绪状态由轮询感知
      if (action === 'start' || action === 'restart') {
        startFastPoll()
      } else {
        ElMessage.success(data.message || '操作成功')
      }
    } else {
      ElMessage.error(data.message || '操作失败')
      processOutput.value.push(`[错误] ${data.message || '操作失败'}`)
      starting.value = false
      stopFastPoll()
    }
    setTimeout(loadStatus, 1000)
  } catch (e) {
    ElMessage.error('请求失败: ' + e.message)
    starting.value = false
    stopFastPoll()
  }
  finally { actionLoading.value = false; scrollOutput() }
}

async function quickAction(action) {
  quickLoading.value = action
  try {
    const res = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message || '操作成功')
    else ElMessage.error(data.message || '操作失败')
  } catch (e) { ElMessage.error('请求失败: ' + e.message) }
  finally { quickLoading.value = '' }
}

function connectWebSocket() {
  if (!wsActive) return
  try {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    wsConnection = new WebSocket(`${protocol}//${location.host}/ws/output`)
    wsConnection.onmessage = (event) => {
      processOutput.value.push(event.data)
      if (processOutput.value.length > 500) processOutput.value.splice(0, 100)
      scrollOutput()
    }
    wsConnection.onclose = () => { if (wsActive) setTimeout(connectWebSocket, 3000) }
  } catch { /* ignore */ }
}

function scrollOutput() {
  nextTick(() => { if (outputRef.value) outputRef.value.scrollTop = outputRef.value.scrollHeight })
}

onActivated(() => {
  wsActive = true
  loadStatus()
  loadBufferedOutput()
  connectWebSocket()
  pollTimer = setInterval(loadStatus, 5000)
})
onDeactivated(() => {
  wsActive = false
  stopUptimeTimer()
  stopFastPoll()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  if (wsConnection) { wsConnection.close(); wsConnection = null }
})
onUnmounted(() => {
  wsActive = false
  stopUptimeTimer()
  stopFastPoll()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  if (wsConnection) { wsConnection.close(); wsConnection = null }
})
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.service-status-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 14px; padding: 24px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
.service-status-card.running { border-color: rgba(34,197,94,0.2); box-shadow: 0 0 20px rgba(34,197,94,0.05); }
.service-status-card.starting { border-color: rgba(249,115,22,0.3); box-shadow: 0 0 20px rgba(249,115,22,0.08); animation: pulse 2s infinite; }
.service-main { display: flex; align-items: center; gap: 16px; }
.big-dot { width: 16px; height: 16px; border-radius: 50%; display: block; }
.big-dot.running { background: #22c55e; box-shadow: 0 0 12px rgba(34,197,94,0.6); animation: pulse 2s infinite; }
.big-dot.starting { background: #f97316; box-shadow: 0 0 12px rgba(249,115,22,0.6); animation: pulse 1s infinite; }
.big-dot.stopped { background: #6b7280; }
.service-name { font-size: 18px; font-weight: 700; color: #f0f0f5; }
.service-state { font-size: 13px; color: #8b8fa3; }
.service-pid { font-size: 11px; color: #6b7280; margin-top: 2px; }
.service-actions { display: flex; gap: 10px; }
.action-btn { border-radius: 10px !important; font-weight: 600 !important; padding: 8px 20px !important; border: none !important; }
.action-btn.start { background: rgba(34,197,94,0.15) !important; color: #22c55e !important; }
.action-btn.stop { background: rgba(239,68,68,0.15) !important; color: #ef4444 !important; }
.action-btn.restart { background: rgba(59,130,246,0.15) !important; color: #3b82f6 !important; }
.action-btn.starting { background: rgba(249,115,22,0.15) !important; color: #f97316 !important; }

.section { margin-bottom: 24px; }
.section-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin-bottom: 14px; }
.metrics-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
.metric-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; text-align: center; }
.metric-label { font-size: 12px; color: #6b7280; margin-bottom: 10px; }
.metric-big-val { font-size: 28px; font-weight: 800; color: #f0f0f5; }

.process-output { background: rgba(0,0,0,0.3); border-radius: 10px; padding: 14px; max-height: 350px; overflow-y: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }
.output-line { padding: 1px 0; color: #8b8fa3; white-space: pre-wrap; word-break: break-all; }
.output-line.error { color: #ef4444; }
.output-line.warning { color: #f59e0b; }
.output-line.success { color: #22c55e; }
.output-line.info-highlight { color: #60a5fa; }
.output-qr { padding: 12px 0; }
.qr-hint { color: #22c55e; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.qr-img { width: 200px; height: 200px; border-radius: 8px; border: 2px solid rgba(34,197,94,0.3); background: #fff; }
.empty { text-align: center; padding: 20px; color: #4b5563; }

.quick-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.quick-btn { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; color: #d0d4e0 !important; border-radius: 8px !important; }
.quick-btn:hover { background: rgba(255,255,255,0.08) !important; border-color: rgba(249,115,22,0.3) !important; }

.exit-alert { background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25); border-radius: 12px; padding: 16px 20px; margin-bottom: 24px; }
.exit-alert-header { font-size: 15px; font-weight: 700; color: #ef4444; margin-bottom: 8px; }
.exit-alert-body { font-size: 13px; }
.exit-reason { color: #fca5a5; font-weight: 600; margin-bottom: 4px; }
.exit-detail { color: #6b7280; font-size: 11px; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.5; } }
</style>

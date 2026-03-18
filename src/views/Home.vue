<template>
  <div class="page">
    <div class="page-header">
      <h1 class="title">🦞 OpenClaw 吾码小龙虾</h1>
      <p class="subtitle">一键环境搭建与服务管理工具</p>
    </div>

    <!-- 系统状态卡片 -->
    <div class="status-grid">
      <div class="status-card">
        <div class="card-icon" style="background:rgba(34,197,94,0.1)">🟢</div>
        <div class="card-info"><div class="card-val">{{ status.nodeVersion || '未检测' }}</div><div class="card-label">Node.js</div></div>
      </div>
      <div class="status-card">
        <div class="card-icon" style="background:rgba(59,130,246,0.1)">🦞</div>
        <div class="card-info"><div class="card-val">{{ status.openclawVersion || '未安装' }}</div><div class="card-label">OpenClaw</div></div>
      </div>
      <div class="status-card">
        <div class="card-icon" style="background:rgba(249,115,22,0.1)">{{ status.openclawRunning ? '🔥' : '⏹️' }}</div>
        <div class="card-info"><div class="card-val">{{ status.openclawRunning ? '运行中' : '已停止' }}</div><div class="card-label">Gateway</div></div>
      </div>
      <div class="status-card">
        <div class="card-icon" style="background:rgba(139,92,246,0.1)">💻</div>
        <div class="card-info"><div class="card-val">{{ status.cpuUsage || 0 }}%</div><div class="card-label">CPU占用</div></div>
      </div>
      <div class="status-card">
        <div class="card-icon" style="background:rgba(236,72,153,0.1)">🧠</div>
        <div class="card-info"><div class="card-val">{{ status.memoryUsage || 0 }}%</div><div class="card-label">内存占用</div></div>
      </div>
      <div class="status-card">
        <div class="card-icon" style="background:rgba(245,158,11,0.1)">📊</div>
        <div class="card-info"><div class="card-val">{{ status.taskCount || 0 }}</div><div class="card-label">今日任务</div></div>
      </div>
    </div>

    <!-- 快捷操作 -->
    <div class="section">
      <h3 class="section-title">⚡ 快捷操作</h3>
      <div class="action-grid">
        <div class="action-card" @click="quickAction('install_env')">
          <span class="action-icon">📦</span>
          <span class="action-text">一键安装环境</span>
          <span class="action-desc">Node.js + OpenClaw CLI</span>
        </div>
        <div class="action-card" @click="quickAction('start')">
          <span class="action-icon">▶️</span>
          <span class="action-text">启动 Gateway</span>
          <span class="action-desc">启动 OpenClaw 网关服务</span>
        </div>
        <div class="action-card" @click="quickAction('stop')">
          <span class="action-icon">⏹️</span>
          <span class="action-text">停止 Gateway</span>
          <span class="action-desc">安全关闭网关进程</span>
        </div>
        <div class="action-card" @click="quickAction('restart')">
          <span class="action-icon">🔄</span>
          <span class="action-text">重启服务</span>
          <span class="action-desc">停止并重新启动</span>
        </div>
        <div class="action-card" @click="quickAction('update')">
          <span class="action-icon">📥</span>
          <span class="action-text">更新 OpenClaw</span>
          <span class="action-desc">npm update 获取最新版</span>
        </div>
        <div class="action-card" @click="quickAction('open_dir')">
          <span class="action-icon">📁</span>
          <span class="action-text">打开配置目录</span>
          <span class="action-desc">在文件管理器中打开</span>
        </div>
      </div>
    </div>

    <!-- 最近日志 -->
    <div class="section">
      <h3 class="section-title">📋 最近日志</h3>
      <div class="recent-logs">
        <div v-for="log in recentLogs" :key="log.time" :class="'log-line level-' + log.level">
          <span class="log-time">{{ log.time }}</span>
          <span class="log-level">{{ log.level }}</span>
          <span class="log-msg">{{ log.message }}</span>
        </div>
        <div v-if="!recentLogs.length" class="empty">暂无日志</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onActivated, onDeactivated, onUnmounted } from 'vue'
import { ElMessage } from 'element-plus'

const status = ref({ nodeVersion: '', openclawVersion: '', openclawRunning: false, cpuUsage: 0, memoryUsage: 0, taskCount: 0 })
const recentLogs = ref([])
let pollTimer = null

async function loadStatus() {
  try {
    const res = await fetch('/api/status')
    const data = await res.json()
    status.value = {
      nodeVersion: data.nodeVersion || '',
      openclawVersion: data.openclawVersion || '',
      openclawRunning: data.openclaw_running || false,
      cpuUsage: data.cpuUsage || 0,
      memoryUsage: data.memoryUsage || 0,
      taskCount: data.taskCount || 0
    }
  } catch { /* ignore */ }
}

async function loadLogs() {
  try {
    const res = await fetch('/api/logs/recent')
    const data = await res.json()
    recentLogs.value = data.logs || []
  } catch { /* ignore */ }
}

async function quickAction(action) {
  try {
    const res = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    const data = await res.json()
    if (data.success) ElMessage.success(data.message || '操作成功')
    else ElMessage.error(data.message || '操作失败')
    setTimeout(loadStatus, 2000)
  } catch (e) { ElMessage.error('请求失败: ' + e.message) }
}

onActivated(() => {
  loadStatus()
  loadLogs()
  pollTimer = setInterval(() => { loadStatus(); loadLogs() }, 5000)
})
onDeactivated(() => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null } })
onUnmounted(() => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null } })
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.status-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; margin-bottom: 24px; }
.status-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; display: flex; align-items: center; gap: 12px; transition: all 0.2s; }
.status-card:hover { border-color: rgba(249,115,22,0.15); }
.card-icon { width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 18px; }
.card-val { font-size: 15px; font-weight: 700; color: #f0f0f5; }
.card-label { font-size: 11px; color: #6b7280; }

.section { margin-bottom: 24px; }
.section-title { font-size: 15px; font-weight: 600; color: #d0d4e0; margin-bottom: 14px; }

.action-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.action-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; cursor: pointer; transition: all 0.25s; text-align: center; }
.action-card:hover { border-color: rgba(249,115,22,0.3); transform: translateY(-2px); box-shadow: 0 4px 15px rgba(0,0,0,0.3); }
.action-icon { font-size: 28px; display: block; margin-bottom: 8px; }
.action-text { font-size: 14px; font-weight: 600; color: #f0f0f5; display: block; margin-bottom: 4px; }
.action-desc { font-size: 11px; color: #6b7280; }

.recent-logs { background: rgba(0,0,0,0.3); border-radius: 10px; padding: 14px; max-height: 250px; overflow-y: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }
.log-line { display: flex; gap: 10px; padding: 2px 0; }
.log-time { color: #4b5563; min-width: 70px; }
.log-level { min-width: 50px; font-weight: 600; }
.level-info .log-level { color: #3b82f6; }
.level-warning .log-level { color: #f59e0b; }
.level-error .log-level { color: #ef4444; }
.log-msg { color: #d0d4e0; }
.empty { text-align: center; padding: 20px; color: #4b5563; }
</style>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">🔗 远程连接</h1>
        <p class="subtitle">将本机节点连接到 Microi 低代码平台远程管理</p>
      </div>
    </div>

    <!-- 连接状态 -->
    <div class="connect-card" :class="connected ? 'connected' : 'disconnected'">
      <div class="connect-status">
        <span :class="'status-dot ' + (connected ? 'online' : 'offline')"></span>
        <span class="status-text">{{ connected ? '已连接到远程平台' : '未连接' }}</span>
      </div>
      <div v-if="connected" class="connect-info">
        <div class="info-row"><span class="k">平台地址</span><span class="v">{{ remoteUrl }}</span></div>
        <div class="info-row"><span class="k">节点ID</span><span class="v">{{ nodeId }}</span></div>
        <div class="info-row"><span class="k">机器码</span><span class="v">{{ machineCode }}</span></div>
        <div class="info-row"><span class="k">最后心跳</span><span class="v">{{ lastHeartbeat }}</span></div>
      </div>
    </div>

    <!-- 配置表单 -->
    <div class="config-card">
      <h3 class="sec-title">⚙️ 连接配置</h3>
      <div class="form-row">
        <span class="form-label">平台地址</span>
        <el-input v-model="form.remoteUrl" placeholder="https://your-microi-platform.com" class="form-input" />
      </div>
      <div class="form-row">
        <span class="form-label">节点名称</span>
        <el-input v-model="form.nodeName" placeholder="我的工作站" class="form-input" />
      </div>
      <div class="form-row">
        <span class="form-label">Secret Key</span>
        <el-input v-model="form.secretKey" placeholder="平台分配的密钥" class="form-input" type="password" show-password />
      </div>
      <div class="form-row">
        <span class="form-label">心跳间隔(秒)</span>
        <el-input-number v-model="form.heartbeatInterval" :min="10" :max="300" />
      </div>
      <div class="form-row">
        <span class="form-label">自动连接</span>
        <el-switch v-model="form.autoConnect" :active-color="'#f97316'" />
      </div>
      <div class="form-actions">
        <el-button class="btn-glow" @click="handleConnect" :loading="connecting" v-if="!connected">🔗 连接</el-button>
        <el-button class="btn-danger" @click="handleDisconnect" v-if="connected">断开连接</el-button>
        <el-button class="btn-ghost" @click="handleSave">💾 保存配置</el-button>
        <el-button class="btn-ghost" @click="handleTest">🧪 测试连接</el-button>
      </div>
    </div>

    <!-- 机器信息 -->
    <div class="config-card">
      <h3 class="sec-title">💻 本机信息</h3>
      <div class="machine-grid">
        <div class="machine-item"><span class="k">操作系统</span><span class="v">{{ machineInfo.os }}</span></div>
        <div class="machine-item"><span class="k">主机名</span><span class="v">{{ machineInfo.hostname }}</span></div>
        <div class="machine-item"><span class="k">机器码</span><span class="v selectable">{{ machineInfo.machineCode }}</span></div>
        <div class="machine-item"><span class="k">IP地址</span><span class="v">{{ machineInfo.ip }}</span></div>
        <div class="machine-item"><span class="k">CPU</span><span class="v">{{ machineInfo.cpu }}</span></div>
        <div class="machine-item"><span class="k">内存</span><span class="v">{{ machineInfo.memory }}</span></div>
        <div class="machine-item"><span class="k">Python</span><span class="v">{{ machineInfo.python }}</span></div>
        <div class="machine-item"><span class="k">Node.js</span><span class="v">{{ machineInfo.node }}</span></div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue'
import { ElMessage } from 'element-plus'

const connected = ref(false)
const connecting = ref(false)
const remoteUrl = ref('')
const nodeId = ref('')
const machineCode = ref('')
const lastHeartbeat = ref('')
const form = reactive({ remoteUrl: '', nodeName: '', secretKey: '', heartbeatInterval: 30, autoConnect: true })
const machineInfo = reactive({ os: '', hostname: '', machineCode: '', ip: '', cpu: '', memory: '', python: '', node: '' })

async function loadRemoteStatus() {
  try {
    const res = await fetch('/api/remote/status')
    const data = await res.json()
    connected.value = data.connected || false
    remoteUrl.value = data.remoteUrl || ''
    nodeId.value = data.nodeId || ''
    machineCode.value = data.machineCode || ''
    lastHeartbeat.value = data.lastHeartbeat || ''
    if (data.config) Object.assign(form, data.config)
  } catch { /* ignore */ }
}

async function loadMachineInfo() {
  try {
    const res = await fetch('/api/machine-info')
    const data = await res.json()
    Object.assign(machineInfo, data)
  } catch { /* ignore */ }
}

async function handleConnect() {
  connecting.value = true
  try {
    const res = await fetch('/api/remote/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
    const data = await res.json()
    if (data.success) { ElMessage.success('连接成功'); connected.value = true; loadRemoteStatus() }
    else ElMessage.error(data.message || '连接失败')
  } catch (e) { ElMessage.error('连接失败: ' + e.message) }
  finally { connecting.value = false }
}

async function handleDisconnect() {
  try {
    await fetch('/api/remote/disconnect', { method: 'POST' })
    connected.value = false
    ElMessage.success('已断开连接')
  } catch { /* ignore */ }
}

async function handleSave() {
  try {
    const res = await fetch('/api/remote/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
    const data = await res.json()
    if (data.success) ElMessage.success('配置已保存')
    else ElMessage.error(data.message || '保存失败')
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
}

async function handleTest() {
  try {
    const res = await fetch('/api/remote/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: form.remoteUrl }) })
    const data = await res.json()
    if (data.success) ElMessage.success(`连接测试成功 (${data.latency}ms)`)
    else ElMessage.error(data.message || '测试失败')
  } catch (e) { ElMessage.error('测试失败: ' + e.message) }
}

onMounted(() => { loadRemoteStatus(); loadMachineInfo() })
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.connect-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
.connect-card.connected { border-color: rgba(34,197,94,0.2); }
.connect-status { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.status-dot { width: 10px; height: 10px; border-radius: 50%; }
.status-dot.online { background: #22c55e; box-shadow: 0 0 8px rgba(34,197,94,0.6); }
.status-dot.offline { background: #6b7280; }
.status-text { font-size: 15px; font-weight: 600; color: #f0f0f5; }
.connect-info { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.info-row { display: flex; justify-content: space-between; }
.info-row .k { font-size: 12px; color: #6b7280; }
.info-row .v { font-size: 12px; color: #8b8fa3; }

.config-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
.sec-title { font-size: 15px; font-weight: 600; color: #d0d4e0; margin: 0 0 16px 0; }
.form-row { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.form-label { font-size: 13px; color: #8b8fa3; min-width: 100px; }
.form-input { max-width: 400px; }
.form-actions { display: flex; gap: 10px; margin-top: 18px; }
.btn-glow { background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 10px !important; font-weight: 600; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 10px !important; }
.btn-danger { background: rgba(239,68,68,0.15) !important; color: #ef4444 !important; border: 1px solid rgba(239,68,68,0.3) !important; border-radius: 10px !important; }

.machine-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.machine-item { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.04); }
.machine-item .k { font-size: 12px; color: #6b7280; }
.machine-item .v { font-size: 12px; color: #8b8fa3; }
.machine-item .v.selectable { user-select: all; }

:deep(.form-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }
</style>

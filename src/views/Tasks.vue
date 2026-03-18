<template>
  <div class="tasks-page">
    <div class="tasks-container">
      <!-- Header -->
      <div class="page-header">
        <div class="header-left">
          <h1 class="page-title">📋 定时任务</h1>
          <span class="task-count">{{ tasks.length }} 个任务 · {{ tasks.filter(t => t.enabled).length }} 个运行中</span>
        </div>
        <div class="header-actions">
          <el-button type="primary" @click="showTemplates = true">+ 新建任务</el-button>
        </div>
      </div>

      <!-- 任务列表 -->
      <div class="task-list" v-if="tasks.length">
        <div v-for="task in tasks" :key="task.id" :class="['task-card', { disabled: !task.enabled, running: task.isRunning }]">
          <div class="task-header">
            <div class="task-title-row">
              <el-switch v-model="task.enabled" size="small" @change="toggleTask(task)" />
              <span class="task-name">{{ task.name }}</span>
              <span v-if="task.isRunning" class="tag running-tag">执行中</span>
              <span v-else-if="task.lastRunStatus === 'success'" class="tag success-tag">✅ 成功</span>
              <span v-else-if="task.lastRunStatus === 'failed'" class="tag fail-tag">❌ 失败</span>
            </div>
            <div class="task-actions">
              <el-tooltip content="立即执行" placement="top">
                <button class="icon-btn" @click="runNow(task)" :disabled="task.isRunning">▶</button>
              </el-tooltip>
              <el-tooltip content="编辑" placement="top">
                <button class="icon-btn" @click="editTask(task)">✏️</button>
              </el-tooltip>
              <el-tooltip content="删除" placement="top">
                <button class="icon-btn danger" @click="deleteTask(task)">🗑️</button>
              </el-tooltip>
            </div>
          </div>
          <div class="task-meta">
            <span class="meta-item">⏰ {{ task.cronDesc || task.cron }}</span>
            <span class="meta-item" v-if="task.steps.length">📦 {{ task.steps.length }} 个步骤: {{ task.steps.map(s => s.name || s.type).join(' → ') }}</span>
            <span class="meta-item" v-if="task.lastRunAt">🕐 上次: {{ formatTime(task.lastRunAt) }}</span>
            <span class="meta-item" v-if="task.runCount">🔄 已执行 {{ task.runCount }} 次</span>
          </div>
        </div>
      </div>

      <!-- 空状态 -->
      <div class="empty-state" v-else>
        <div class="empty-icon">📋</div>
        <p class="empty-text">还没有定时任务</p>
        <p class="empty-sub">点击「新建任务」从模板快速创建</p>
      </div>

      <!-- 执行日志 -->
      <div class="log-section">
        <div class="log-header">
          <h2 class="section-title">📝 执行日志</h2>
          <button class="text-btn" @click="loadLogs">刷新</button>
        </div>
        <div class="log-list" ref="logListRef">
          <div v-for="(log, i) in logs" :key="i" :class="['log-item', log.level]">
            <span class="log-time">{{ formatLogTime(log.time) }}</span>
            <span class="log-task" v-if="log.taskName">[{{ log.taskName }}]</span>
            <span class="log-msg">{{ log.message }}</span>
          </div>
          <div v-if="!logs.length" class="log-empty">暂无执行日志</div>
        </div>
      </div>
    </div>

    <!-- 模板选择对话框 -->
    <el-dialog v-model="showTemplates" title="选择任务模板" width="600px" append-to-body>
      <div class="template-grid">
        <div v-for="tpl in templates" :key="tpl.id" class="template-card" @click="createFromTemplate(tpl)">
          <div class="tpl-name">{{ tpl.name }}</div>
          <div class="tpl-desc">{{ tpl.desc }}</div>
          <div class="tpl-cron">{{ tpl.cronDesc }}</div>
        </div>
      </div>
    </el-dialog>

    <!-- 编辑对话框 -->
    <el-dialog v-model="showEditor" :title="editingTask ? '编辑任务' : '新建任务'" width="680px" append-to-body>
      <div class="editor-form">
        <div class="form-row">
          <label>任务名称</label>
          <el-input v-model="form.name" placeholder="如：每日 CSDN 发文" />
        </div>
        <div class="form-row">
          <label>Cron 表达式</label>
          <div class="cron-row">
            <el-input v-model="form.cron" placeholder="0 9 * * *" style="flex:1" />
            <el-select v-model="form.cronPreset" placeholder="快捷选择" style="width:180px" @change="applyCronPreset">
              <el-option label="每分钟" value="* * * * *" />
              <el-option label="每 5 分钟" value="*/5 * * * *" />
              <el-option label="每 30 分钟" value="*/30 * * * *" />
              <el-option label="每小时" value="0 * * * *" />
              <el-option label="每天 08:00" value="0 8 * * *" />
              <el-option label="每天 09:00" value="0 9 * * *" />
              <el-option label="每天 10:00" value="0 10 * * *" />
              <el-option label="每天 12:00" value="0 12 * * *" />
              <el-option label="每天 17:00" value="0 17 * * *" />
              <el-option label="工作日 09:00" value="0 9 * * 1-5" />
              <el-option label="每周一 09:00" value="0 9 * * 1" />
              <el-option label="每月 1 号 09:00" value="0 9 1 * *" />
            </el-select>
          </div>
          <div class="cron-hint">{{ form.cronDesc || describeCron(form.cron) }}</div>
        </div>
        <div class="form-row">
          <label>失败重试次数</label>
          <el-input-number v-model="form.maxRetries" :min="0" :max="5" />
        </div>

        <!-- 步骤列表 -->
        <div class="form-row steps-section">
          <div class="steps-header">
            <label>执行步骤</label>
            <el-dropdown @command="addStep">
              <el-button size="small">+ 添加步骤</el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="ai-generate">🤖 AI 生成内容</el-dropdown-item>
                  <el-dropdown-item command="browser-action">🌐 浏览器自动化</el-dropdown-item>
                  <el-dropdown-item command="http-request">📡 HTTP 请求</el-dropdown-item>
                  <el-dropdown-item command="channel-notify">📢 消息推送</el-dropdown-item>
                  <el-dropdown-item command="delay">⏳ 延时等待</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
          <div class="step-list">
            <div v-for="(step, si) in form.steps" :key="si" class="step-card">
              <div class="step-header">
                <span class="step-num">{{ si + 1 }}</span>
                <span class="step-type-icon">{{ stepTypeIcon(step.type) }}</span>
                <el-input v-model="step.name" placeholder="步骤名称" size="small" style="flex:1" />
                <button class="icon-btn mini" @click="moveStep(si, -1)" :disabled="si === 0">↑</button>
                <button class="icon-btn mini" @click="moveStep(si, 1)" :disabled="si === form.steps.length - 1">↓</button>
                <button class="icon-btn mini danger" @click="form.steps.splice(si, 1)">✕</button>
              </div>
              <!-- AI 生成 -->
              <div v-if="step.type === 'ai-generate'" class="step-config">
                <el-input v-model="step.config.prompt" type="textarea" :rows="3" placeholder="AI 提示词，如：请写一篇关于 Vue3 的技术文章..." />
                <div class="step-opt">
                  <label>输出变量名</label>
                  <el-input v-model="step.outputVar" placeholder="article" size="small" style="width:150px" />
                  <span class="opt-hint" v-pre>后续步骤可用 {{article}} 引用</span>
                </div>
              </div>
              <!-- 浏览器自动化 -->
              <div v-if="step.type === 'browser-action'" class="step-config">
                <el-input v-model="step.config.instruction" type="textarea" :rows="3" placeholder="用自然语言描述你要浏览器做什么，如：打开 CSDN，登录后发布一篇文章..." />
              </div>
              <!-- HTTP 请求 -->
              <div v-if="step.type === 'http-request'" class="step-config">
                <div class="http-row">
                  <el-select v-model="step.config.method" size="small" style="width:100px">
                    <el-option label="GET" value="GET" />
                    <el-option label="POST" value="POST" />
                    <el-option label="PUT" value="PUT" />
                    <el-option label="DELETE" value="DELETE" />
                  </el-select>
                  <el-input v-model="step.config.url" placeholder="https://..." size="small" style="flex:1" />
                </div>
                <div class="step-opt">
                  <label>输出变量名</label>
                  <el-input v-model="step.outputVar" placeholder="resp" size="small" style="width:150px" />
                </div>
              </div>
              <!-- 消息推送 -->
              <div v-if="step.type === 'channel-notify'" class="step-config">
                <el-select v-model="step.config.platform" size="small" style="width:140px;margin-bottom:8px">
                  <el-option label="🐦 飞书" value="feishu" />
                  <el-option label="💬 企业微信" value="wecom" />
                  <el-option label="🔔 钉钉" value="dingtalk" />
                  <el-option label="🐧 QQ" value="qq" />
                </el-select>
                <el-input v-model="step.config.message" type="textarea" :rows="2" placeholder="推送消息内容，支持 {{变量名}} 引用上一步结果" />
              </div>
              <!-- 延时 -->
              <div v-if="step.type === 'delay'" class="step-config">
                <div class="delay-row">
                  <span>等待</span>
                  <el-input-number v-model="step.config.seconds" :min="1" :max="3600" size="small" />
                  <span>秒</span>
                </div>
              </div>
            </div>
            <div v-if="!form.steps.length" class="steps-empty">点击「添加步骤」开始构建你的自动化流程</div>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="showEditor = false">取消</el-button>
        <el-button type="primary" @click="saveTask" :loading="saving">{{ editingTask ? '保存' : '创建' }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

const tasks = ref([])
const templates = ref([])
const logs = ref([])
const showTemplates = ref(false)
const showEditor = ref(false)
const editingTask = ref(null)
const saving = ref(false)
const logListRef = ref(null)

const form = ref(emptyForm())

let ws = null
let pollTimer = null

function emptyForm() {
  return { name: '', cron: '0 9 * * *', cronDesc: '每天 09:00', cronPreset: '', steps: [], maxRetries: 0 }
}

// ─── API ───

async function loadTasks() {
  try {
    const res = await fetch('/api/tasks')
    const data = await res.json()
    if (data.success) tasks.value = data.tasks
  } catch {}
}

async function loadTemplates() {
  try {
    const res = await fetch('/api/tasks/templates')
    const data = await res.json()
    if (data.success) templates.value = data.templates
  } catch {}
}

async function loadLogs() {
  try {
    const res = await fetch('/api/tasks/logs')
    const data = await res.json()
    if (data.success) logs.value = data.logs
  } catch {}
}

async function toggleTask(task) {
  try {
    const res = await fetch(`/api/tasks/${task.id}/toggle`, { method: 'POST' })
    const data = await res.json()
    if (data.success) {
      task.enabled = data.enabled
      ElMessage.success(data.enabled ? '已启用' : '已禁用')
    }
  } catch { ElMessage.error('操作失败') }
}

async function runNow(task) {
  try {
    const res = await fetch(`/api/tasks/${task.id}/run`, { method: 'POST' })
    const data = await res.json()
    if (data.success) ElMessage.success('任务已触发')
    else ElMessage.warning(data.message)
  } catch { ElMessage.error('触发失败') }
}

async function deleteTask(task) {
  try {
    await ElMessageBox.confirm(`确定删除任务「${task.name}」？`, '删除确认', { type: 'warning' })
    const res = await fetch(`/api/tasks/${task.id}`, { method: 'DELETE' })
    const data = await res.json()
    if (data.success) { loadTasks(); ElMessage.success('已删除') }
  } catch {}
}

async function saveTask() {
  if (!form.value.name) return ElMessage.warning('请填写任务名称')
  if (!form.value.cron) return ElMessage.warning('请填写 Cron 表达式')
  saving.value = true
  try {
    const body = {
      name: form.value.name,
      cron: form.value.cron,
      cronDesc: form.value.cronDesc || describeCron(form.value.cron),
      steps: form.value.steps,
      maxRetries: form.value.maxRetries
    }
    let res
    if (editingTask.value) {
      res = await fetch(`/api/tasks/${editingTask.value.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      })
    } else {
      res = await fetch('/api/tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      })
    }
    const data = await res.json()
    if (data.success) {
      showEditor.value = false
      loadTasks()
      ElMessage.success(editingTask.value ? '已保存' : '已创建')
    } else {
      ElMessage.error(data.message)
    }
  } catch { ElMessage.error('保存失败') }
  saving.value = false
}

// ─── 编辑 ───

function editTask(task) {
  editingTask.value = task
  form.value = {
    name: task.name,
    cron: task.cron,
    cronDesc: task.cronDesc,
    cronPreset: '',
    steps: JSON.parse(JSON.stringify(task.steps)),
    maxRetries: task.maxRetries || 0
  }
  showEditor.value = true
}

function createFromTemplate(tpl) {
  showTemplates.value = false
  editingTask.value = null
  form.value = {
    name: tpl.name.replace(/^[^\s]+\s/, ''),
    cron: tpl.cron,
    cronDesc: tpl.cronDesc,
    cronPreset: '',
    steps: JSON.parse(JSON.stringify(tpl.steps)),
    maxRetries: 0
  }
  showEditor.value = true
}

function addStep(type) {
  const configs = {
    'ai-generate': { prompt: '' },
    'browser-action': { instruction: '' },
    'http-request': { url: '', method: 'GET' },
    'channel-notify': { platform: 'feishu', message: '' },
    'delay': { seconds: 5 }
  }
  const names = {
    'ai-generate': 'AI 生成内容',
    'browser-action': '浏览器操作',
    'http-request': 'HTTP 请求',
    'channel-notify': '消息推送',
    'delay': '延时等待'
  }
  form.value.steps.push({ type, name: names[type] || type, config: configs[type] || {}, outputVar: '' })
}

function moveStep(idx, dir) {
  const arr = form.value.steps
  const to = idx + dir
  if (to < 0 || to >= arr.length) return
  ;[arr[idx], arr[to]] = [arr[to], arr[idx]]
}

function stepTypeIcon(type) {
  return { 'ai-generate': '🤖', 'browser-action': '🌐', 'http-request': '📡', 'channel-notify': '📢', 'delay': '⏳', 'condition': '🔀' }[type] || '⚡'
}

function applyCronPreset(val) {
  form.value.cron = val
  form.value.cronDesc = describeCron(val)
}

function describeCron(expr) {
  if (!expr) return ''
  const map = {
    '* * * * *': '每分钟', '*/5 * * * *': '每 5 分钟', '*/30 * * * *': '每 30 分钟',
    '0 * * * *': '每小时', '0 8 * * *': '每天 08:00', '0 9 * * *': '每天 09:00',
    '0 10 * * *': '每天 10:00', '0 11 * * *': '每天 11:00', '0 12 * * *': '每天 12:00',
    '0 17 * * *': '每天 17:00', '0 9 * * 1-5': '工作日 09:00', '0 17 * * 1-5': '工作日 17:00',
    '0 9 * * 1': '每周一 09:00', '0 9 1 * *': '每月 1 号 09:00'
  }
  return map[expr] || expr
}

// ─── 格式化 ───

function formatTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function formatLogTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

// ─── WebSocket 日志 ───

function connectWs() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  ws = new WebSocket(`${protocol}//${location.host}/ws/tasks`)
  ws.onmessage = (e) => {
    try {
      const log = JSON.parse(e.data)
      logs.value.push(log)
      if (logs.value.length > 200) logs.value.shift()
      // 自动滚到底部
      setTimeout(() => {
        if (logListRef.value) logListRef.value.scrollTop = logListRef.value.scrollHeight
      }, 50)
      // 如果是任务完成/失败日志，刷新任务列表
      if (log.message && (log.message.includes('✅ 任务完成') || log.message.includes('❌ 任务失败'))) {
        loadTasks()
      }
    } catch {}
  }
  ws.onclose = () => { setTimeout(connectWs, 3000) }
}

onMounted(() => {
  loadTasks()
  loadTemplates()
  loadLogs()
  connectWs()
  pollTimer = setInterval(loadTasks, 10000)
})

onUnmounted(() => {
  if (ws) { ws.onclose = null; ws.close() }
  if (pollTimer) clearInterval(pollTimer)
})
</script>

<style scoped>
.tasks-page { padding: 24px; overflow-y: auto; height: 100%; }
.tasks-container { max-width: 900px; margin: 0 auto; }

.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
.page-title { font-size: 22px; font-weight: 800; color: #e5e7eb; margin: 0; }
.task-count { font-size: 13px; color: #6b7280; margin-left: 12px; }

/* 任务卡片 */
.task-list { display: flex; flex-direction: column; gap: 10px; }
.task-card { padding: 14px 18px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; transition: all 0.2s; }
.task-card:hover { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
.task-card.disabled { opacity: 0.5; }
.task-card.running { border-color: rgba(249,115,22,0.3); background: rgba(249,115,22,0.04); }
.task-header { display: flex; justify-content: space-between; align-items: center; }
.task-title-row { display: flex; align-items: center; gap: 10px; }
.task-name { font-size: 15px; font-weight: 600; color: #d1d5db; }
.tag { font-size: 11px; padding: 2px 8px; border-radius: 10px; font-weight: 600; }
.running-tag { background: rgba(249,115,22,0.15); color: #fb923c; animation: pulse 1.5s infinite; }
.success-tag { background: rgba(34,197,94,0.15); color: #4ade80; }
.fail-tag { background: rgba(239,68,68,0.15); color: #f87171; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.6; } }

.task-actions { display: flex; gap: 4px; }
.icon-btn { width: 30px; height: 30px; border: none; border-radius: 8px; background: rgba(255,255,255,0.04); color: #9ca3af; cursor: pointer; font-size: 14px; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }
.icon-btn:hover { background: rgba(255,255,255,0.08); color: #e5e7eb; }
.icon-btn.danger:hover { background: rgba(239,68,68,0.15); color: #f87171; }
.icon-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.icon-btn.mini { width: 24px; height: 24px; font-size: 12px; }

.task-meta { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; }
.meta-item { font-size: 12px; color: #6b7280; }

/* 空状态 */
.empty-state { text-align: center; padding: 60px 20px; }
.empty-icon { font-size: 48px; margin-bottom: 12px; }
.empty-text { font-size: 16px; color: #8b8fa3; margin: 0 0 4px; }
.empty-sub { font-size: 13px; color: #4b5563; margin: 0; }

/* 日志 */
.log-section { margin-top: 28px; }
.log-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.section-title { font-size: 16px; font-weight: 700; color: #e5e7eb; margin: 0; }
.text-btn { background: none; border: none; color: #f97316; cursor: pointer; font-size: 13px; }
.text-btn:hover { text-decoration: underline; }

.log-list { max-height: 300px; overflow-y: auto; background: rgba(0,0,0,0.3); border-radius: 10px; padding: 12px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }
.log-item { padding: 3px 0; display: flex; gap: 8px; line-height: 1.6; }
.log-time { color: #4b5563; flex-shrink: 0; }
.log-task { color: #f97316; flex-shrink: 0; }
.log-msg { color: #9ca3af; }
.log-item.success .log-msg { color: #4ade80; }
.log-item.error .log-msg { color: #f87171; }
.log-item.warn .log-msg { color: #fbbf24; }
.log-empty { color: #4b5563; text-align: center; padding: 20px; }

/* 模板对话框 */
.template-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.template-card { padding: 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; cursor: pointer; transition: all 0.2s; }
.template-card:hover { background: rgba(249,115,22,0.06); border-color: rgba(249,115,22,0.3); }
.tpl-name { font-size: 14px; font-weight: 600; color: #d1d5db; margin-bottom: 4px; }
.tpl-desc { font-size: 12px; color: #6b7280; margin-bottom: 6px; }
.tpl-cron { font-size: 11px; color: #f97316; }

/* 编辑器 */
.editor-form { display: flex; flex-direction: column; gap: 16px; }
.form-row label { display: block; font-size: 13px; font-weight: 600; color: #d0d4e0; margin-bottom: 6px; }
.cron-row { display: flex; gap: 8px; }
.cron-hint { font-size: 12px; color: #f97316; margin-top: 4px; }

/* 步骤 */
.steps-section { margin-top: 4px; }
.steps-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.step-list { display: flex; flex-direction: column; gap: 10px; }
.step-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 12px; }
.step-header { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.step-num { width: 22px; height: 22px; border-radius: 50%; background: rgba(249,115,22,0.15); color: #f97316; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.step-type-icon { font-size: 16px; flex-shrink: 0; }
.step-config { padding-left: 30px; }
.step-opt { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.step-opt label { margin-bottom: 0 !important; font-size: 12px !important; color: #8b8fa3 !important; white-space: nowrap; }
.opt-hint { font-size: 11px; color: #4b5563; }
.http-row { display: flex; gap: 8px; }
.delay-row { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #9ca3af; }
.steps-empty { text-align: center; padding: 20px; color: #4b5563; font-size: 13px; }
</style>

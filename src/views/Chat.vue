<template>
  <div class="chat-page">
    <!-- 左侧：历史会话列表 -->
    <div class="session-sidebar" :class="{ collapsed: sidebarCollapsed }">
      <div class="sidebar-header">
        <div class="sidebar-title" v-if="!sidebarCollapsed">💬 历史会话</div>
        <div class="sidebar-actions">
          <el-tooltip content="新建对话" placement="right">
            <div class="sidebar-btn" @click="createSession">✨</div>
          </el-tooltip>
          <el-tooltip :content="sidebarCollapsed ? '展开' : '收起'" placement="right">
            <div class="sidebar-btn toggle-btn" @click="sidebarCollapsed = !sidebarCollapsed">{{ sidebarCollapsed ? '▶' : '◀' }}</div>
          </el-tooltip>
        </div>
      </div>
      <div class="session-list" v-if="!sidebarCollapsed">
        <div v-if="!sessionList.length" class="session-empty">暂无历史会话</div>
        <div
          v-for="s in sessionList" :key="s.id"
          :class="['session-item', { active: currentSessionId === s.id }]"
          @click="switchSession(s.id)"
        >
          <div class="session-item-main">
            <div class="session-item-icon">💬</div>
            <div class="session-item-info">
              <div class="session-item-title" v-if="editingSessionId !== s.id">{{ s.title || '新对话' }}</div>
              <input
                v-else
                class="session-rename-input"
                v-model="editingTitle"
                @blur="finishRename(s.id)"
                @keydown.enter="finishRename(s.id)"
                @keydown.escape="editingSessionId = ''"
                ref="renameInputRef"
                autofocus
              />
              <div class="session-item-meta">
                <span>{{ formatDate(s.updatedAt || s.createdAt) }}</span>
                <span v-if="s.messageCount">· {{ s.messageCount }} 条</span>
              </div>
            </div>
          </div>
          <div class="session-item-actions" @click.stop>
            <el-dropdown trigger="click" @command="(cmd) => handleSessionCmd(cmd, s)">
              <div class="session-more-btn">⋯</div>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="rename">✏️ 重命名</el-dropdown-item>
                  <el-dropdown-item command="delete" divided>🗑️ 删除</el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
        </div>
      </div>
      <div class="sidebar-footer" v-if="!sidebarCollapsed && sessionList.length > 0">
        <div class="sidebar-clear-btn" @click="clearAllSessions">🗑️ 清空所有历史</div>
      </div>
    </div>

    <!-- 右侧：对话主区 -->
    <div class="chat-main">
      <!-- 顶部状态栏 -->
      <div class="chat-header">
        <div class="header-left">
          <span class="header-icon">🦞</span>
          <div>
            <div class="header-title">{{ currentSession?.title || 'OpenClaw AI' }}</div>
            <div class="header-status">
              <span :class="['status-dot', gatewayOnline ? 'online' : 'offline']"></span>
              <span>{{ gatewayOnline ? `Agent 模式 · ${modelName}` : `直连模式 · ${modelName || '未配置'}` }}</span>
              <span class="mode-badge" :class="gatewayOnline ? 'agent' : 'direct'">{{ gatewayOnline ? '🛠️ 可执行工具' : '💬 纯对话' }}</span>
            </div>
          </div>
        </div>
        <div class="header-actions">
          <el-tooltip content="新建对话" placement="bottom">
            <div class="header-btn" @click="createSession">✨</div>
          </el-tooltip>
          <el-tooltip content="清空当前对话" placement="bottom">
            <div class="header-btn" @click="clearChat">🗑️</div>
          </el-tooltip>
          <el-tooltip content="模型设置" placement="bottom">
            <div class="header-btn" @click="$router.push('/config')">⚙️</div>
          </el-tooltip>
        </div>
      </div>

      <!-- 对话区域 -->
      <div class="chat-body" ref="chatBodyRef">
        <!-- 欢迎画面 -->
        <div v-if="!messages.length" class="welcome">
          <div class="welcome-logo">🦞</div>
          <h2 class="welcome-title">你好，我是 OpenClaw AI</h2>
          <p class="welcome-desc" v-if="gatewayOnline">Agent 模式 · 由 {{ modelName || 'AI 大模型' }} 驱动，可执行命令、读写文件、搜索网络</p>
          <p class="welcome-desc" v-else>直连模式 · 由 {{ modelName || 'AI 大模型' }} 驱动（启动 Gateway 可解锁工具调用能力）</p>
          <div class="quick-prompts">
            <div class="prompt-chip" v-for="p in quickPrompts" :key="p" @click="sendQuick(p)">{{ p }}</div>
          </div>
        </div>

        <!-- 消息列表 -->
        <div v-for="(msg, i) in messages" :key="i" :class="['msg-row', msg.role]">
          <div class="msg-avatar">{{ msg.role === 'user' ? '👤' : '🦞' }}</div>
          <div class="msg-bubble">
            <div class="msg-content" v-html="renderMarkdown(msg.content)"></div>
            <div class="msg-meta">
              <span class="msg-time">{{ msg.time }}</span>
              <span v-if="msg.role === 'assistant' && msg.tokens" class="msg-tokens">{{ msg.tokens }} tokens</span>
            </div>
          </div>
        </div>

        <!-- 正在输入指示器 -->
        <div v-if="loading" class="msg-row assistant">
          <div class="msg-avatar">🦞</div>
          <div class="msg-bubble">
            <div class="msg-content typing-indicator">
              <div class="typing-text" v-if="streamText" v-html="renderMarkdown(streamText)"></div>
              <div v-else class="typing-dots"><span></span><span></span><span></span></div>
            </div>
          </div>
        </div>
      </div>

      <!-- 输入区域 -->
      <div class="chat-footer">
        <div class="input-wrapper">
          <textarea
            ref="inputRef"
            v-model="inputText"
            class="chat-input"
            :placeholder="gatewayOnline ? '输入消息，AI 可执行命令和读写文件... (Enter 发送)' : '输入消息... (启动 Gateway 可解锁工具能力)'"
            :disabled="loading"
            @keydown="handleKeydown"
            rows="1"
          ></textarea>
          <button class="send-btn" :class="{ active: inputText.trim() && !loading }" @click="sendMessage" :disabled="!inputText.trim() || loading">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
          </button>
        </div>
        <div class="input-hint">
          <span>{{ gatewayOnline ? '🛠️ Agent 模式' : '💬 直连模式' }} · {{ modelName || '未配置模型' }}</span>
          <span v-if="networkInfo.lanIp"> · {{ networkInfo.lanIp }}:{{ networkInfo.port }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick, onActivated, onDeactivated, onUnmounted, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

const messages = ref([])
const inputText = ref('')
const loading = ref(false)
const streamText = ref('')
const gatewayOnline = ref(false)
const modelName = ref('')
const networkInfo = ref({ lanIp: '', wanIp: '', port: '' })
const chatBodyRef = ref(null)
const inputRef = ref(null)
const renameInputRef = ref(null)
let pollTimer = null
let saveTimer = null

// ─── 会话管理 ───
const sessionList = ref([])
const currentSessionId = ref('')
const currentSession = ref(null)
const sidebarCollapsed = ref(false)
const editingSessionId = ref('')
const editingTitle = ref('')

const quickPrompts = [
  '帮我查看 D 盘还剩多少空间',
  '列出当前用户桌面上的文件',
  '帮我查看本机的 IP 地址',
  '用 JavaScript 写一个快速排序'
]

// ─── 会话 API ───
async function loadSessionList() {
  try {
    const res = await fetch('/api/chat-history/sessions')
    const data = await res.json()
    if (data.success) sessionList.value = data.sessions
  } catch { /* ignore */ }
}

async function createSession() {
  try {
    const res = await fetch('/api/chat-history/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新对话', model: modelName.value })
    })
    const data = await res.json()
    if (data.success) {
      await loadSessionList()
      await switchSession(data.session.id)
    }
  } catch (e) { ElMessage.error('创建会话失败: ' + e.message) }
}

async function switchSession(id) {
  // 切换前先保存当前会话
  await saveCurrentSession()
  try {
    const res = await fetch('/api/chat-history/sessions/' + id)
    const data = await res.json()
    if (data.success) {
      currentSessionId.value = data.session.id
      currentSession.value = data.session
      messages.value = data.session.messages || []
      scrollToBottom()
    }
  } catch { /* ignore */ }
}

async function saveCurrentSession() {
  if (!currentSessionId.value || !currentSession.value) return
  // 自动生成标题：取第一条用户消息的前 20 字
  let title = currentSession.value.title
  if (title === '新对话' && messages.value.length > 0) {
    const firstUser = messages.value.find(m => m.role === 'user')
    if (firstUser) title = firstUser.content.slice(0, 25) + (firstUser.content.length > 25 ? '…' : '')
  }
  try {
    await fetch('/api/chat-history/sessions/' + currentSessionId.value, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, messages: messages.value, model: modelName.value })
    })
    currentSession.value.title = title
    // 更新列表中的摘要
    const item = sessionList.value.find(s => s.id === currentSessionId.value)
    if (item) {
      item.title = title
      item.messageCount = messages.value.length
      item.updatedAt = new Date().toISOString()
    }
  } catch { /* ignore */ }
}

/** 防抖保存：发完消息后延迟 1 秒保存 */
function debounceSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(saveCurrentSession, 1000)
}

async function deleteSession(id) {
  try {
    await ElMessageBox.confirm('确定删除此对话？', '提示', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch { return }
  try {
    await fetch('/api/chat-history/sessions/' + id, { method: 'DELETE' })
    if (currentSessionId.value === id) {
      currentSessionId.value = ''
      currentSession.value = null
      messages.value = []
    }
    await loadSessionList()
    // 自动切到最近一个
    if (!currentSessionId.value && sessionList.value.length) {
      await switchSession(sessionList.value[0].id)
    }
  } catch { /* ignore */ }
}

async function clearAllSessions() {
  try {
    await ElMessageBox.confirm('确定清空所有历史会话？此操作不可恢复', '清空历史', { type: 'warning', confirmButtonText: '清空', cancelButtonText: '取消' })
  } catch { return }
  try {
    await fetch('/api/chat-history/sessions', { method: 'DELETE' })
    sessionList.value = []
    currentSessionId.value = ''
    currentSession.value = null
    messages.value = []
    ElMessage.success('历史已清空')
  } catch { /* ignore */ }
}

function handleSessionCmd(cmd, session) {
  if (cmd === 'rename') {
    editingSessionId.value = session.id
    editingTitle.value = session.title || '新对话'
    nextTick(() => {
      // focus rename input
      const inputs = document.querySelectorAll('.session-rename-input')
      if (inputs.length) inputs[inputs.length - 1].focus()
    })
  } else if (cmd === 'delete') {
    deleteSession(session.id)
  }
}

async function finishRename(id) {
  editingSessionId.value = ''
  if (!editingTitle.value.trim()) return
  try {
    await fetch('/api/chat-history/sessions/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: editingTitle.value.trim() })
    })
    const item = sessionList.value.find(s => s.id === id)
    if (item) item.title = editingTitle.value.trim()
    if (currentSession.value?.id === id) currentSession.value.title = editingTitle.value.trim()
  } catch { /* ignore */ }
}

function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const today = now.toDateString()
  const yesterday = new Date(now.getTime() - 86400000).toDateString()
  const ds = d.toDateString()
  const time = d.toTimeString().substring(0, 5)
  if (ds === today) return '今天 ' + time
  if (ds === yesterday) return '昨天 ' + time
  return `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

// ─── 原有逻辑 ───
function renderMarkdown(text) {
  if (!text) return ''
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre class="code-block"><code>$2</code></pre>')
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\n/g, '<br>')
}

function scrollToBottom() {
  nextTick(() => {
    if (chatBodyRef.value) chatBodyRef.value.scrollTop = chatBodyRef.value.scrollHeight
  })
}

function autoResize() {
  nextTick(() => {
    if (inputRef.value) {
      inputRef.value.style.height = 'auto'
      inputRef.value.style.height = Math.min(inputRef.value.scrollHeight, 150) + 'px'
    }
  })
}

watch(inputText, autoResize)

function nowTime() {
  return new Date().toTimeString().substring(0, 5)
}

async function checkGateway() {
  try {
    const res = await fetch('/api/status')
    const data = await res.json()
    gatewayOnline.value = data.openclaw_running || false
  } catch { gatewayOnline.value = false }

  try {
    const res = await fetch('/api/network-info')
    const data = await res.json()
    networkInfo.value = data
    modelName.value = data.model || ''
  } catch { /* ignore */ }
}

function handleKeydown(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    sendMessage()
  }
}

function sendQuick(text) {
  inputText.value = text
  sendMessage()
}

async function ensureSession() {
  if (currentSessionId.value) return
  await createSession()
}

async function sendMessage() {
  const text = inputText.value.trim()
  if (!text || loading.value) return

  await ensureSession()

  messages.value.push({ role: 'user', content: text, time: nowTime() })
  inputText.value = ''
  autoResize()
  scrollToBottom()

  loading.value = true
  streamText.value = ''

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        history: messages.value.slice(-20).map(m => ({ role: m.role, content: m.content }))
      })
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: '请求失败' }))
      throw new Error(err.message || `HTTP ${res.status}`)
    }

    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('text/event-stream') || contentType.includes('text/plain')) {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let fullText = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split('\n')
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6)
            if (data === '[DONE]') continue
            try {
              const parsed = JSON.parse(data)
              const delta = parsed.choices?.[0]?.delta?.content || parsed.content || ''
              fullText += delta
              streamText.value = fullText
              scrollToBottom()
            } catch {
              fullText += data
              streamText.value = fullText
              scrollToBottom()
            }
          } else if (line && !line.startsWith(':')) {
            fullText += line
            streamText.value = fullText
            scrollToBottom()
          }
        }
      }

      messages.value.push({ role: 'assistant', content: fullText || '(无响应)', time: nowTime() })
    } else {
      const data = await res.json()
      const reply = data.choices?.[0]?.message?.content || data.content || data.reply || data.message || JSON.stringify(data)
      messages.value.push({ role: 'assistant', content: reply, time: nowTime(), tokens: data.usage?.total_tokens })
    }
  } catch (e) {
    messages.value.push({ role: 'assistant', content: `❌ 请求失败：${e.message}\n\n请检查：\n1. Gateway 是否已启动\n2. 配置中的 API Key 是否正确\n3. 模型是否可用`, time: nowTime() })
  } finally {
    loading.value = false
    streamText.value = ''
    scrollToBottom()
    debounceSave()
  }
}

function clearChat() {
  messages.value = []
  if (currentSessionId.value) debounceSave()
}

onActivated(async () => {
  checkGateway()
  pollTimer = setInterval(checkGateway, 8000)
  await loadSessionList()
  // 如果有会话列表，自动加载最近一个
  if (sessionList.value.length && !currentSessionId.value) {
    await switchSession(sessionList.value[0].id)
  }
  inputRef.value?.focus()
})
onDeactivated(() => {
  saveCurrentSession()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})
onUnmounted(() => {
  saveCurrentSession()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})
</script>

<style scoped>
.chat-page { display: flex; height: 100%; background: #0a0a0f; }

/* ─── 左侧会话列表 ─── */
.session-sidebar { width: 260px; min-width: 260px; display: flex; flex-direction: column; border-right: 1px solid rgba(255,255,255,0.06); background: rgba(12,12,18,0.95); transition: all 0.3s ease; }
.session-sidebar.collapsed { width: 48px; min-width: 48px; }
.sidebar-header { display: flex; align-items: center; justify-content: space-between; padding: 14px 12px 10px; gap: 8px; }
.sidebar-title { font-size: 13px; font-weight: 700; color: #d0d4e0; white-space: nowrap; overflow: hidden; }
.sidebar-actions { display: flex; gap: 4px; flex-shrink: 0; }
.sidebar-btn { width: 28px; height: 28px; border-radius: 8px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 14px; transition: all 0.2s; color: #8b8fa3; }
.sidebar-btn:hover { background: rgba(255,255,255,0.08); color: #f0f0f5; }
.toggle-btn { font-size: 10px; }

.session-list { flex: 1; overflow-y: auto; padding: 0 8px; }
.session-list::-webkit-scrollbar { width: 4px; }
.session-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 2px; }
.session-empty { text-align: center; color: #4b5563; font-size: 12px; padding: 30px 0; }

.session-item { display: flex; align-items: center; justify-content: space-between; padding: 10px 10px; margin-bottom: 2px; border-radius: 10px; cursor: pointer; transition: all 0.2s; gap: 6px; }
.session-item:hover { background: rgba(255,255,255,0.04); }
.session-item.active { background: rgba(249,115,22,0.08); border: 1px solid rgba(249,115,22,0.15); }
.session-item:not(.active) { border: 1px solid transparent; }
.session-item-main { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
.session-item-icon { font-size: 16px; flex-shrink: 0; }
.session-item-info { min-width: 0; flex: 1; }
.session-item-title { font-size: 13px; color: #d0d4e0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
.session-item.active .session-item-title { color: #f97316; }
.session-item-meta { font-size: 10px; color: #4b5563; margin-top: 2px; white-space: nowrap; }
.session-rename-input { background: rgba(255,255,255,0.06); border: 1px solid rgba(249,115,22,0.3); border-radius: 4px; color: #f0f0f5; font-size: 13px; padding: 2px 6px; width: 100%; outline: none; }
.session-item-actions { opacity: 0; transition: opacity 0.2s; flex-shrink: 0; }
.session-item:hover .session-item-actions { opacity: 1; }
.session-more-btn { width: 24px; height: 24px; border-radius: 6px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #6b7280; font-size: 14px; font-weight: 700; transition: all 0.2s; }
.session-more-btn:hover { background: rgba(255,255,255,0.08); color: #f0f0f5; }

.sidebar-footer { padding: 8px 12px 12px; border-top: 1px solid rgba(255,255,255,0.04); }
.sidebar-clear-btn { font-size: 11px; color: #6b7280; text-align: center; padding: 6px; border-radius: 6px; cursor: pointer; transition: all 0.2s; }
.sidebar-clear-btn:hover { background: rgba(239,68,68,0.08); color: #ef4444; }

/* ─── 右侧对话主区 ─── */
.chat-main { flex: 1; display: flex; flex-direction: column; min-width: 0; }

/* 顶部 */
.chat-header { display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; border-bottom: 1px solid rgba(255,255,255,0.06); background: rgba(15,17,23,0.95); backdrop-filter: blur(10px); }
.header-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
.header-icon { font-size: 28px; flex-shrink: 0; }
.header-title { font-size: 15px; font-weight: 700; color: #f0f0f5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 300px; }
.header-status { font-size: 11px; color: #6b7280; display: flex; align-items: center; gap: 5px; }
.status-dot { width: 6px; height: 6px; border-radius: 50%; }
.status-dot.online { background: #22c55e; box-shadow: 0 0 6px rgba(34,197,94,0.6); }
.status-dot.offline { background: #ef4444; }
.mode-badge { margin-left: 6px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; }
.mode-badge.agent { background: rgba(34,197,94,0.15); color: #22c55e; }
.mode-badge.direct { background: rgba(234,179,8,0.15); color: #eab308; }
.header-actions { display: flex; gap: 6px; flex-shrink: 0; }
.header-btn { width: 32px; height: 32px; border-radius: 8px; display: flex; align-items: center; justify-content: center; cursor: pointer; font-size: 16px; transition: all 0.2s; }
.header-btn:hover { background: rgba(255,255,255,0.06); }

/* 对话区 */
.chat-body { flex: 1; overflow-y: auto; padding: 20px; scroll-behavior: smooth; }

/* 欢迎 */
.welcome { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; text-align: center; }
.welcome-logo { font-size: 64px; margin-bottom: 16px; animation: float 3s ease-in-out infinite; }
@keyframes float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
.welcome-title { font-size: 24px; font-weight: 700; color: #f0f0f5; margin: 0 0 8px; background: linear-gradient(135deg, #ef4444, #f97316, #f59e0b); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.welcome-desc { font-size: 13px; color: #6b7280; margin: 0 0 24px; }
.quick-prompts { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; max-width: 500px; }
.prompt-chip { padding: 8px 16px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.02); color: #8b8fa3; font-size: 12px; cursor: pointer; transition: all 0.2s; }
.prompt-chip:hover { border-color: rgba(249,115,22,0.3); color: #f97316; background: rgba(249,115,22,0.06); }

/* 消息 */
.msg-row { display: flex; gap: 10px; margin-bottom: 16px; max-width: 85%; }
.msg-row.user { flex-direction: row-reverse; margin-left: auto; }
.msg-avatar { width: 32px; height: 32px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 16px; flex-shrink: 0; background: rgba(255,255,255,0.04); }
.msg-row.user .msg-avatar { background: rgba(249,115,22,0.15); }
.msg-bubble { max-width: calc(100% - 42px); }
.msg-content { padding: 12px 16px; border-radius: 16px; font-size: 14px; line-height: 1.7; color: #e0e0ea; word-break: break-word; }
.msg-row.assistant .msg-content { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 4px 16px 16px 16px; }
.msg-row.user .msg-content { background: linear-gradient(135deg, rgba(239,68,68,0.2), rgba(249,115,22,0.2)); border: 1px solid rgba(249,115,22,0.15); border-radius: 16px 4px 16px 16px; }
.msg-meta { display: flex; gap: 8px; margin-top: 4px; padding: 0 4px; }
.msg-time { font-size: 10px; color: #4b5563; }
.msg-tokens { font-size: 10px; color: #4b5563; }

/* 代码块 */
:deep(.code-block) { background: rgba(0,0,0,0.4); border-radius: 8px; padding: 12px; margin: 8px 0; overflow-x: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; line-height: 1.5; color: #a5d6ff; }
:deep(.inline-code) { background: rgba(249,115,22,0.1); color: #f97316; padding: 2px 6px; border-radius: 4px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }

/* 打字动画 */
.typing-dots { display: flex; gap: 4px; padding: 4px 0; }
.typing-dots span { width: 6px; height: 6px; border-radius: 50%; background: #6b7280; animation: blink 1.4s infinite; }
.typing-dots span:nth-child(2) { animation-delay: 0.2s; }
.typing-dots span:nth-child(3) { animation-delay: 0.4s; }
@keyframes blink { 0%,80%,100% { opacity: 0.3; } 40% { opacity: 1; } }

/* 输入区 */
.chat-footer { padding: 12px 20px 16px; border-top: 1px solid rgba(255,255,255,0.06); background: rgba(15,17,23,0.95); backdrop-filter: blur(10px); }
.input-wrapper { display: flex; align-items: flex-end; gap: 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; padding: 10px 12px; transition: border-color 0.2s; }
.input-wrapper:focus-within { border-color: rgba(249,115,22,0.4); box-shadow: 0 0 20px rgba(249,115,22,0.06); }
.chat-input { flex: 1; background: none; border: none; outline: none; color: #e0e0ea; font-size: 14px; line-height: 1.5; resize: none; font-family: inherit; max-height: 150px; }
.chat-input::placeholder { color: #4b5563; }
.send-btn { width: 36px; height: 36px; border-radius: 10px; border: none; background: rgba(255,255,255,0.04); color: #4b5563; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; }
.send-btn.active { background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; box-shadow: 0 2px 12px rgba(239,68,68,0.3); }
.send-btn:disabled { cursor: not-allowed; }
.input-hint { display: flex; justify-content: center; gap: 4px; margin-top: 6px; font-size: 10px; color: #3b3f4e; }
</style>

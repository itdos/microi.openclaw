<template>
  <div class="chat-page">
    <!-- 顶部状态栏 -->
    <div class="chat-header">
      <div class="header-left">
        <span class="header-icon">🦞</span>
        <div>
          <div class="header-title">OpenClaw AI</div>
          <div class="header-status">
            <span :class="['status-dot', gatewayOnline ? 'online' : 'offline']"></span>
            <span>{{ gatewayOnline ? `Agent 模式 · ${modelName}` : `直连模式 · ${modelName || '未配置'}` }}</span>
            <span class="mode-badge" :class="gatewayOnline ? 'agent' : 'direct'">{{ gatewayOnline ? '🛠️ 可执行工具' : '💬 纯对话' }}</span>
          </div>
        </div>
      </div>
      <div class="header-actions">
        <el-tooltip content="清空对话" placement="bottom">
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
</template>

<script setup>
import { ref, nextTick, onActivated, onDeactivated, onUnmounted, watch } from 'vue'
import { ElMessage } from 'element-plus'

const messages = ref([])
const inputText = ref('')
const loading = ref(false)
const streamText = ref('')
const gatewayOnline = ref(false)
const modelName = ref('')
const networkInfo = ref({ lanIp: '', wanIp: '', port: '' })
const chatBodyRef = ref(null)
const inputRef = ref(null)
let pollTimer = null

const quickPrompts = [
  '帮我查看 D 盘还剩多少空间',
  '列出当前用户桌面上的文件',
  '帮我查看本机的 IP 地址',
  '用 JavaScript 写一个快速排序'
]

// 简单 Markdown 渲染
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

async function sendMessage() {
  const text = inputText.value.trim()
  if (!text || loading.value) return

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

    // 尝试流式读取
    const contentType = res.headers.get('content-type') || ''
    if (contentType.includes('text/event-stream') || contentType.includes('text/plain')) {
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let fullText = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = decoder.decode(value, { stream: true })
        // 解析 SSE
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
              // 纯文本 chunk
              fullText += data
              streamText.value = fullText
              scrollToBottom()
            }
          } else if (line && !line.startsWith(':')) {
            // 非 SSE 格式，直接追加
            fullText += line
            streamText.value = fullText
            scrollToBottom()
          }
        }
      }

      messages.value.push({ role: 'assistant', content: fullText || '(无响应)', time: nowTime() })
    } else {
      // JSON 响应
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
  }
}

function clearChat() {
  messages.value = []
}

onActivated(() => {
  checkGateway()
  pollTimer = setInterval(checkGateway, 8000)
  inputRef.value?.focus()
})
onDeactivated(() => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null } })
onUnmounted(() => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null } })
</script>

<style scoped>
.chat-page { display: flex; flex-direction: column; height: 100%; background: #0a0a0f; }

/* 顶部 */
.chat-header { display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; border-bottom: 1px solid rgba(255,255,255,0.06); background: rgba(15,17,23,0.95); backdrop-filter: blur(10px); }
.header-left { display: flex; align-items: center; gap: 10px; }
.header-icon { font-size: 28px; }
.header-title { font-size: 15px; font-weight: 700; color: #f0f0f5; }
.header-status { font-size: 11px; color: #6b7280; display: flex; align-items: center; gap: 5px; }
.status-dot { width: 6px; height: 6px; border-radius: 50%; }
.status-dot.online { background: #22c55e; box-shadow: 0 0 6px rgba(34,197,94,0.6); }
.status-dot.offline { background: #ef4444; }
.mode-badge { margin-left: 6px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; }
.mode-badge.agent { background: rgba(34,197,94,0.15); color: #22c55e; }
.mode-badge.direct { background: rgba(234,179,8,0.15); color: #eab308; }
.header-actions { display: flex; gap: 6px; }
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

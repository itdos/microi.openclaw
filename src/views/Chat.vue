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
      <div class="session-search" v-if="!sidebarCollapsed && sessionList.length > 3">
        <input
          v-model="searchQuery"
          class="search-input"
          placeholder="🔍 搜索会话..."
        />
      </div>
      <div class="session-list" v-if="!sidebarCollapsed">
        <div v-if="!filteredSessions.length" class="session-empty">{{ searchQuery ? '无匹配会话' : '暂无历史会话' }}</div>
        <div
          v-for="s in filteredSessions" :key="s.id"
          :class="['session-item', { active: currentSessionId === s.id }]"
          @click="switchSession(s.id)"
        >
          <div class="session-item-main">
            <div class="session-item-icon">{{ platformIcon(s.source) }}</div>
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
          <el-tooltip content="角色预设" placement="bottom">
            <div class="header-btn" @click="showPresets = true">📝</div>
          </el-tooltip>
          <el-tooltip content="对话设置" placement="bottom">
            <div class="header-btn" @click="showSettings = true">🎛️</div>
          </el-tooltip>
          <el-tooltip content="导出对话" placement="bottom">
            <div class="header-btn" @click="exportChat">📥</div>
          </el-tooltip>
          <el-tooltip content="视频生成" placement="bottom">
            <div class="header-btn" @click="openVideoGen">🎬</div>
          </el-tooltip>
          <el-tooltip content="新建对话" placement="bottom">
            <div class="header-btn" @click="createSession">✨</div>
          </el-tooltip>
          <el-tooltip content="清空当前对话" placement="bottom">
            <div class="header-btn" @click="clearChat">🗑️</div>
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
        <div v-for="(msg, i) in messages" :key="i"
          v-memo="[msg.content, msg.role, msg.tokens]"
          :class="['msg-row', msg.role]">
          <div class="msg-avatar">{{ msg.role === 'user' ? '👤' : '🦞' }}</div>
          <div class="msg-bubble">
            <div class="msg-content" v-html="renderMarkdown(msg.content)"></div>
            <div class="msg-meta">
              <span class="msg-time">{{ msg.time }}</span>
              <span v-if="msg.role === 'assistant' && msg.tokens" class="msg-tokens">{{ msg.tokens }} tokens</span>
              <div class="msg-actions" v-if="msg.role === 'assistant'">
                <span class="msg-action-btn" @click="copyMessage(msg.content)" title="复制">📋</span>
                <span class="msg-action-btn" v-if="i === messages.length - 1" @click="regenerateResponse" title="重新生成">🔄</span>
              </div>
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
      <div class="chat-footer" @dragover.prevent="onDragOver" @dragenter.prevent="onDragEnter" @dragleave.prevent="onDragLeave" @drop.prevent="onDrop">
        <!-- 拖拽蒙层 -->
        <div v-if="isDragging" class="drag-overlay">
          <div class="drag-overlay-inner">
            <span class="drag-icon">📂</span>
            <span>松开鼠标，添加文件</span>
          </div>
        </div>
        <!-- 附件文件列表 -->
        <div v-if="attachedFiles.length" class="attached-files">
          <div v-for="(f, i) in attachedFiles" :key="i" class="file-chip" :title="f.path">
            <span class="file-chip-icon">{{ getFileIcon(f.name) }}</span>
            <span class="file-chip-name">{{ f.name }}</span>
            <span class="file-chip-size">{{ f.sizeText }}</span>
            <span class="file-chip-remove" @click="removeAttachedFile(i)">×</span>
          </div>
        </div>
        <div class="input-wrapper">
          <button class="attach-btn" @click="triggerFilePick" title="添加文件（文件路径将发送给 AI）" :disabled="loading">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.49"/></svg>
          </button>
          <input ref="fileInputRef" type="file" multiple style="display:none" @change="onFilePicked" />
          <textarea
            ref="inputRef"
            v-model="inputText"
            class="chat-input"
            :placeholder="gatewayOnline ? '输入消息，可拖拽或点击 📎 添加文件... (Enter 发送)' : '输入消息，可拖拽或点击 📎 添加文件... (Enter 发送)'"
            :disabled="loading"
            @keydown="handleKeydown"
            rows="1"
          ></textarea>
          <button v-if="loading" class="stop-btn" @click="stopGeneration" title="停止生成">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
          </button>
          <button v-else class="send-btn" :class="{ active: inputText.trim() || attachedFiles.length }" @click="sendMessage" :disabled="!inputText.trim() && !attachedFiles.length">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
          </button>
        </div>
        <div class="input-hint">
          <span>{{ gatewayOnline ? '🛠️ Agent 模式' : '💬 直连模式' }} · {{ modelName || '未配置模型' }}</span>
          <span v-if="networkInfo.lanIp"> · {{ networkInfo.lanIp }}:{{ networkInfo.port }}</span>
          <span class="hint-separator">·</span>
          <span class="hint-attach" @click="triggerFilePick">📎 添加文件</span>
        </div>
      </div>
    </div>

    <!-- 对话设置抽屉 -->
    <el-drawer v-model="showSettings" title="对话设置" direction="rtl" size="360px" :append-to-body="true" class="settings-drawer">
      <div class="settings-section">
        <div class="settings-label">🔧 系统提示词 (System Prompt)</div>
        <div class="settings-hint">设定 AI 的角色和行为方式，对当前会话生效</div>
        <textarea
          v-model="systemPrompt"
          class="settings-textarea"
          placeholder="例如：你是一位资深的 Python 专家，请用简洁专业的方式回答问题..."
          rows="6"
          @blur="saveCurrentSession"
        ></textarea>
      </div>
      <div class="settings-section">
        <div class="settings-label">🌡️ Temperature <span class="settings-val">{{ chatTemperature.toFixed(1) }}</span></div>
        <div class="settings-hint">值越高回答越有创意，越低越精确稳定</div>
        <el-slider v-model="chatTemperature" :min="0" :max="2" :step="0.1" :show-tooltip="false" />
      </div>
      <div class="settings-section">
        <div class="settings-label">📏 Max Tokens <span class="settings-val">{{ chatMaxTokens || '默认' }}</span></div>
        <div class="settings-hint">AI 单次回复的最大长度，0 为使用模型默认值</div>
        <el-slider v-model="chatMaxTokens" :min="0" :max="16384" :step="256" :show-tooltip="false" />
      </div>
    </el-drawer>

    <!-- 角色预设对话框 -->
    <el-dialog v-model="showPresets" title="📝 角色预设" width="520px" :append-to-body="true" class="presets-dialog">
      <div class="preset-grid">
        <div v-for="p in presetList" :key="p.name" class="preset-card" @click="applyPreset(p)">
          <div class="preset-icon">{{ p.icon }}</div>
          <div class="preset-info">
            <div class="preset-name">{{ p.name }}</div>
            <div class="preset-desc">{{ p.desc }}</div>
          </div>
        </div>
      </div>
    </el-dialog>

    <!-- 视频生成对话框 -->
    <el-dialog v-model="showVideoGen" title="🎬 AI 视频生成" width="520px" :append-to-body="true" class="video-gen-dialog" :close-on-click-modal="!videoGenerating">
      <div class="video-gen-form">
        <div class="settings-section">
          <div class="settings-label">🎯 视频描述</div>
          <div class="settings-hint">详细描述你想生成的视频内容，支持镜头语言（如：特写、远景、推拉等）</div>
          <textarea
            class="settings-textarea"
            v-model="videoPrompt"
            rows="4"
            maxlength="2000"
            placeholder="例：一只橘色小猫在阳光下的草地上追逐蝴蝶，镜头缓慢推进，背景是蓝天白云"
            :disabled="videoGenerating"
          ></textarea>
          <div class="video-char-count">{{ videoPrompt.length }} / 2000</div>
        </div>
        <div class="settings-section">
          <div class="settings-label">🤖 Provider</div>
          <div class="video-select-row">
            <select class="video-select" v-model="videoProvider" :disabled="videoGenerating" @change="onVideoProviderChange">
              <option v-for="p in videoProviders" :key="p.id" :value="p.id">
                {{ p.name }}{{ p.configured ? '' : '（未配置 Key）' }}
              </option>
            </select>
          </div>
        </div>
        <div class="settings-section">
          <div class="settings-label">🎞️ 模型</div>
          <div class="video-select-row">
            <select class="video-select" v-model="videoModel" :disabled="videoGenerating">
              <option v-for="m in currentVideoModels" :key="m.id" :value="m.id">{{ m.name }} - {{ m.desc }}</option>
            </select>
          </div>
        </div>
        <!-- 生成进度 -->
        <div v-if="videoGenerating" class="video-progress">
          <div class="video-progress-bar">
            <div class="video-progress-fill"></div>
          </div>
          <div class="video-progress-text">{{ videoStatusText }}</div>
        </div>
      </div>
      <template #footer>
        <div class="video-gen-footer">
          <button class="video-gen-cancel" @click="showVideoGen = false" :disabled="videoGenerating">取消</button>
          <button class="video-gen-submit" @click="generateVideo" :disabled="videoGenerating || !videoPrompt.trim()">
            {{ videoGenerating ? '生成中...' : '🎬 开始生成' }}
          </button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, nextTick, onActivated, onDeactivated, onUnmounted, watch } from 'vue'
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
let abortController = null

// ─── 会话管理 ───
const sessionList = ref([])
const currentSessionId = ref('')
const currentSession = ref(null)
const sessionCache = new Map() // 已加载会话的消息缓存（避免重复请求）
const MAX_SESSION_CACHE = 30 // 最多缓存 30 个会话，避免内存无限增长
const sidebarCollapsed = ref(false)
const editingSessionId = ref('')
const editingTitle = ref('')
const searchQuery = ref('')

// 搜索过滤
const filteredSessions = computed(() => {
  if (!searchQuery.value.trim()) return sessionList.value
  const q = searchQuery.value.toLowerCase()
  return sessionList.value.filter(s => (s.title || '').toLowerCase().includes(q))
})

// ─── 对话设置 ───
const showSettings = ref(false)
const showPresets = ref(false)
const systemPrompt = ref('')
const chatTemperature = ref(0.7)
const chatMaxTokens = ref(0)

// ─── 额度 ───
const quotaInfo = ref(null)

// ─── 文件附件 ───
const attachedFiles = ref([])
const fileInputRef = ref(null)
const isDragging = ref(false)
let dragCounter = 0

// ─── 视频生成 ───
const showVideoGen = ref(false)
const videoPrompt = ref('')
const videoProvider = ref('minimaxi')
const videoModel = ref('video-01')
const videoProviders = ref([])
const videoGenerating = ref(false)
const videoStatusText = ref('')
let videoPollingTimer = null

const currentVideoModels = computed(() => {
  const prov = videoProviders.value.find(p => p.id === videoProvider.value)
  return prov ? prov.models : []
})

const presetList = [
  { icon: '💻', name: '编程专家', desc: '资深全栈开发工程师，提供代码和架构建议', prompt: '你是一位资深全栈开发工程师，精通 JavaScript/TypeScript、Python、Java、Go 等主流语言及其生态。请提供高质量、可维护、安全的代码方案，必要时给出架构建议和最佳实践。回答简洁专业。' },
  { icon: '🌐', name: '英语翻译', desc: '专业中英互译，保持原文风格和语气', prompt: '你是一位专业的中英文翻译官。用户输入中文时翻译为地道的英文，输入英文时翻译为通顺的中文。保持原文的语气和风格，专业术语准确。如果原文有错误请在翻译后简要指出。' },
  { icon: '✍️', name: '写作助手', desc: '帮你润色、改写、创作各类文案', prompt: '你是一位优秀的写作助手，擅长各类文案的润色、改写和创作。包括但不限于：文章、邮件、产品文案、社交媒体内容等。请根据用户需求提供高质量的文案，注意措辞准确、逻辑清晰、语言流畅。' },
  { icon: '📊', name: '数据分析师', desc: '帮你分析数据、制作图表、写 SQL', prompt: '你是一位资深数据分析师，精通 SQL、Python (pandas/numpy)、数据可视化 (ECharts/matplotlib) 和统计分析方法。请帮助用户进行数据分析、编写查询、解读数据并给出可执行的业务建议。' },
  { icon: '🎓', name: '学习导师', desc: '用通俗易懂的方式讲解复杂概念', prompt: '你是一位耐心的学习导师，擅长用简单易懂的方式讲解复杂概念。请使用类比、示例和分步骤讲解来帮助用户理解。根据用户的理解程度调整讲解深度，必要时提供练习题巩固学习。' },
  { icon: '📋', name: '产品经理', desc: '帮你写需求文档、分析用户需求', prompt: '你是一位经验丰富的产品经理，精通需求分析、产品设计、用户体验和项目管理。请帮助用户梳理需求、编写 PRD、分析竞品、制定路线图。回答时注重逻辑性和可执行性。' },
  { icon: '🤖', name: 'AI 问答', desc: '通用 AI 助手，知识面广，有问必答', prompt: '你是一个知识渊博、乐于助人的 AI 助手。请准确、全面地回答用户的问题。如果不确定答案，请诚实说明，不要编造。回答应该简洁但完整。' },
  { icon: '🔍', name: 'Code Review', desc: '审查代码质量、安全性和性能', prompt: '你是一位严格的 Code Reviewer，具备丰富的软件工程经验。请从以下维度审查用户提交的代码：1) 正确性和逻辑 2) 安全性（OWASP Top 10） 3) 性能 4) 可读性和可维护性 5) 最佳实践。对每个问题给出具体改进建议和示例代码。' },
]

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
      systemPrompt.value = ''
    }
  } catch (e) { ElMessage.error('创建会话失败: ' + e.message) }
}

async function switchSession(id) {
  if (id === currentSessionId.value) return
  // 先捕获当前会话的快照，再切换 —— 避免异步保存时引用已被替换的响应式数据
  const prevId = currentSessionId.value
  const prevSession = currentSession.value
  const prevMessages = messages.value
  if (prevId && prevSession) {
    saveSessionSnapshot(prevId, prevSession, prevMessages)
  }
  // 命中缓存时直接渲染，无需等待网络
  if (sessionCache.has(id)) {
    const cached = sessionCache.get(id)
    currentSessionId.value = cached.session.id
    currentSession.value = cached.session
    messages.value = cached.messages
    systemPrompt.value = cached.session.systemPrompt || ''
    scrollToBottom()
    return
  }
  try {
    const res = await fetch('/api/chat-history/sessions/' + id)
    const data = await res.json()
    if (data.success) {
      currentSessionId.value = data.session.id
      currentSession.value = data.session
      messages.value = data.session.messages || []
      systemPrompt.value = data.session.systemPrompt || ''
      sessionCache.set(id, { session: data.session, messages: messages.value })
      // LRU 淘汰：超出限制时删除最早的缓存
      if (sessionCache.size > MAX_SESSION_CACHE) {
        const firstKey = sessionCache.keys().next().value
        sessionCache.delete(firstKey)
      }
      scrollToBottom()
    }
  } catch { /* ignore */ }
}

async function saveCurrentSession() {
  if (!currentSessionId.value || !currentSession.value) return
  saveSessionSnapshot(currentSessionId.value, currentSession.value, messages.value)
}

/**
 * 保存会话快照（用当时捕获的值，不读响应式 ref）
 * 解决快速切换会话时异步保存读到已替换后的数据导致标题覆盖
 */
async function saveSessionSnapshot(sessionId, session, msgs) {
  if (!sessionId || !session) return
  // 自动生成标题：取第一条用户消息的前 25 字
  let title = session.title
  if (title === '新对话' && msgs.length > 0) {
    const firstUser = msgs.find(m => m.role === 'user')
    if (firstUser) title = firstUser.content.slice(0, 25) + (firstUser.content.length > 25 ? '…' : '')
  }
  try {
    await fetch('/api/chat-history/sessions/' + sessionId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, messages: msgs, model: modelName.value, systemPrompt: session.systemPrompt || '' })
    })
    // 只更新对应 id 的列表项（不影响当前已切换到的会话）
    const item = sessionList.value.find(s => s.id === sessionId)
    if (item) {
      item.title = title
      item.messageCount = msgs.length
      item.updatedAt = new Date().toISOString()
    }
    // 同步更新缓存中的快照
    if (sessionCache.has(sessionId)) {
      sessionCache.set(sessionId, { session: { ...session, title }, messages: msgs })
    }
  } catch { /* ignore */ }
}

/** 防抖保存：发完消息后延迟 1 秒保存，同时更新缓存 */
function debounceSave() {
  if (saveTimer) clearTimeout(saveTimer)
  // 立即捕获快照，避免延迟执行时 ref 已被切换
  const snapId = currentSessionId.value
  const snapSession = currentSession.value
  const snapMsgs = messages.value
  saveTimer = setTimeout(() => {
    if (!snapId || !snapSession) return
    // 更新缓存中的消息（避免下次切回来使用旧数据）
    sessionCache.set(snapId, { session: snapSession, messages: snapMsgs })
    saveSessionSnapshot(snapId, snapSession, snapMsgs)
  }, 1000)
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
    sessionCache.delete(id)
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
    sessionCache.clear()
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

/** 根据平台来源返回图标 */
function platformIcon(source) {
  const icons = { feishu: '🐦', wecom: '🏢', dingtalk: '🔔', qq: '🐧' }
  return icons[source] || '💬'
}

// ─── 预设 & 导出 ───
function applyPreset(preset) {
  systemPrompt.value = preset.prompt
  showPresets.value = false
  ElMessage.success(`已应用「${preset.name}」预设`)
  debounceSave()
}

async function exportChat() {
  if (!currentSessionId.value) return ElMessage.warning('请先选择或创建一个会话')
  if (!messages.value.length) return ElMessage.warning('当前对话为空')
  try {
    const res = await fetch('/api/chat-history/sessions/' + currentSessionId.value + '/export')
    if (!res.ok) throw new Error('导出失败')
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = (currentSession.value?.title || 'chat') + '.md'
    a.click()
    URL.revokeObjectURL(url)
    ElMessage.success('对话已导出为 Markdown')
  } catch (e) { ElMessage.error('导出失败: ' + e.message) }
}

// ─── 原有逻辑 ───
function renderMarkdown(text) {
  if (!text) return ''
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const langLabel = lang ? `<span class="code-lang">${lang}</span>` : ''
      return `<pre class="code-block">${langLabel}<button class="code-copy-btn" onclick="(function(btn){var code=btn.parentElement.querySelector('code');navigator.clipboard.writeText(code.textContent).then(function(){btn.textContent='✅';setTimeout(function(){btn.textContent='📋'},1500)});})(this)">📋</button><code>${code}</code></pre>`
    })
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // 视频链接渲染为播放器
    .replace(/(https?:\/\/[^\s&lt;]+?\.(?:mp4|webm|mov)(?:\?[^\s&lt;]*)?)/gi, (url) => {
      const safeUrl = url.replace(/&amp;/g, '&')
      return `<div class="video-player-wrapper"><video class="video-player" controls preload="metadata" src="${safeUrl}"></video><a class="video-download-link" href="${safeUrl}" target="_blank" rel="noopener">⬇️ 下载视频</a></div>`
    })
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

async function loadQuota() {
  const token = localStorage.getItem('openclaw_token')
  if (!token) { quotaInfo.value = null; return }
  try {
    const res = await fetch('/api/auth/quota', { headers: { 'x-token': token } })
    const data = await res.json()
    if (data.success) quotaInfo.value = data.quota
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

// ─── 文件上传 ───
function triggerFilePick() {
  fileInputRef.value?.click()
}

function onFilePicked(e) {
  const files = e.target.files
  if (!files || !files.length) return
  addFiles(files)
  // 重置 input，允许再次选择同一文件
  e.target.value = ''
}

async function addFiles(fileList) {
  for (const file of fileList) {
    // Electron 中 File 对象可能有 path 属性（完整本地路径）
    let filePath = file.path || ''
    // 检查 path 是否是真正的绝对路径（不只是文件名）
    const isAbsolutePath = filePath && (filePath.includes('/') || filePath.includes('\\'))

    if (!isAbsolutePath) {
      // http 模式下 File.path 不可用，上传到服务端获取绝对路径
      filePath = await uploadFileForPath(file)
    }

    if (!filePath) filePath = file.name // 最终兜底

    // 避免重复添加
    if (attachedFiles.value.some(f => f.path === filePath)) continue
    attachedFiles.value.push({
      name: file.name,
      path: filePath,
      size: file.size,
      sizeText: formatFileSize(file.size),
      type: file.type
    })
  }
}

/** 上传文件到服务端临时目录，获取绝对路径（流式传输，不限大小） */
async function uploadFileForPath(file) {
  try {
    const res = await fetch('/api/file/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Filename': encodeURIComponent(file.name)
      },
      body: file
    })
    const data = await res.json()
    return data.success ? data.filePath : ''
  } catch {
    return ''
  }
}

function removeAttachedFile(idx) {
  attachedFiles.value.splice(idx, 1)
}

function onDragOver(e) {
  // dragover 只用于 prevent default，不设 isDragging
}

function onDragEnter(e) {
  dragCounter++
  isDragging.value = true
}

function onDragLeave(e) {
  dragCounter--
  if (dragCounter <= 0) {
    dragCounter = 0
    isDragging.value = false
  }
}

function onDrop(e) {
  dragCounter = 0
  isDragging.value = false
  const files = e.dataTransfer?.files
  if (files && files.length) addFiles(files)
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function getFileIcon(name) {
  const ext = (name || '').split('.').pop()?.toLowerCase()
  const iconMap = {
    js: '📜', ts: '📜', vue: '💚', py: '🐍', java: '☕', cs: '🔷',
    json: '📋', xml: '📋', yaml: '📋', yml: '📋', toml: '📋',
    md: '📝', txt: '📄', log: '📄', csv: '📊',
    html: '🌐', css: '🎨', scss: '🎨', less: '🎨',
    png: '🖼️', jpg: '🖼️', jpeg: '🖼️', gif: '🖼️', svg: '🖼️', webp: '🖼️',
    mp4: '🎬', webm: '🎬', mov: '🎬', mp3: '🎵', wav: '🎵',
    pdf: '📕', doc: '📘', docx: '📘', xls: '📗', xlsx: '📗', ppt: '📙',
    zip: '📦', rar: '📦', '7z': '📦', tar: '📦', gz: '📦',
    sql: '🗃️', sh: '⚙️', bat: '⚙️', ps1: '⚙️',
    go: '🔵', rs: '🦀', rb: '💎', php: '🐘', swift: '🍎', kt: '🟣'
  }
  return iconMap[ext] || '📄'
}

/** 构建包含文件上下文的消息 */
async function buildMessageWithFiles(text) {
  if (!attachedFiles.value.length) return text

  const filePaths = attachedFiles.value.map(f => f.path)
  const fileNames = attachedFiles.value.map(f => `${f.name} (${f.sizeText})`)

  if (gatewayOnline.value) {
    // Agent 模式：告诉 AI 文件的完整本地路径，AI 可以用工具自己读取
    let fileContext = '📎 用户上传了以下文件，文件在本地磁盘上的完整路径如下：\n'
    for (const f of attachedFiles.value) {
      fileContext += `- 文件路径: ${f.path} (文件名: ${f.name}, 大小: ${f.sizeText})\n`
    }
    fileContext += '\n请使用上述完整路径读取文件内容，然后回答以下问题：\n\n'
    return fileContext + text
  } else {
    // 直连模式：通过服务端读取文件内容，注入到消息中
    let fileContext = '📎 以下是用户附加的文件内容：\n\n'
    for (const f of attachedFiles.value) {
      try {
        const res = await fetch('/api/file/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filePath: f.path })
        })
        const data = await res.json()
        if (data.success && data.file) {
          if (data.file.isText && data.file.content) {
            fileContext += `--- 文件: ${data.file.path} (${f.sizeText}) ---\n`
            fileContext += data.file.content
            fileContext += `\n--- 文件结束 ---\n\n`
          } else {
            fileContext += `--- 文件: ${data.file.path} ---\n[${data.file.summary}]\n\n`
          }
        } else {
          fileContext += `--- 文件: ${f.path} ---\n[读取失败: ${data.message || '未知错误'}]\n\n`
        }
      } catch (e) {
        fileContext += `--- 文件: ${f.path} ---\n[读取失败: ${e.message}]\n\n`
      }
    }
    fileContext += '请根据上述文件内容回答以下问题：\n\n'
    return fileContext + text
  }
}

async function ensureSession() {
  if (currentSessionId.value) return
  await createSession()
}

async function sendMessage() {
  const text = inputText.value.trim()
  if (!text && !attachedFiles.value.length) return
  if (loading.value) return

  await ensureSession()

  // 构建显示给用户的消息（显示文件名 + 完整路径）
  let displayText = text
  if (attachedFiles.value.length) {
    const fileLabels = attachedFiles.value.map(f => `📎 ${f.name} (${f.path})`).join('\n')
    displayText = fileLabels + (text ? '\n\n' + text : '')
  }
  messages.value.push({ role: 'user', content: displayText, time: nowTime() })

  // 构建发送给 AI 的实际消息（包含文件路径或内容）
  const actualMessage = await buildMessageWithFiles(text || '请分析这些文件')
  const currentFiles = [...attachedFiles.value]
  inputText.value = ''
  attachedFiles.value = []
  autoResize()
  scrollToBottom()

  loading.value = true
  streamText.value = ''
  abortController = new AbortController()

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: abortController.signal,
      body: JSON.stringify({
        message: actualMessage,
        history: messages.value.slice(-20).map(m => ({ role: m.role, content: m.content })),
        systemPrompt: systemPrompt.value || undefined,
        temperature: chatTemperature.value !== 0.7 ? chatTemperature.value : undefined,
        maxTokens: chatMaxTokens.value || undefined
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
    if (e.name === 'AbortError') {
      // 用户主动停止生成
      if (streamText.value) {
        messages.value.push({ role: 'assistant', content: streamText.value + '\n\n*(已停止生成)*', time: nowTime() })
      }
    } else {
      messages.value.push({ role: 'assistant', content: `❌ 请求失败：${e.message}\n\n请检查：\n1. Gateway 是否已启动\n2. 配置中的 API Key 是否正确\n3. 模型是否可用`, time: nowTime() })
    }
  } finally {
    loading.value = false
    streamText.value = ''
    abortController = null
    scrollToBottom()
    debounceSave()
  }
}

function clearChat() {
  messages.value = []
  if (currentSessionId.value) debounceSave()
}

/** 停止生成 */
function stopGeneration() {
  if (abortController) abortController.abort()
}

/** 复制消息内容 */
function copyMessage(content) {
  navigator.clipboard.writeText(content).then(() => {
    ElMessage.success('已复制')
  }).catch(() => {
    ElMessage.error('复制失败')
  })
}

/** 重新生成最后一条回复 */
async function regenerateResponse() {
  if (loading.value || messages.value.length < 2) return
  // 删除最后一条 assistant 消息
  const lastMsg = messages.value[messages.value.length - 1]
  if (lastMsg.role !== 'assistant') return
  messages.value.pop()
  // 找到最后一条 user 消息重新发送
  const lastUser = [...messages.value].reverse().find(m => m.role === 'user')
  if (!lastUser) return
  inputText.value = lastUser.content
  // 删除对应的 user 消息
  const idx = messages.value.lastIndexOf(lastUser)
  if (idx >= 0) messages.value.splice(idx, 1)
  await sendMessage()
}

// ─── 视频生成 ───
async function loadVideoProviders() {
  try {
    const res = await fetch('/api/video/providers')
    const data = await res.json()
    if (data.success) {
      videoProviders.value = data.providers
      if (data.providers.length) {
        videoProvider.value = data.providers[0].id
        videoModel.value = data.providers[0].defaultModel
      }
    }
  } catch { /* ignore */ }
}

function onVideoProviderChange() {
  const prov = videoProviders.value.find(p => p.id === videoProvider.value)
  if (prov) videoModel.value = prov.defaultModel
}

function openVideoGen() {
  if (!videoProviders.value.length) loadVideoProviders()
  showVideoGen.value = true
}

async function generateVideo() {
  if (!videoPrompt.value.trim() || videoGenerating.value) return

  const prov = videoProviders.value.find(p => p.id === videoProvider.value)
  if (prov && !prov.configured) {
    return ElMessage.warning(`请先在「配置编辑」中设置 ${prov.name} 的 API Key`)
  }

  videoGenerating.value = true
  videoStatusText.value = '正在提交视频生成任务...'

  try {
    await ensureSession()
    const prompt = videoPrompt.value.trim()
    messages.value.push({ role: 'user', content: `🎬 **视频生成请求**\n\n${prompt}\n\n> 模型: ${videoModel.value}`, time: nowTime() })
    scrollToBottom()

    const res = await fetch('/api/video/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        provider: videoProvider.value,
        model: videoModel.value
      })
    })
    const data = await res.json()

    if (!data.success) {
      throw new Error(data.message || '提交失败')
    }

    videoStatusText.value = '视频生成中，请耐心等待（通常需要 1~5 分钟）...'
    showVideoGen.value = false
    messages.value.push({ role: 'assistant', content: '🎬 视频生成任务已提交，正在处理中...', time: nowTime() })
    scrollToBottom()

    // 开始轮询
    pollVideoStatus(data.taskId, videoProvider.value, messages.value.length - 1)
  } catch (e) {
    messages.value.push({ role: 'assistant', content: `❌ 视频生成失败：${e.message}`, time: nowTime() })
    scrollToBottom()
  } finally {
    videoGenerating.value = false
    videoStatusText.value = ''
    videoPrompt.value = ''
    debounceSave()
  }
}

function pollVideoStatus(taskId, provider, msgIndex) {
  let elapsed = 0
  const maxWait = 600000 // 10分钟超时
  const interval = 5000  // 每5秒轮询

  videoPollingTimer = setInterval(async () => {
    elapsed += interval
    if (elapsed > maxWait) {
      clearInterval(videoPollingTimer)
      videoPollingTimer = null
      if (messages.value[msgIndex]) {
        messages.value[msgIndex].content = '⏰ 视频生成超时，请稍后在 MiniMax 平台查看结果'
      }
      debounceSave()
      return
    }

    try {
      const res = await fetch(`/api/video/status/${encodeURIComponent(taskId)}?provider=${encodeURIComponent(provider)}`)
      const data = await res.json()

      if (data.status === 'Success' && data.videoUrl) {
        clearInterval(videoPollingTimer)
        videoPollingTimer = null
        if (messages.value[msgIndex]) {
          messages.value[msgIndex].content = `🎬 **视频生成完成！**\n\n${data.videoUrl}`
        }
        scrollToBottom()
        debounceSave()
      } else if (data.status === 'Fail') {
        clearInterval(videoPollingTimer)
        videoPollingTimer = null
        if (messages.value[msgIndex]) {
          messages.value[msgIndex].content = `❌ 视频生成失败：${data.error || '未知错误'}`
        }
        debounceSave()
      } else {
        // 仍在处理中，更新状态
        if (messages.value[msgIndex]) {
          const dots = '.'.repeat((elapsed / interval) % 4 + 1)
          messages.value[msgIndex].content = `🎬 视频生成中${dots}（已等待 ${Math.round(elapsed / 1000)} 秒）`
        }
        scrollToBottom()
      }
    } catch { /* retry next interval */ }
  }, interval)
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
  // 加载额度
  loadQuota()
})
onDeactivated(() => {
  saveCurrentSession()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
})
onUnmounted(() => {
  saveCurrentSession()
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  if (videoPollingTimer) { clearInterval(videoPollingTimer); videoPollingTimer = null }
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
.quota-badge { width: auto !important; padding: 4px 10px; gap: 4px; background: rgba(249,115,22,0.1); border: 1px solid rgba(249,115,22,0.2); }
.quota-badge:hover { background: rgba(249,115,22,0.15); }
.quota-text { font-size: 14px; font-weight: 700; color: #f97316; }
.quota-label { font-size: 10px; color: #f97316; opacity: 0.7; }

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

/* 代码块 - 见底部增强样式 */
:deep(.inline-code) { background: rgba(249,115,22,0.1); color: #f97316; padding: 2px 6px; border-radius: 4px; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; }

/* 打字动画 */
.typing-dots { display: flex; gap: 4px; padding: 4px 0; }
.typing-dots span { width: 6px; height: 6px; border-radius: 50%; background: #6b7280; animation: blink 1.4s infinite; }
.typing-dots span:nth-child(2) { animation-delay: 0.2s; }
.typing-dots span:nth-child(3) { animation-delay: 0.4s; }
@keyframes blink { 0%,80%,100% { opacity: 0.3; } 40% { opacity: 1; } }

/* 输入区 */
.chat-footer { padding: 12px 20px 16px; border-top: 1px solid rgba(255,255,255,0.06); background: rgba(15,17,23,0.95); backdrop-filter: blur(10px); position: relative; }
.input-wrapper { display: flex; align-items: flex-end; gap: 10px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; padding: 10px 12px; transition: border-color 0.2s; }
.input-wrapper:focus-within { border-color: rgba(249,115,22,0.4); box-shadow: 0 0 20px rgba(249,115,22,0.06); }
.chat-input { flex: 1; background: none; border: none; outline: none; color: #e0e0ea; font-size: 14px; line-height: 1.5; resize: none; font-family: inherit; max-height: 150px; min-height: 36px; display: flex; align-items: center; padding-top: 8px; }
.chat-input::placeholder { color: #4b5563; line-height: 20px; }
.attach-btn { width: 36px; height: 36px; border-radius: 10px; border: none; background: rgba(255,255,255,0.04); color: #6b7280; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; }
.attach-btn:hover { background: rgba(249,115,22,0.1); color: #f97316; }
.attach-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.send-btn { width: 36px; height: 36px; border-radius: 10px; border: none; background: rgba(255,255,255,0.04); color: #4b5563; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; }
.send-btn.active { background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; box-shadow: 0 2px 12px rgba(239,68,68,0.3); }
.send-btn:disabled { cursor: not-allowed; }
.input-hint { display: flex; justify-content: center; gap: 4px; margin-top: 6px; font-size: 10px; color: #3b3f4e; }
.hint-separator { color: #3b3f4e; }
.hint-attach { cursor: pointer; transition: color 0.2s; }
.hint-attach:hover { color: #f97316; }

/* 附件文件列表 */
.attached-files { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.file-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 8px; background: rgba(249,115,22,0.08); border: 1px solid rgba(249,115,22,0.15); font-size: 12px; color: #e0d0c0; max-width: 280px; animation: chip-in 0.2s ease; }
@keyframes chip-in { from { opacity: 0; transform: scale(0.9); } to { opacity: 1; transform: scale(1); } }
.file-chip-icon { font-size: 14px; flex-shrink: 0; }
.file-chip-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 160px; color: #f0e0d0; }
.file-chip-size { color: #8b7b6b; font-size: 10px; flex-shrink: 0; }
.file-chip-remove { cursor: pointer; font-size: 14px; color: #8b7b6b; margin-left: 2px; width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; border-radius: 50%; transition: all 0.2s; flex-shrink: 0; }
.file-chip-remove:hover { background: rgba(239,68,68,0.2); color: #ef4444; }

/* 拖拽蒙层 */
.drag-overlay { position: absolute; inset: 0; z-index: 10; background: rgba(10,10,15,0.9); border: 2px dashed rgba(249,115,22,0.5); border-radius: 16px; display: flex; align-items: center; justify-content: center; }
.drag-overlay-inner { display: flex; flex-direction: column; align-items: center; gap: 8px; color: #f97316; font-size: 14px; font-weight: 500; }
.drag-icon { font-size: 32px; }

/* ─── 对话设置抽屉 ─── */
.settings-section { margin-bottom: 24px; }
.settings-label { font-size: 14px; font-weight: 600; color: #e0e0ea; margin-bottom: 4px; display: flex; align-items: center; gap: 6px; }
.settings-val { font-size: 12px; font-weight: 400; color: #f97316; margin-left: auto; }
.settings-hint { font-size: 11px; color: #6b7280; margin-bottom: 10px; }
.settings-textarea { width: 100%; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; color: #e0e0ea; font-size: 13px; line-height: 1.6; padding: 10px 12px; resize: vertical; font-family: inherit; outline: none; box-sizing: border-box; }
.settings-textarea:focus { border-color: rgba(249,115,22,0.4); }
.settings-textarea::placeholder { color: #4b5563; }

/* ─── 角色预设 ─── */
.preset-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.preset-card { display: flex; align-items: flex-start; gap: 10px; padding: 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.06); background: rgba(255,255,255,0.02); cursor: pointer; transition: all 0.2s; }
.preset-card:hover { border-color: rgba(249,115,22,0.3); background: rgba(249,115,22,0.04); transform: translateY(-1px); }
.preset-icon { font-size: 24px; flex-shrink: 0; }
.preset-info { min-width: 0; }
.preset-name { font-size: 13px; font-weight: 600; color: #e0e0ea; margin-bottom: 3px; }
.preset-desc { font-size: 11px; color: #6b7280; line-height: 1.4; }

/* ─── 搜索框 ─── */
.session-search { padding: 4px 8px 6px; }
.search-input { width: 100%; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; color: #d0d4e0; font-size: 12px; padding: 6px 10px; outline: none; box-sizing: border-box; }
.search-input:focus { border-color: rgba(249,115,22,0.3); }
.search-input::placeholder { color: #4b5563; }

/* ─── 消息操作按钮 ─── */
.msg-actions { display: inline-flex; gap: 2px; margin-left: auto; opacity: 0; transition: opacity 0.2s; }
.msg-row:hover .msg-actions { opacity: 1; }
.msg-action-btn { cursor: pointer; font-size: 12px; padding: 2px 4px; border-radius: 4px; transition: all 0.2s; }
.msg-action-btn:hover { background: rgba(255,255,255,0.08); }

/* ─── 停止按钮 ─── */
.stop-btn { width: 36px; height: 36px; border-radius: 10px; border: none; background: rgba(239,68,68,0.2); color: #ef4444; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0; animation: pulse-stop 1.5s infinite; }
.stop-btn:hover { background: rgba(239,68,68,0.35); }
@keyframes pulse-stop { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.3); } 50% { box-shadow: 0 0 0 6px rgba(239,68,68,0); } }

/* ─── 代码块增强 ─── */
:deep(.code-block) { background: rgba(0,0,0,0.4); border-radius: 8px; padding: 12px; margin: 8px 0; overflow-x: auto; font-family: 'Fira Code', 'Consolas', monospace; font-size: 12px; line-height: 1.5; color: #a5d6ff; position: relative; }
:deep(.code-lang) { position: absolute; top: 4px; left: 12px; font-size: 10px; color: #6b7280; font-family: inherit; text-transform: uppercase; letter-spacing: 0.5px; }
:deep(.code-copy-btn) { position: absolute; top: 4px; right: 8px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); border-radius: 4px; color: #8b8fa3; cursor: pointer; font-size: 12px; padding: 2px 6px; transition: all 0.2s; line-height: 1; }
:deep(.code-copy-btn:hover) { background: rgba(255,255,255,0.12); color: #f0f0f5; }

/* ─── 视频播放器（聊天内联） ─── */
:deep(.video-player-wrapper) { margin: 10px 0; display: flex; flex-direction: column; gap: 6px; }
:deep(.video-player) { max-width: 100%; max-height: 360px; border-radius: 10px; background: #000; }
:deep(.video-download-link) { font-size: 12px; color: #8b8fa3; text-decoration: none; transition: color 0.2s; }
:deep(.video-download-link:hover) { color: #f97316; }

/* ─── 视频生成对话框 ─── */
.video-gen-form .settings-section { margin-bottom: 18px; }
.video-char-count { text-align: right; font-size: 11px; color: #4b5563; margin-top: 4px; }
.video-select-row { display: flex; gap: 8px; }
.video-select { flex: 1; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; color: #e0e0ea; font-size: 13px; padding: 8px 10px; outline: none; appearance: auto; }
.video-select:focus { border-color: rgba(249,115,22,0.4); }
.video-select option { background: #1a1a2e; color: #e0e0ea; }

.video-progress { margin-top: 12px; }
.video-progress-bar { height: 4px; background: rgba(255,255,255,0.06); border-radius: 2px; overflow: hidden; }
.video-progress-fill { width: 100%; height: 100%; background: linear-gradient(90deg, #ef4444, #f97316, #f59e0b); animation: video-loading 2s ease-in-out infinite; transform-origin: left; }
@keyframes video-loading { 0% { transform: scaleX(0); } 50% { transform: scaleX(0.7); } 100% { transform: scaleX(0); } }
.video-progress-text { font-size: 12px; color: #8b8fa3; margin-top: 6px; text-align: center; }

.video-gen-footer { display: flex; justify-content: flex-end; gap: 10px; }
.video-gen-cancel { padding: 8px 18px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.1); background: transparent; color: #8b8fa3; cursor: pointer; font-size: 13px; transition: all 0.2s; }
.video-gen-cancel:hover { border-color: rgba(255,255,255,0.2); color: #e0e0ea; }
.video-gen-cancel:disabled { opacity: 0.5; cursor: not-allowed; }
.video-gen-submit { padding: 8px 22px; border-radius: 8px; border: none; background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; cursor: pointer; font-size: 13px; font-weight: 600; transition: all 0.2s; box-shadow: 0 2px 12px rgba(239,68,68,0.3); }
.video-gen-submit:hover { transform: translateY(-1px); box-shadow: 0 4px 16px rgba(239,68,68,0.4); }
.video-gen-submit:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
</style>

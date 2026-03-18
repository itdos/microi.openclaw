<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">🧩 插件管理</h1>
        <p class="subtitle">安装和管理 OpenClaw 插件，扩展 AI 能力（微信、浏览器、语音等）</p>
      </div>
      <el-button class="btn-ghost" @click="loadAll">🔄 刷新</el-button>
    </div>

    <!-- ========== 已安装插件 ========== -->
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
          <el-button
            v-if="p.name === '@icesword760/openclaw-wechat'"
            size="small"
            class="btn-ghost"
            @click="scrollToWxWizard"
          >⚙️ 配置</el-button>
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
        <el-button class="btn-glow" :loading="!!manualPkg.trim() && installing === manualPkg" @click="installPlugin(manualPkg)" :disabled="!manualPkg.trim()">📥 安装</el-button>
      </div>
    </div>

    <!-- 安装日志 -->
    <div class="section" v-if="installLog.length">
      <h3 class="section-title">📋 安装日志</h3>
      <div class="install-log">
        <div v-for="(line, i) in installLog" :key="i" :class="'log-line ' + line.type">{{ line.text }}</div>
      </div>
    </div>

    <!-- ========== 微信 AI 机器人一键配置 ========== -->
    <div id="wechat-wizard" class="section wechat-section">
      <div class="section-header" @click="wxExpanded = !wxExpanded">
        <h3 class="section-title" style="margin-bottom:0;cursor:pointer">
          💬 微信 AI 机器人 — 一键配置
          <span class="expand-arrow">{{ wxExpanded ? '▼' : '▶' }}</span>
        </h3>
        <span class="wizard-status" v-if="!wxExpanded">
          <template v-if="wxAllDone">✅ 已配置完成</template>
          <template v-else>进度 {{ wxDoneCount }}/6</template>
        </span>
      </div>

      <div v-show="wxExpanded" class="wizard">
        <p class="wizard-desc">通过以下步骤，将 WeChatPadPro 服务 + OpenClaw 微信插件配置到可用状态，全程点鼠标即可。</p>

        <!-- Step 1: 下载 WeChatPadPro -->
        <div :class="['step', wxStep >= 1 ? 'active' : '', wx.installed ? 'done' : '']">
          <div class="step-num">1</div>
          <div class="step-body">
            <div class="step-title">下载 WeChatPadPro 服务</div>
            <div class="step-desc">从 CDN 下载 WeChatPadPro 可执行程序（约 34MB，微信 iPad 协议服务端）</div>
            <div class="step-actions" v-if="!wx.installed">
              <el-button class="btn-glow" size="small" :loading="wxBusy === 'download'" @click="wxDownload">📥 一键下载</el-button>
            </div>
            <div class="step-result" v-else>
              <span class="tag-ok">✅ 已安装</span>
              <span class="step-detail" v-if="wx.version">{{ wx.version }}</span>
            </div>
          </div>
        </div>

        <!-- Step 2: Redis 一键安装 -->
        <div :class="['step', wxStep >= 2 ? 'active' : '', wx.redis.running ? 'done' : '']">
          <div class="step-num">2</div>
          <div class="step-body">
            <div class="step-title">安装并启动 Redis</div>
            <div class="step-desc">WeChatPadPro 需要 Redis 做会话缓存。可一键安装便携版或连接远程 Redis</div>
            <div class="step-actions" v-if="wx.installed">
              <template v-if="isRemoteRedis">
                <span class="tag-ok" v-if="wx.redis.running">✅ 远程 Redis 已连接</span>
                <span class="tag-warn" v-else>⚠️ 远程 Redis 未连接</span>
                <span class="step-detail">{{ wx.redis.host }}:{{ wx.redis.port }}</span>
                <el-button size="small" class="btn-ghost" @click="wxRedisEditing = !wxRedisEditing" style="margin-left:8px">✏️ 编辑连接</el-button>
              </template>
              <template v-else-if="!wx.redis.installed">
                <el-button class="btn-glow" size="small" :loading="wxBusy === 'redis-dl'" @click="wxRedisDownload">📥 一键安装 Redis</el-button>
                <el-button size="small" class="btn-ghost" @click="wxRedisEditing = !wxRedisEditing" style="margin-left:8px">🔗 连接远程 Redis</el-button>
              </template>
              <template v-else>
                <el-button v-if="!wx.redis.running" class="btn-glow" size="small" :loading="wxBusy === 'redis-start'" @click="wxRedisStart">🚀 启动 Redis</el-button>
                <template v-else>
                  <span class="tag-ok">✅ 本地运行中</span>
                  <span class="step-detail">{{ wx.redis.host }}:{{ wx.redis.port }}</span>
                  <el-button size="small" class="btn-ghost" :loading="wxBusy === 'redis-stop'" @click="wxRedisStop" style="margin-left:8px">⏹ 停止</el-button>
                </template>
              </template>
              <div v-if="wxRedisEditing" class="env-form" style="margin-top:10px;width:100%">
                <div class="env-row">
                  <label>Redis 主机</label>
                  <el-input v-model="wxRedisConfig.host" size="small" class="env-input" placeholder="127.0.0.1 或远程IP" />
                </div>
                <div class="env-row">
                  <label>端口</label>
                  <el-input v-model="wxRedisConfig.port" size="small" class="env-input env-input-sm" placeholder="6379" />
                </div>
                <div class="env-row">
                  <label>密码</label>
                  <el-input v-model="wxRedisConfig.pass" size="small" class="env-input" type="password" show-password placeholder="无密码可留空" />
                </div>
                <el-button class="btn-glow" size="small" :loading="wxBusy === 'redis-save'" @click="wxRedisSaveConfig" style="margin-top:8px">💾 保存并应用</el-button>
              </div>
            </div>
            <div v-else class="step-locked">请先完成第 1 步</div>
          </div>
        </div>

        <!-- Step 3: MySQL 配置 -->
        <div :class="['step', wxStep >= 3 ? 'active' : '', wxMysqlConfigured ? 'done' : '']">
          <div class="step-num">3</div>
          <div class="step-body">
            <div class="step-title">配置 MySQL 数据库</div>
            <div class="step-desc">WeChatPadPro 使用 MySQL 存储数据（Go 程序，不支持 SQLite）。请填写你的 MySQL 连接信息，系统会自动生成 Go 格式连接串</div>
            <div class="step-actions" v-if="wx.installed">
              <div class="env-form">
                <div class="env-row">
                  <label>MySQL 主机</label>
                  <el-input v-model="wxMysql.host" size="small" class="env-input" placeholder="127.0.0.1 或远程IP" />
                </div>
                <div class="env-row">
                  <label>端口</label>
                  <el-input v-model="wxMysql.port" size="small" class="env-input env-input-sm" placeholder="3306" />
                </div>
                <div class="env-row">
                  <label>用户名</label>
                  <el-input v-model="wxMysql.user" size="small" class="env-input" placeholder="root" />
                </div>
                <div class="env-row">
                  <label>密码</label>
                  <el-input v-model="wxMysql.password" size="small" class="env-input" type="password" show-password placeholder="数据库密码" />
                </div>
                <div class="env-row">
                  <label>数据库名</label>
                  <el-input v-model="wxMysql.database" size="small" class="env-input" placeholder="weixin" />
                </div>
              </div>
              <div class="dsn-preview" v-if="wxMysql.host && wxMysql.user">
                <span class="dsn-label">生成的连接串：</span>
                <code>{{ wxMysqlDsn }}</code>
              </div>
              <el-button size="small" class="btn-install" @click="wxSaveMysql" :loading="wxBusy === 'mysql'">💾 保存 MySQL 配置</el-button>
            </div>
            <div v-else class="step-locked">请先完成第 1 步</div>
          </div>
        </div>

        <!-- Step 4: 基础参数 + 启动 WeChatPadPro -->
        <div :class="['step', wxStep >= 4 ? 'active' : '', wx.running ? 'done' : '']">
          <div class="step-num">4</div>
          <div class="step-body">
            <div class="step-title">配置参数并启动 WeChatPadPro 服务</div>
            <div class="step-desc">设置服务端口和管理密钥，然后启动服务</div>
            <div class="step-actions" v-if="wx.installed">
              <div class="env-form">
                <div class="env-row">
                  <label>服务端口</label>
                  <el-input v-model="wxEnv.PORT" size="small" class="env-input env-input-sm" />
                </div>
                <div class="env-row">
                  <label>管理密钥</label>
                  <el-input v-model="wxEnv.ADMIN_KEY" size="small" class="env-input" />
                </div>
                <el-button size="small" class="btn-ghost" @click="wxSaveEnv" :loading="wxBusy === 'env'" style="margin-left:4px">💾 保存</el-button>
              </div>
              <div style="margin-top:10px">
                <el-button v-if="!wx.running" class="btn-glow" size="small" :loading="wxBusy === 'start'" @click="wxStart">🚀 启动服务</el-button>
                <template v-else>
                  <span class="tag-ok">✅ 运行中</span>
                  <span class="step-detail">端口 {{ wx.port }}</span>
                  <el-button size="small" class="btn-ghost" :loading="wxBusy === 'stop'" @click="wxStop" style="margin-left:12px">⏹ 停止</el-button>
                </template>
              </div>
            </div>
            <div v-else class="step-locked">请先完成第 1 步</div>
          </div>
        </div>

        <!-- Step 5: 生成 Token -->
        <div :class="['step', wxStep >= 5 ? 'active' : '', wx.token ? 'done' : '']">
          <div class="step-num">5</div>
          <div class="step-body">
            <div class="step-title">生成授权 Token</div>
            <div class="step-desc">Token 用于 OpenClaw 微信插件连接 WeChatPadPro 服务</div>
            <div class="step-actions" v-if="wx.running">
              <el-button class="btn-install" size="small" :loading="wxBusy === 'token'" @click="wxGenToken">🔑 生成 Token</el-button>
              <div v-if="wx.token" class="token-display">
                <span class="tag-ok">✅</span>
                <code>{{ wx.token.length > 40 ? wx.token.slice(0, 40) + '...' : wx.token }}</code>
              </div>
            </div>
            <div v-else class="step-locked">请先启动服务（第 4 步）</div>
          </div>
        </div>

        <!-- Step 6: 安装插件 + 写入配置 -->
        <div :class="['step', wxStep >= 6 ? 'active' : '', wxAllDone ? 'done' : '']">
          <div class="step-num">6</div>
          <div class="step-body">
            <div class="step-title">安装微信插件 &amp; 应用配置</div>
            <div class="step-desc">安装 @icesword760/openclaw-wechat 插件，并自动将 Token、地址写入 openclaw.json</div>
            <div class="step-actions" v-if="wx.token">
              <div class="step-btns">
                <el-button class="btn-glow" size="small" :loading="installing === '@icesword760/openclaw-wechat'" @click="installPlugin('@icesword760/openclaw-wechat')" :disabled="isInstalled('@icesword760/openclaw-wechat')">
                  {{ isInstalled('@icesword760/openclaw-wechat') ? '✅ 插件已安装' : '📥 安装微信插件' }}
                </el-button>
                <el-button class="btn-install" size="small" :loading="wxBusy === 'apply'" @click="wxApplyConfig">📝 写入 OpenClaw 配置</el-button>
              </div>
              <div v-if="wxConfigApplied" class="step-result"><span class="tag-ok">✅ 配置已写入 openclaw.json</span></div>
              <div v-if="wxAllDone" class="wizard-done">
                🎉 全部完成！重启 Gateway 即可使用微信 AI 机器人
              </div>
            </div>
            <div v-else class="step-locked">请先生成 Token（第 5 步）</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

// ============ 插件管理 ============
const installedPlugins = ref([])
const recommendedPlugins = ref([])
const loadingInstalled = ref(false)
const installing = ref('')
const manualPkg = ref('')
const installLog = ref([])
const downloadSource = ref('cdn')
const cdnBaseUrl = ref('https://static.itdos.com/openclaw')

function isInstalled(name) {
  const shortName = name.split('/').pop().replace(/^openclaw-/, '')
  return installedPlugins.value.some(p => p.name === name || p.name === shortName)
}

async function loadSourceConfig() {
  try {
    const res = await fetch('/api/plugins/source')
    const data = await res.json()
    downloadSource.value = data.source || 'cdn'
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
      if (data.output) {
        const noise = [
          'Config warnings', 'plugin id mismatch', 'duplicate plugin id',
          'plugins.allow is empty', 'plugins.entries.', 'plugin already exists',
          'suspicious code pattern', 'WARNING:', 'dangerous code', 'child_process',
          'credential harvesting', 'EPERM', 'operation not permitted', 'failed to extract',
          'Extracting ', 'Installing to ', 'Installing plugin dep', 'Installed plugin:',
          'Restart the gateway', 'entry hints', 'may be overridden',
          'Shell command execution', 'Environment variable access',
          '+---', '| |',
        ]
        const useful = data.output.split('\n')
          .filter(l => l.trim() && !noise.some(k => l.includes(k)))
          .join('\n').trim()
        if (useful) installLog.value.push({ type: 'info', text: useful })
      }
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

// ============ WeChatPadPro 一键配置 ============
const wxExpanded = ref(false)

function scrollToWxWizard() {
  wxExpanded.value = true
  setTimeout(() => {
    document.getElementById('wechat-wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, 100)
}
const wxBusy = ref('')
const wxConfigApplied = ref(false)

const wx = ref({ installed: false, running: false, version: '', port: '1238', token: '', adminKey: '', redis: { installed: false, running: false, host: '127.0.0.1', port: '6379', pass: '' } })
const wxRedisEditing = ref(false)
const wxRedisConfig = ref({ host: '127.0.0.1', port: '6379', pass: '' })

// 判断 Redis 是否远程：基于 host 地址而非 installed 标志
const isRemoteRedis = computed(() => {
  const h = wx.value.redis.host
  return h && h !== '127.0.0.1' && h !== 'localhost' && h !== '::1'
})
const wxEnv = ref({ PORT: '1238', ADMIN_KEY: '99999' })
const wxMysql = ref({ host: '127.0.0.1', port: '3306', user: 'root', password: '', database: 'weixin' })

const wxMysqlDsn = computed(() => {
  const m = wxMysql.value
  if (!m.host || !m.user) return ''
  return `${m.user}:${m.password}@tcp(${m.host}:${m.port || '3306'})/${m.database}?charset=utf8mb4&parseTime=true&loc=Local`
})
const wxMysqlConfigured = computed(() => wxMysql.value.host && wxMysql.value.user && wxMysql.value.database)

const wxStep = computed(() => {
  if (wx.value.token) return 6
  if (wx.value.running) return 5
  if (wxMysqlConfigured.value) return 4
  if (wx.value.redis.running) return 3
  if (wx.value.installed) return 2
  return 1
})
const wxDoneCount = computed(() => {
  let n = 0
  if (wx.value.installed) n++
  if (wx.value.redis.running) n++
  if (wxMysqlConfigured.value) n++
  if (wx.value.running) n++
  if (wx.value.token) n++
  if (wxConfigApplied.value && isInstalled('@icesword760/openclaw-wechat')) n++
  return n
})
const wxAllDone = computed(() => wx.value.token && isInstalled('@icesword760/openclaw-wechat') && wxConfigApplied.value)

async function wxLoadStatus() {
  try {
    const res = await fetch('/api/wechatpadpro/status')
    const data = await res.json()
    wx.value.installed = data.installed
    wx.value.running = data.running
    wx.value.version = data.version
    wx.value.port = data.port
    wx.value.token = data.token
    wx.value.adminKey = data.adminKey
    wxEnv.value.PORT = data.envConfig?.PORT || '1238'
    wxEnv.value.ADMIN_KEY = data.envConfig?.ADMIN_KEY || '99999'
    // Redis state
    if (data.redis) {
      wx.value.redis.installed = data.redis.installed
      wx.value.redis.running = data.redis.running
      wx.value.redis.host = data.redis.host || '127.0.0.1'
      wx.value.redis.port = data.redis.port || '6379'
      wx.value.redis.pass = data.redis.pass || ''
      // 同步到编辑表单
      wxRedisConfig.value.host = wx.value.redis.host
      wxRedisConfig.value.port = wx.value.redis.port
      wxRedisConfig.value.pass = wx.value.redis.pass
    }
    // MySQL parsed fields
    if (data.mysql) {
      if (data.mysql.host) wxMysql.value.host = data.mysql.host
      if (data.mysql.port) wxMysql.value.port = data.mysql.port
      if (data.mysql.user) wxMysql.value.user = data.mysql.user
      if (data.mysql.password !== undefined) wxMysql.value.password = data.mysql.password
      if (data.mysql.database) wxMysql.value.database = data.mysql.database
    }
  } catch {}
}

async function wxDownload() {
  wxBusy.value = 'download'
  try {
    const res = await fetch('/api/wechatpadpro/download', { method: 'POST' })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(data.message)
      await wxLoadStatus()
    } else {
      ElMessage.error(data.message)
    }
  } catch (e) { ElMessage.error('下载失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxRedisDownload() {
  wxBusy.value = 'redis-dl'
  try {
    const res = await fetch('/api/wechatpadpro/redis/download', { method: 'POST' })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); await wxLoadStatus() }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('Redis 安装失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxRedisStart() {
  wxBusy.value = 'redis-start'
  try {
    const res = await fetch('/api/wechatpadpro/redis/start', { method: 'POST' })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); await wxLoadStatus() }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('Redis 启动失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxRedisStop() {
  wxBusy.value = 'redis-stop'
  try {
    const res = await fetch('/api/wechatpadpro/redis/stop', { method: 'POST' })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); await wxLoadStatus() }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('Redis 停止失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxRedisSaveConfig() {
  wxBusy.value = 'redis-save'
  try {
    const res = await fetch('/api/wechatpadpro/env', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates: {
        REDIS_HOST: wxRedisConfig.value.host || '127.0.0.1',
        REDIS_PORT: wxRedisConfig.value.port || '6379',
        REDIS_PASS: wxRedisConfig.value.pass || ''
      }})
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success('Redis 配置已保存')
      wxRedisEditing.value = false
      await wxLoadStatus()
    } else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxSaveMysql() {
  wxBusy.value = 'mysql'
  try {
    const res = await fetch('/api/wechatpadpro/mysql/build-dsn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(wxMysql.value)
    })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); await wxLoadStatus() }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('MySQL 配置保存失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxSaveEnv() {
  wxBusy.value = 'env'
  try {
    const res = await fetch('/api/wechatpadpro/env', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates: wxEnv.value })
    })
    const data = await res.json()
    if (data.success) ElMessage.success('配置已保存')
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('保存失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxStart() {
  wxBusy.value = 'start'
  try {
    const res = await fetch('/api/wechatpadpro/start', { method: 'POST' })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); await wxLoadStatus() }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('启动失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxStop() {
  wxBusy.value = 'stop'
  try {
    const res = await fetch('/api/wechatpadpro/stop', { method: 'POST' })
    const data = await res.json()
    ElMessage.success(data.message)
    await wxLoadStatus()
  } catch (e) { ElMessage.error('停止失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxGenToken() {
  wxBusy.value = 'token'
  try {
    const res = await fetch('/api/wechatpadpro/gen-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days: 365 })
    })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); wx.value.token = data.token }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('生成 Token 失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

async function wxApplyConfig() {
  wxBusy.value = 'apply'
  try {
    const res = await fetch('/api/wechatpadpro/apply-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: wx.value.token })
    })
    const data = await res.json()
    if (data.success) { ElMessage.success(data.message); wxConfigApplied.value = true }
    else ElMessage.error(data.message)
  } catch (e) { ElMessage.error('写入配置失败: ' + e.message) }
  finally { wxBusy.value = '' }
}

// ============ 初始化 ============
function loadAll() {
  loadPlugins()
  loadSourceConfig()
  wxLoadStatus()
}

onActivated(() => { loadAll() })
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

/* ========== WeChatPadPro 向导 ========== */
.wechat-section { background: rgba(255,255,255,0.015); border: 1px solid rgba(255,255,255,0.06); border-radius: 14px; padding: 18px 20px; }
.section-header { display: flex; justify-content: space-between; align-items: center; }
.expand-arrow { font-size: 11px; color: #6b7280; margin-left: 8px; }
.wizard-status { font-size: 12px; color: #6b7280; }

.wizard { margin-top: 14px; }
.wizard-desc { font-size: 12px; color: #6b7280; margin-bottom: 16px; line-height: 1.6; }

.step { display: flex; gap: 14px; padding: 14px 16px; margin-bottom: 10px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.04); border-radius: 12px; opacity: 0.5; transition: all 0.25s; }
.step.active { opacity: 1; border-color: rgba(255,255,255,0.08); }
.step.done { border-color: rgba(34,197,94,0.2); background: rgba(34,197,94,0.03); }

.step-num { width: 28px; height: 28px; border-radius: 50%; background: rgba(255,255,255,0.06); color: #6b7280; font-size: 13px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.step.active .step-num { background: rgba(59,130,246,0.2); color: #3b82f6; }
.step.done .step-num { background: rgba(34,197,94,0.2); color: #22c55e; }

.step-body { flex: 1; min-width: 0; }
.step-title { font-size: 14px; font-weight: 600; color: #e0e0e0; margin-bottom: 4px; }
.step-desc { font-size: 12px; color: #6b7280; margin-bottom: 10px; }
.step-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.step-btns { display: flex; gap: 10px; flex-wrap: wrap; }
.step-result { display: flex; align-items: center; gap: 8px; }
.step-detail { font-size: 12px; color: #8b8fa3; font-family: 'Fira Code', 'Consolas', monospace; }
.step-locked { font-size: 12px; color: #4b5563; font-style: italic; }

.tag-ok { color: #22c55e; font-size: 13px; }
.tag-warn { color: #eab308; font-size: 13px; }
.token-display { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
.token-display code { font-size: 11px; color: #8b8fa3; background: rgba(0,0,0,0.3); padding: 3px 8px; border-radius: 6px; font-family: 'Fira Code', 'Consolas', monospace; }

.env-form { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; width: 100%; }
.env-row { display: flex; align-items: center; gap: 8px; }
.env-row label { font-size: 12px; color: #8b8fa3; white-space: nowrap; min-width: 70px; }
.env-input { width: 160px; }
.env-input-sm { width: 100px; }
.env-input-wide { width: 380px; }
:deep(.env-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 6px !important; }
:deep(.env-input .el-input__inner) { color: #d0d4e0 !important; font-size: 12px; }

.dsn-preview { margin: 8px 0; padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 8px; font-size: 11px; line-height: 1.6; word-break: break-all; }
.dsn-preview .dsn-label { color: #6b7280; }
.dsn-preview code { color: #8b8fa3; font-family: 'Fira Code', 'Consolas', monospace; }

.wizard-done { margin-top: 10px; padding: 10px 14px; background: rgba(34,197,94,0.08); border: 1px solid rgba(34,197,94,0.15); border-radius: 10px; color: #22c55e; font-size: 13px; font-weight: 600; }
</style>

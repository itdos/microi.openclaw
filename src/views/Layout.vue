<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="logo">
        <span class="logo-icon">🦞</span>
        <span class="logo-text">OpenClaw</span>
      </div>
      <nav class="nav-menu">
        <div v-for="item in menus" :key="item.path" :class="['nav-item', { active: $route.path === item.path }]" @click="$router.push(item.path)">
          <el-icon :size="18"><component :is="item.icon" /></el-icon>
          <span>{{ item.title }}</span>
        </div>
      </nav>
      <div class="sidebar-bottom">
        <div class="network-info" v-if="networkInfo.lanIp">
          <div class="net-row"><span class="net-label">内网</span><span class="net-val">{{ networkInfo.lanIp }}:{{ networkInfo.port }}</span></div>
          <div class="net-row" v-if="networkInfo.wanIp"><span class="net-label">外网</span><span class="net-val">{{ networkInfo.wanIp }}:{{ networkInfo.port }}</span></div>
        </div>
        <div class="status-indicator" :class="serverRunning ? 'running' : 'stopped'">
          <span class="dot"></span>
          <span>{{ serverRunning ? 'Gateway 运行中' : 'Gateway 已停止' }}</span>
        </div>
      </div>
    </aside>
    <main class="main-content">
      <router-view v-slot="{ Component }">
        <keep-alive>
          <component :is="Component" />
        </keep-alive>
      </router-view>
    </main>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { HomeFilled, Monitor, Setting, Document, Connection, Link, ChatLineSquare, Box, InfoFilled } from '@element-plus/icons-vue'

const serverRunning = ref(false)
const networkInfo = ref({ lanIp: '', wanIp: '', port: '' })
let pollTimer = null
let networkTimer = null

const menus = [
  { path: '/chat', title: 'AI 对话', icon: 'ChatLineSquare' },
  { path: '/home', title: '主页', icon: 'HomeFilled' },
  { path: '/environment', title: '环境管理', icon: 'Monitor' },
  { path: '/service', title: '服务管理', icon: 'VideoPlay' },
  { path: '/config', title: '配置编辑', icon: 'Setting' },
  { path: '/plugins', title: '插件管理', icon: 'Box' },
  { path: '/logs', title: '实时日志', icon: 'Document' },
  { path: '/remote', title: '远程连接', icon: 'Link' },
  { path: '/about', title: '关于', icon: 'InfoFilled' }
]

async function checkStatus() {
  try {
    const res = await fetch('/api/status')
    const data = await res.json()
    serverRunning.value = data.openclaw_running || false
  } catch { serverRunning.value = false }
}

async function loadNetwork() {
  try {
    const res = await fetch('/api/network-info')
    networkInfo.value = await res.json()
  } catch { /* ignore */ }
}

onMounted(() => {
  checkStatus()
  loadNetwork()
  pollTimer = setInterval(checkStatus, 5000)
  networkTimer = setInterval(loadNetwork, 30000)
})
onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
  if (networkTimer) clearInterval(networkTimer)
})
</script>

<style scoped>
.layout { display: flex; height: 100vh; overflow: hidden; }
.sidebar { width: 200px; min-width: 200px; background: linear-gradient(180deg, #0f1117 0%, #0a0c12 100%); border-right: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; }
.logo { display: flex; align-items: center; gap: 8px; padding: 18px 16px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); }
.logo-icon { font-size: 24px; }
.logo-text { font-size: 17px; font-weight: 800; background: linear-gradient(135deg, #ef4444, #f97316); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
.nav-menu { flex: 1; padding: 8px; overflow-y: auto; }
.nav-item { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 10px; cursor: pointer; color: #8b8fa3; font-size: 13px; transition: all 0.2s; margin-bottom: 2px; }
.nav-item:hover { background: rgba(255,255,255,0.04); color: #d0d4e0; }
.nav-item.active { background: rgba(249,115,22,0.1); color: #f97316; font-weight: 600; }
.sidebar-bottom { padding: 12px 16px; border-top: 1px solid rgba(255,255,255,0.06); }
.network-info { margin-bottom: 8px; padding: 8px 10px; background: rgba(255,255,255,0.02); border-radius: 8px; border: 1px solid rgba(255,255,255,0.04); }
.net-row { display: flex; justify-content: space-between; align-items: center; padding: 1px 0; }
.net-label { font-size: 10px; color: #4b5563; }
.net-val { font-size: 10px; color: #8b8fa3; font-family: 'Fira Code', 'Consolas', monospace; }
.status-indicator { display: flex; align-items: center; gap: 6px; font-size: 11px; color: #6b7280; }
.dot { width: 8px; height: 8px; border-radius: 50%; }
.status-indicator.running .dot { background: #22c55e; box-shadow: 0 0 8px rgba(34,197,94,0.6); }
.status-indicator.stopped .dot { background: #ef4444; }
.main-content { flex: 1; overflow: hidden; background: #0a0a0f; display: flex; flex-direction: column; }
.main-content :deep(>*) { flex: 1; overflow-y: auto; }
</style>

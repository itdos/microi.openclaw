<template>
  <div class="about-page">
    <div class="about-container">
      <!-- Header -->
      <div class="about-header">
        <div class="app-logo">🦞</div>
        <h1 class="app-name">Microi.OpenClaw</h1>
        <p class="app-desc">OpenClaw 本地管理工具 —— AI 智能助手网关 · 一键环境搭建 · 多模型接入</p>
        <div class="badge-row">
          <span class="badge blue">Windows / macOS / Linux</span>
          <span class="badge green">Vue 3 + Electron 33</span>
          <span class="badge orange">MIT License</span>
          <span class="badge red" v-if="version">v{{ version }}</span>
        </div>
      </div>

      <!-- 核心功能 -->
      <div class="section">
        <h2 class="section-title">🎯 核心功能</h2>
        <div class="feature-grid">
          <div class="feature-card" v-for="f in features" :key="f.icon">
            <span class="feature-icon">{{ f.icon }}</span>
            <div class="feature-info">
              <div class="feature-name">{{ f.name }}</div>
              <div class="feature-desc">{{ f.desc }}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 插件亮点 -->
      <div class="section">
        <h2 class="section-title">🧩 插件管理（亮点）</h2>
        <p class="section-sub">通过可视化插件市场，一键扩展 AI 能力</p>
        <div class="plugin-list">
          <div class="plugin-item" v-for="p in plugins" :key="p.icon">
            <span class="plugin-icon">{{ p.icon }}</span>
            <div>
              <span class="plugin-name">{{ p.name }}</span>
              <span class="plugin-desc">{{ p.desc }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 支持模型 -->
      <div class="section">
        <h2 class="section-title">🤖 支持的大模型</h2>
        <div class="model-tags">
          <span class="model-tag" v-for="m in models" :key="m">{{ m }}</span>
        </div>
      </div>

      <!-- 开源信息 -->
      <div class="section open-source">
        <div class="os-badge">100% 开源</div>
        <p class="os-desc">本项目完全开源，欢迎 Star ⭐ 和贡献代码</p>
        <div class="os-link" @click="openExternal('https://gitee.com/microi-net/microi.openclaw')">
          <span class="link-icon">📦</span>
          <span>https://gitee.com/microi-net/microi.openclaw</span>
          <span class="link-arrow">→</span>
        </div>
        <div class="os-link" @click="openExternal('https://microi.net')">
          <span class="link-icon">🌐</span>
          <span>Microi 吾码低代码平台：https://microi.net</span>
          <span class="link-arrow">→</span>
        </div>
      </div>

      <div class="footer-note">
        可完全独立运行，也可搭配 Microi 吾码低代码平台实现多节点集中管控
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'

const version = ref('')

const features = [
  { icon: '🚀', name: '一键安装', desc: '全自动下载安装 Node.js 22 便携版 + OpenClaw CLI + MinGit' },
  { icon: '💬', name: 'AI 对话', desc: '内置聊天界面，自然语言与 AI 实时交互，支持流式输出' },
  { icon: '🤖', name: '多模型接入', desc: '支持 DeepSeek-V3、通义千问、Ollama 本地模型、GPT-4o、Claude 等' },
  { icon: '▶️', name: '服务管理', desc: '启停 OpenClaw Gateway，实时查看运行日志与资源监控' },
  { icon: '⚙️', name: '配置编辑', desc: '可视化编辑 openclaw.json，模型模板快选 + JSON 源码双模式' },
  { icon: '🌍', name: '浏览器自动化', desc: '配置 Chromium / Chrome，支持 headless/headed 模式' },
  { icon: '🔗', name: '远程连接', desc: '接入 Microi 吾码低代码平台，云端统一管理多节点' }
]

const plugins = [
  { icon: '🤖', name: '微信 AI 机器人', desc: '— 自动监控消息、智能回复、群管理' },
  { icon: '📢', name: '全自动全平台发布', desc: '— 文章/评论一键同步推送到多个平台' },
  { icon: '📞', name: 'AI 语音通话', desc: '— 接入实时语音对话能力' },
  { icon: '👥', name: 'Teams / Matrix / Nostr', desc: '— 多平台社交通道集成' }
]

const models = ['DeepSeek-V3', '通义千问 (Qwen)', 'Ollama 本地模型', 'GPT-4o', 'Claude', '自定义 (OpenAI 兼容)']

function openExternal(url) {
  if (window.electronAPI?.openExternal) {
    window.electronAPI.openExternal(url)
  } else {
    window.open(url, '_blank')
  }
}

onMounted(async () => {
  try {
    const res = await fetch('/api/status')
    const data = await res.json()
    version.value = data.version || ''
  } catch { /* ignore */ }
})
</script>

<style scoped>
.about-page { padding: 24px; overflow-y: auto; height: 100%; }
.about-container { max-width: 780px; margin: 0 auto; }

.about-header { text-align: center; padding: 32px 0 24px; }
.app-logo { font-size: 56px; margin-bottom: 12px; }
.app-name { font-size: 28px; font-weight: 800; background: linear-gradient(135deg, #ef4444, #f97316); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin: 0 0 8px; }
.app-desc { color: #8b8fa3; font-size: 14px; margin: 0 0 16px; }
.badge-row { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; }
.badge { font-size: 11px; padding: 3px 10px; border-radius: 12px; font-weight: 600; }
.badge.blue { background: rgba(59,130,246,0.15); color: #60a5fa; }
.badge.green { background: rgba(34,197,94,0.15); color: #4ade80; }
.badge.orange { background: rgba(249,115,22,0.15); color: #fb923c; }
.badge.red { background: rgba(239,68,68,0.15); color: #f87171; }

.section { margin-top: 28px; }
.section-title { font-size: 16px; font-weight: 700; color: #e5e7eb; margin: 0 0 12px; }
.section-sub { font-size: 13px; color: #6b7280; margin: -4px 0 12px; }

.feature-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.feature-card { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 10px; transition: background 0.2s; }
.feature-card:hover { background: rgba(255,255,255,0.06); }
.feature-icon { font-size: 20px; flex-shrink: 0; margin-top: 1px; }
.feature-name { font-size: 13px; font-weight: 600; color: #d1d5db; margin-bottom: 2px; }
.feature-desc { font-size: 11px; color: #6b7280; line-height: 1.5; }

.plugin-list { display: flex; flex-direction: column; gap: 8px; }
.plugin-item { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; }
.plugin-icon { font-size: 18px; }
.plugin-name { font-size: 13px; font-weight: 600; color: #d1d5db; }
.plugin-desc { font-size: 12px; color: #6b7280; margin-left: 4px; }

.model-tags { display: flex; flex-wrap: wrap; gap: 8px; }
.model-tag { font-size: 12px; padding: 5px 14px; background: rgba(249,115,22,0.08); border: 1px solid rgba(249,115,22,0.2); border-radius: 16px; color: #fb923c; font-weight: 500; }

.open-source { text-align: center; padding: 24px; background: rgba(249,115,22,0.04); border: 1px solid rgba(249,115,22,0.12); border-radius: 12px; }
.os-badge { display: inline-block; font-size: 13px; font-weight: 700; padding: 4px 16px; border-radius: 14px; background: rgba(249,115,22,0.15); color: #f97316; margin-bottom: 8px; }
.os-desc { font-size: 13px; color: #8b8fa3; margin: 0 0 14px; }
.os-link { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; color: #60a5fa; font-size: 13px; cursor: pointer; transition: all 0.2s; margin: 4px; }
.os-link:hover { background: rgba(255,255,255,0.08); color: #93c5fd; }
.link-icon { font-size: 14px; }
.link-arrow { font-size: 14px; opacity: 0.5; }

.footer-note { text-align: center; margin-top: 28px; padding-bottom: 20px; font-size: 12px; color: #4b5563; }
</style>

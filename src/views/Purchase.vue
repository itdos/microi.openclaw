<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">🛒 额度 & 购买</h1>
        <p class="subtitle">查看今日额度、购买 API Key，解锁更多 AI 对话能力</p>
      </div>
    </div>

    <!-- 未上线提示 -->
    <div class="not-live-banner">
      <span class="not-live-icon">🚧</span>
      <div>
        <div class="not-live-title">此功能未上线</div>
        <div class="not-live-desc">额度购买、API Key 管理等功能正在开发中，敬请期待</div>
      </div>
    </div>

    <!-- 当前额度 -->
    <div class="quota-section">
      <div class="quota-card" v-if="user">
        <div class="quota-user">
          <span class="user-avatar">👤</span>
          <div>
            <div class="user-name">{{ user.nickname || user.phone || '已登录用户' }}</div>
            <div class="user-vip" v-if="quota.vip">⭐ VIP 会员 · {{ quota.vipExpire ? '到期 ' + quota.vipExpire : '' }}</div>
          </div>
          <button class="logout-btn" @click="logout">退出登录</button>
        </div>
        <div class="quota-bar-wrap">
          <div class="quota-numbers">
            <span>今日已用 <strong>{{ quota.todayUsed }}</strong></span>
            <span>总额度 <strong>{{ quota.todayTotal }}</strong></span>
          </div>
          <div class="quota-bar">
            <div class="quota-bar-fill" :style="{ width: Math.min(100, (quota.todayUsed / Math.max(1, quota.todayTotal)) * 100) + '%' }"></div>
          </div>
          <div class="quota-remaining">剩余 <strong>{{ quota.remaining }}</strong> 额度</div>
        </div>
      </div>
      <div class="quota-card not-logged" v-else>
        <div class="not-logged-content">
          <span class="not-logged-icon">🔐</span>
          <div>
            <div class="not-logged-title">未登录</div>
            <div class="not-logged-desc">登录后免费获得每日 {{ defaultQuota }} AI 对话额度</div>
          </div>
          <button class="login-go-btn" @click="$router.push('/login')">去登录</button>
        </div>
      </div>
    </div>

    <!-- 套餐方案 -->
    <div class="plans-section">
      <h3 class="sec-title">📦 套餐方案</h3>
      <p class="sec-desc">购买 API Key 可获得更多对话额度，支持所有模型</p>
      <div class="plan-grid">
        <div v-for="plan in plans" :key="plan.id" :class="['plan-card', { popular: plan.popular }]">
          <div class="plan-badge" v-if="plan.popular">🔥 推荐</div>
          <div class="plan-icon">{{ plan.icon }}</div>
          <div class="plan-name">{{ plan.name }}</div>
          <div class="plan-price">
            <span class="price-symbol">¥</span>
            <span class="price-num">{{ plan.price }}</span>
            <span class="price-unit">/{{ plan.unit }}</span>
          </div>
          <ul class="plan-features">
            <li v-for="f in plan.features" :key="f">✅ {{ f }}</li>
          </ul>
          <button class="plan-buy-btn" @click="buyPlan(plan)">{{ plan.price === 0 ? '免费使用' : '立即购买' }}</button>
        </div>
      </div>
    </div>

    <!-- API Key 管理 -->
    <div class="apikey-section">
      <h3 class="sec-title">🔑 API Key 管理</h3>
      <p class="sec-desc">已购买的 API Key 可在「配置编辑」中选择 Microi吾码 填入使用</p>
      <div class="apikey-list" v-if="apiKeys.length">
        <div v-for="key in apiKeys" :key="key.id" class="apikey-item">
          <div class="apikey-info">
            <span class="apikey-name">{{ key.name }}</span>
            <span class="apikey-val">{{ key.maskedKey }}</span>
          </div>
          <div class="apikey-meta">
            <span>{{ key.plan }}</span>
            <span>{{ key.expire ? '到期 ' + key.expire : '永久有效' }}</span>
          </div>
        </div>
      </div>
      <div v-else class="apikey-empty">
        <p>暂无 API Key</p>
        <p class="apikey-hint">购买套餐后，API Key 将自动发放到您的账号</p>
      </div>
    </div>

    <!-- 使用说明 -->
    <div class="guide-section">
      <h3 class="sec-title">📖 使用说明</h3>
      <ol class="guide-list">
        <li>登录账号后，每日免费获得 {{ defaultQuota }} AI 对话额度</li>
        <li>如需更多额度，可购买套餐获取专属 API Key</li>
        <li>在「配置编辑」中选择 <strong>Microi吾码</strong> 模型，填入 API Key</li>
        <li>支持通过 OpenClaw Gateway 代理使用，兼容 OpenAI 接口格式</li>
      </ol>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const defaultQuota = 1000
const user = ref(null)
const quota = reactive({ todayUsed: 0, todayTotal: 1000, remaining: 1000, vip: false, vipExpire: '' })
const apiKeys = ref([])

const plans = [
  {
    id: 'free', icon: '🎁', name: '免费版', price: 0, unit: '天', popular: false,
    features: ['每日 1,000 额度', '支持 Microi Chat 模型', '社区支持']
  },
  {
    id: 'basic', icon: '⚡', name: '基础版', price: 29, unit: '月', popular: false,
    features: ['每日 10,000 额度', '支持 Microi Chat / Pro', 'API Key 可用于所有客户端', '邮件支持']
  },
  {
    id: 'pro', icon: '🚀', name: '专业版', price: 99, unit: '月', popular: true,
    features: ['每日 50,000 额度', '支持所有 Microi 模型', 'Agent 模式不限额度', '优先客服支持', '更高的并发限制']
  },
  {
    id: 'enterprise', icon: '🏢', name: '企业版', price: 499, unit: '月', popular: false,
    features: ['无限额度', '所有模型 + 私有部署', '专属技术支持', 'SLA 保障', '定制模型微调']
  }
]

async function loadUserInfo() {
  const token = localStorage.getItem('openclaw_token')
  const userStr = localStorage.getItem('openclaw_user')
  if (!token) { user.value = null; return }
  try { user.value = JSON.parse(userStr) || {} } catch { user.value = {} }
  // 加载额度
  try {
    const res = await fetch('/api/auth/quota', { headers: { 'x-token': token } })
    const data = await res.json()
    if (data.success && data.quota) {
      Object.assign(quota, data.quota)
    }
  } catch { /* ignore */ }
}

function logout() {
  localStorage.removeItem('openclaw_token')
  localStorage.removeItem('openclaw_user')
  user.value = null
  ElMessage.success('已退出登录')
}

function buyPlan(plan) {
  if (plan.price === 0) return
  // 跳转到官方购买页面
  window.open('https://microi.net/pricing', '_blank')
}

onActivated(() => loadUserInfo())
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { margin-bottom: 20px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }

.quota-section { margin-bottom: 20px; }
.quota-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 20px; }
.quota-user { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
.user-avatar { font-size: 32px; }
.user-name { font-size: 15px; font-weight: 600; color: #d0d4e0; }
.user-vip { font-size: 12px; color: #f59e0b; margin-top: 2px; }
.logout-btn { margin-left: auto; background: none; border: 1px solid rgba(255,255,255,0.08); color: #6b7280; padding: 6px 14px; border-radius: 8px; cursor: pointer; font-size: 12px; }
.logout-btn:hover { color: #ef4444; border-color: rgba(239,68,68,0.3); }

.quota-bar-wrap { margin-top: 4px; }
.quota-numbers { display: flex; justify-content: space-between; font-size: 12px; color: #6b7280; margin-bottom: 6px; }
.quota-numbers strong { color: #d0d4e0; }
.quota-bar { height: 8px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden; }
.quota-bar-fill { height: 100%; background: linear-gradient(90deg, #22c55e, #f97316); border-radius: 4px; transition: width 0.6s ease; }
.quota-remaining { font-size: 13px; color: #22c55e; font-weight: 600; margin-top: 8px; text-align: center; }

.not-logged .not-logged-content { display: flex; align-items: center; gap: 14px; }
.not-logged-icon { font-size: 32px; }
.not-logged-title { font-size: 15px; font-weight: 600; color: #d0d4e0; }
.not-logged-desc { font-size: 12px; color: #6b7280; margin-top: 2px; }
.login-go-btn { margin-left: auto; background: linear-gradient(135deg, #ef4444, #f97316); border: none; color: #fff; padding: 8px 20px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 600; }
.login-go-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(249,115,22,0.3); }

.plans-section, .apikey-section, .guide-section { margin-bottom: 20px; }
.sec-title { font-size: 16px; font-weight: 600; color: #d0d4e0; margin: 0 0 4px; }
.sec-desc { font-size: 12px; color: #6b7280; margin: 0 0 14px; }

.plan-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
.plan-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 20px; text-align: center; position: relative; transition: all 0.2s; display: flex; flex-direction: column; }
.plan-card:hover { border-color: rgba(255,255,255,0.12); transform: translateY(-2px); }
.plan-card.popular { border-color: rgba(249,115,22,0.4); background: rgba(249,115,22,0.04); }
.plan-badge { position: absolute; top: -8px; right: 12px; background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; font-size: 11px; padding: 2px 10px; border-radius: 10px; font-weight: 600; }
.plan-icon { font-size: 32px; margin-bottom: 8px; }
.plan-name { font-size: 15px; font-weight: 600; color: #d0d4e0; margin-bottom: 8px; }
.plan-price { margin-bottom: 12px; }
.price-symbol { font-size: 14px; color: #f97316; }
.price-num { font-size: 28px; font-weight: 800; color: #f97316; }
.price-unit { font-size: 12px; color: #6b7280; }
.plan-features { list-style: none; padding: 0; margin: 0 0 16px; text-align: left; flex: 1; }
.plan-features li { font-size: 12px; color: #8b8fa3; padding: 3px 0; }
.plan-buy-btn { width: 100%; padding: 10px; border: none; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s; background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; }
.plan-buy-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(249,115,22,0.3); }

.apikey-list { display: flex; flex-direction: column; gap: 8px; }
.apikey-item { display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 12px 16px; }
.apikey-name { font-size: 13px; font-weight: 600; color: #d0d4e0; }
.apikey-val { font-size: 12px; color: #6b7280; font-family: 'Fira Code', monospace; margin-left: 8px; }
.apikey-meta { font-size: 11px; color: #4b5563; display: flex; gap: 12px; }
.apikey-empty { text-align: center; padding: 30px; color: #4b5563; font-size: 13px; }
.apikey-hint { font-size: 12px; margin-top: 4px; }

.guide-list { padding-left: 20px; font-size: 13px; color: #8b8fa3; line-height: 2.2; }
.guide-list strong { color: #f97316; }

.not-live-banner { display: flex; align-items: center; gap: 14px; padding: 16px 20px; margin-bottom: 20px; background: rgba(234,179,8,0.08); border: 1px solid rgba(234,179,8,0.25); border-radius: 12px; }
.not-live-icon { font-size: 32px; flex-shrink: 0; }
.not-live-title { font-size: 16px; font-weight: 700; color: #eab308; }
.not-live-desc { font-size: 13px; color: #a3a3a3; margin-top: 2px; }
</style>

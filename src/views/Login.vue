<template>
  <div class="login-page">
    <!-- 粒子背景 -->
    <canvas ref="particleCanvas" class="particle-bg"></canvas>

    <!-- 光效装饰 -->
    <div class="ai-orbs">
      <div class="orb orb-1"></div>
      <div class="orb orb-2"></div>
    </div>

    <div class="login-container">
      <!-- 关闭按钮 -->
      <button class="close-btn" @click="skipLogin" title="直接使用，不登录">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>

      <!-- 未上线提示 -->
      <div class="not-live-bar">
        <span>🚧 此功能未上线，登录、注册功能正在开发中，敬请期待</span>
      </div>

      <!-- 左侧品牌 -->
      <div class="brand-section">
        <div class="brand-content">
          <div class="brand-logo">🦞</div>
          <h1 class="brand-title">Micro<span class="brand-i">i</span> OpenClaw</h1>
          <p class="brand-subtitle">吾码小龙虾 · AI 网关桌面管理工具</p>
          <div class="brand-features">
            <div class="feature-item" v-for="f in features" :key="f"><span class="feature-dot"></span><span>{{ f }}</span></div>
          </div>
        </div>
      </div>

      <!-- 右侧登录卡片 -->
      <div class="login-section">
        <div class="login-card">
          <div class="card-glow"></div>
          <div class="login-header">
            <h2 class="login-title">{{ loginMode === 'wechat' ? '微信扫码登录' : '手机号登录' }}</h2>
            <p class="login-desc">登录后免费获得每日 AI 对话额度</p>
          </div>

          <!-- 模式切换 -->
          <div class="mode-switcher">
            <button :class="['mode-btn', { active: loginMode === 'phone' }]" @click="loginMode = 'phone'">📱 手机号登录</button>
            <button :class="['mode-btn', { active: loginMode === 'wechat' }]" @click="loginMode = 'wechat'">💬 微信扫码</button>
          </div>

          <!-- 手机号表单 -->
          <div v-show="loginMode === 'phone'" class="phone-form">
            <div class="input-group">
              <span class="input-icon">📱</span>
              <input v-model="phone" type="tel" placeholder="请输入手机号" maxlength="11" class="login-input" @keyup.enter="handleLogin" />
            </div>
            <div class="input-group captcha-group">
              <span class="input-icon">🔒</span>
              <input v-model="captchaValue" type="text" placeholder="图形验证码" maxlength="6" class="login-input captcha-input" @keyup.enter="handleLogin" />
              <div class="captcha-img-wrapper" @click="refreshCaptcha">
                <img v-if="captchaImgSrc" :src="captchaImgSrc" alt="验证码" class="captcha-img" title="点击刷新" />
                <div v-else class="captcha-loading">加载中...</div>
              </div>
            </div>
            <div class="input-group">
              <span class="input-icon">💬</span>
              <input v-model="smsCode" type="text" placeholder="短信验证码" maxlength="6" class="login-input sms-input" @keyup.enter="handleLogin" />
              <button class="sms-btn" :disabled="smsCooldown > 0 || !phone" @click="sendSmsCode">
                {{ smsCooldown > 0 ? smsCooldown + 's' : '获取验证码' }}
              </button>
            </div>
            <button class="login-btn" :class="{ loading: isLogging }" :disabled="isLogging" @click="handleLogin">
              {{ isLogging ? '登录中...' : '登录 / 注册' }}
            </button>
            <p class="login-tip">未注册的手机号将自动创建账户</p>
          </div>

          <!-- 微信扫码区 -->
          <div v-show="loginMode === 'wechat'" class="wechat-login">
            <div class="qr-placeholder">
              <div class="qr-icon">📱</div>
              <p>微信扫码登录</p>
              <p class="qr-sub">请使用微信扫一扫</p>
            </div>
          </div>

          <!-- 跳过登录 -->
          <div class="skip-login">
            <button class="skip-btn" @click="skipLogin">⏩ 跳过登录，直接使用</button>
          </div>

          <div class="agreement">
            登录即表示同意 <a href="javascript:void(0)">《用户协议》</a> 和 <a href="javascript:void(0)">《隐私政策》</a>
          </div>
        </div>
      </div>
    </div>

    <!-- Toast -->
    <Transition name="toast-fade">
      <div v-if="toastMsg" :class="['toast', toastType]">{{ toastMsg }}</div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'

const API_BASE = 'https://api.microi.net'
const router = useRouter()

const loginMode = ref('phone')
const phone = ref('')
const captchaValue = ref('')
const smsCode = ref('')
const captchaImgSrc = ref('')
const captchaId = ref('')
const smsCooldown = ref(0)
const isLogging = ref(false)
const toastMsg = ref('')
const toastType = ref('info')
const particleCanvas = ref(null)
let smsTimer = null
let animFrame = null

const features = [
  '登录即送每日 1000 免费 AI 对话额度',
  '支持 DeepSeek / GPT-4o / Claude 等主流模型',
  'Agent 模式 · AI 可执行命令、读写文件',
  '开源免费 · 可私有部署'
]

function showToast(msg, type = 'info') {
  toastMsg.value = msg
  toastType.value = type
  setTimeout(() => { toastMsg.value = '' }, 3000)
}

async function refreshCaptcha() {
  try {
    const resp = await fetch(API_BASE + '/api/Captcha/GetCaptcha?OsClient=OpenClaw&t=' + Date.now())
    if (!resp.ok) throw new Error('Failed')
    const cid = resp.headers.get('captchaid')
    if (cid) captchaId.value = cid
    const blob = await resp.blob()
    captchaImgSrc.value = URL.createObjectURL(blob)
  } catch { captchaImgSrc.value = '' }
}

async function sendSmsCode() {
  if (!phone.value || phone.value.length !== 11) {
    showToast('请输入正确的11位手机号', 'error'); return
  }
  if (!captchaValue.value) {
    showToast('请先输入图形验证码', 'error'); return
  }
  try {
    const resp = await fetch(API_BASE + '/api/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Phone: phone.value, _CaptchaId: captchaId.value, _CaptchaValue: captchaValue.value, OsClient: 'OpenClaw' })
    })
    const result = await resp.json()
    if (result.Code === 1) {
      showToast('验证码已发送', 'success')
      smsCooldown.value = 60
      smsTimer = setInterval(() => { smsCooldown.value--; if (smsCooldown.value <= 0) { clearInterval(smsTimer); smsTimer = null } }, 1000)
    } else {
      showToast(result.Msg || '发送失败', 'error')
      refreshCaptcha()
    }
  } catch { showToast('网络错误', 'error') }
}

async function handleLogin() {
  if (isLogging.value) return
  if (!phone.value || phone.value.length !== 11) { showToast('请输入正确的11位手机号', 'error'); return }
  if (!smsCode.value) { showToast('请输入短信验证码', 'error'); return }
  isLogging.value = true
  try {
    const resp = await fetch(API_BASE + '/api/SysUser/SmsLogin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Phone: phone.value, _SmsCaptchaValue: smsCode.value, OsClient: 'OpenClaw' })
    })
    const result = await resp.json()
    if (result.Code === 1) {
      showToast('登录成功！', 'success')
      const userData = result.Data || {}
      const token = userData.Token || result.DataAppend?.Token || ''
      localStorage.setItem('openclaw_user', JSON.stringify(userData))
      localStorage.setItem('openclaw_token', token)
      window.dispatchEvent(new CustomEvent('openclaw-login-success', { detail: userData }))
      setTimeout(() => router.push('/chat'), 600)
    } else {
      showToast(result.Msg || '登录失败', 'error')
      refreshCaptcha()
    }
  } catch { showToast('网络错误', 'error') }
  finally { isLogging.value = false }
}

function skipLogin() {
  localStorage.setItem('openclaw_skip_login', '1')
  router.push('/chat')
}

// 粒子动画
function initParticles() {
  const canvas = particleCanvas.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  let w, h
  const particles = []
  function resize() { w = canvas.width = canvas.offsetWidth; h = canvas.height = canvas.offsetHeight }
  function create() {
    return {
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.4,
      r: Math.random() * 2 + 0.5,
      color: ['rgba(239,68,68,', 'rgba(249,115,22,', 'rgba(251,191,36,'][Math.floor(Math.random() * 3)]
    }
  }
  resize()
  window.addEventListener('resize', resize)
  for (let i = 0; i < 50; i++) particles.push(create())
  function draw() {
    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i]
      p.x += p.vx; p.y += p.vy
      if (p.x < 0 || p.x > w) p.vx *= -1
      if (p.y < 0 || p.y > h) p.vy *= -1
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fillStyle = p.color + '0.5)'; ctx.fill()
      for (let j = i + 1; j < particles.length; j++) {
        const p2 = particles[j]
        const dist = Math.sqrt((p.x - p2.x) ** 2 + (p.y - p2.y) ** 2)
        if (dist < 100) {
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p2.x, p2.y)
          ctx.strokeStyle = p.color + (0.12 * (1 - dist / 100)) + ')'
          ctx.lineWidth = 0.5; ctx.stroke()
        }
      }
    }
    animFrame = requestAnimationFrame(draw)
  }
  draw()
}

onMounted(() => nextTick(() => { initParticles(); refreshCaptcha() }))
onUnmounted(() => { if (animFrame) cancelAnimationFrame(animFrame); if (smsTimer) clearInterval(smsTimer) })
</script>

<style scoped>
.login-page { position: relative; width: 100%; height: 100vh; background: #06060a; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.particle-bg { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; }
.ai-orbs { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.orb { position: absolute; border-radius: 50%; filter: blur(80px); }
.orb-1 { width: 300px; height: 300px; background: rgba(239,68,68,0.08); top: 10%; left: 20%; animation: float 8s ease-in-out infinite; }
.orb-2 { width: 250px; height: 250px; background: rgba(249,115,22,0.06); bottom: 15%; right: 20%; animation: float 10s ease-in-out infinite reverse; }
@keyframes float { 0%,100% { transform: translate(0,0); } 50% { transform: translate(30px,-20px); } }

.login-container { position: relative; z-index: 1; display: flex; width: 880px; max-width: 95vw; min-height: 520px; background: rgba(15,17,23,0.85); border: 1px solid rgba(255,255,255,0.06); border-radius: 20px; backdrop-filter: blur(20px); overflow: hidden; }
.close-btn { position: absolute; top: 16px; right: 16px; z-index: 10; width: 36px; height: 36px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.06); color: #8b8fa3; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; }
.close-btn:hover { background: rgba(255,255,255,0.12); color: #f0f0f5; border-color: rgba(255,255,255,0.2); transform: scale(1.1); }

.not-live-bar { position: absolute; top: 0; left: 0; right: 0; z-index: 10; text-align: center; padding: 8px 16px; background: rgba(234,179,8,0.12); border-bottom: 1px solid rgba(234,179,8,0.25); border-radius: 20px 20px 0 0; font-size: 13px; color: #eab308; font-weight: 600; }

.brand-section { flex: 0 0 340px; padding: 48px 36px; display: flex; align-items: center; background: linear-gradient(135deg, rgba(239,68,68,0.06), rgba(249,115,22,0.04)); border-right: 1px solid rgba(255,255,255,0.04); }
.brand-logo { font-size: 56px; margin-bottom: 12px; }
.brand-title { font-size: 24px; font-weight: 800; color: #f0f0f5; margin: 0 0 4px; }
.brand-i { color: #f97316; }
.brand-subtitle { font-size: 13px; color: #6b7280; margin: 0 0 24px; }
.brand-features { display: flex; flex-direction: column; gap: 10px; }
.feature-item { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #8b8fa3; }
.feature-dot { width: 4px; height: 4px; border-radius: 50%; background: #f97316; flex-shrink: 0; }

.login-section { flex: 1; display: flex; align-items: center; justify-content: center; padding: 32px; }
.login-card { width: 100%; max-width: 360px; position: relative; }
.card-glow { position: absolute; top: -1px; left: 20%; right: 20%; height: 2px; background: linear-gradient(90deg, transparent, #f97316, transparent); }

.login-header { margin-bottom: 20px; }
.login-title { font-size: 20px; font-weight: 700; color: #f0f0f5; margin: 0 0 6px; }
.login-desc { font-size: 13px; color: #22c55e; margin: 0; font-weight: 500; }

.mode-switcher { display: flex; gap: 8px; margin-bottom: 20px; }
.mode-btn { flex: 1; padding: 8px; border: 1px solid rgba(255,255,255,0.08); background: transparent; color: #6b7280; border-radius: 8px; cursor: pointer; font-size: 13px; transition: all 0.2s; }
.mode-btn.active { background: rgba(249,115,22,0.1); color: #f97316; border-color: rgba(249,115,22,0.3); }

.input-group { display: flex; align-items: center; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 0 12px; margin-bottom: 12px; transition: border-color 0.2s; }
.input-group:focus-within { border-color: rgba(249,115,22,0.4); }
.input-icon { font-size: 16px; margin-right: 8px; }
.login-input { flex: 1; background: none; border: none; outline: none; color: #d0d4e0; font-size: 14px; padding: 12px 0; }
.login-input::placeholder { color: #4b5563; }
.captcha-group { gap: 8px; }
.captcha-input { flex: 1; }
.captcha-img-wrapper { cursor: pointer; height: 36px; min-width: 90px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,0.06); border-radius: 6px; overflow: hidden; }
.captcha-img { height: 100%; }
.captcha-loading { font-size: 11px; color: #6b7280; }
.sms-input { flex: 1; }
.sms-btn { background: none; border: none; color: #f97316; font-size: 13px; cursor: pointer; white-space: nowrap; padding: 0 4px; font-weight: 600; }
.sms-btn:disabled { color: #4b5563; cursor: not-allowed; }

.login-btn { width: 100%; padding: 12px; border: none; border-radius: 10px; background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer; transition: all 0.2s; margin-top: 4px; }
.login-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 16px rgba(249,115,22,0.3); }
.login-btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }
.login-tip { font-size: 11px; color: #4b5563; text-align: center; margin-top: 10px; }

.wechat-login { text-align: center; padding: 30px 0; }
.qr-placeholder { padding: 30px; }
.qr-icon { font-size: 48px; margin-bottom: 12px; }
.qr-placeholder p { color: #6b7280; font-size: 14px; margin: 4px 0; }
.qr-sub { font-size: 12px !important; color: #4b5563 !important; }

.skip-login { text-align: center; margin: 16px 0 12px; }
.skip-btn { background: rgba(249,115,22,0.08); border: 1px solid rgba(249,115,22,0.25); color: #f97316; padding: 10px 24px; border-radius: 10px; cursor: pointer; font-size: 14px; font-weight: 600; transition: all 0.2s; width: 100%; }
.skip-btn:hover { background: rgba(249,115,22,0.15); border-color: rgba(249,115,22,0.4); transform: translateY(-1px); box-shadow: 0 4px 12px rgba(249,115,22,0.15); }

.agreement { font-size: 11px; color: #4b5563; text-align: center; }
.agreement a { color: #f97316; text-decoration: none; }

.toast { position: fixed; top: 20px; left: 50%; transform: translateX(-50%); padding: 10px 20px; border-radius: 8px; font-size: 13px; z-index: 9999; backdrop-filter: blur(10px); }
.toast.success { background: rgba(34,197,94,0.9); color: #fff; }
.toast.error { background: rgba(239,68,68,0.9); color: #fff; }
.toast.info { background: rgba(59,130,246,0.9); color: #fff; }
.toast-fade-enter-active, .toast-fade-leave-active { transition: all 0.3s; }
.toast-fade-enter-from, .toast-fade-leave-to { opacity: 0; transform: translateX(-50%) translateY(-10px); }
</style>

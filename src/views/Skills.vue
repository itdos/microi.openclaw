<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="title">⚡ 技能管理</h1>
        <p class="subtitle">管理 AI Agent 的工具能力：系统命令、浏览器、网页搜索、记忆等</p>
      </div>
      <el-button class="btn-ghost" @click="loadSkills">🔄 刷新</el-button>
    </div>

    <!-- ========== 内置技能 ========== -->
    <div class="section">
      <h3 class="section-title">🔧 内置技能</h3>
      <p class="section-desc">OpenClaw 原生提供的 Agent 能力，更改后需重启 Gateway 生效</p>
      <div class="skill-grid">
        <div v-for="s in builtinSkills" :key="s.id" class="skill-card">
          <div class="skill-icon">{{ s.icon }}</div>
          <div class="skill-body">
            <div class="skill-name">{{ s.name }}</div>
            <div class="skill-desc">{{ s.desc }}</div>
            <div class="skill-control">
              <template v-if="s.isBrowserSkill">
                <el-switch :model-value="s.enabled" @change="v => updateSkill(s.id, v ? 'enabled' : 'disabled')" />
                <span class="skill-val">{{ s.enabled ? '已启用' : '已禁用' }}</span>
              </template>
              <template v-else-if="s.values">
                <el-select :model-value="s.value" @change="v => updateSkill(s.id, v)" class="skill-select" size="small">
                  <el-option v-for="val in s.values" :key="val" :label="s.valueLabels[val]" :value="val" />
                </el-select>
              </template>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ========== 可安装技能（插件） ========== -->
    <div class="section">
      <h3 class="section-title">🛒 技能市场</h3>
      <p class="section-desc">通过安装插件扩展 AI 的工具能力，安装后重启 Gateway 即可使用</p>
      <div class="skill-grid">
        <div v-for="s in installableSkills" :key="s.id" class="skill-card" :class="{ installed: s.installed }">
          <div class="skill-icon">{{ s.icon }}</div>
          <div class="skill-body">
            <div class="skill-name">
              {{ s.name }}
              <span v-if="s.installed" class="tag-installed">已安装</span>
            </div>
            <div class="skill-desc">{{ s.desc }}</div>
            <div class="skill-pkg">{{ s.pluginName }}</div>
            <div class="skill-control">
              <el-button
                v-if="!s.installed"
                class="btn-glow"
                size="small"
                :loading="installing === s.pluginName"
                @click="installSkill(s)"
              >📥 安装</el-button>
              <span v-else class="tag-ok">✅ 已启用</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 手动安装技能插件 -->
    <div class="section">
      <h3 class="section-title">🔧 手动安装技能插件</h3>
      <p class="section-desc">输入 npm 包名安装自定义技能插件，安装后重启 Gateway 即可使用</p>
      <div class="manual-install">
        <el-input v-model="manualSkillPkg" class="manual-input" placeholder="输入包名，如 @ollama/openclaw-web-search" />
        <el-button class="btn-glow" :loading="!!manualSkillPkg.trim() && installing === manualSkillPkg" @click="installManualSkill" :disabled="!manualSkillPkg.trim()">📥 安装</el-button>
      </div>
    </div>

    <!-- 安装日志 -->
    <div class="section" v-if="installLog.length">
      <h3 class="section-title">📋 安装日志</h3>
      <div class="install-log">
        <div v-for="(line, i) in installLog" :key="i" :class="'log-line ' + line.type">{{ line.text }}</div>
      </div>
    </div>

    <!-- 说明 -->
    <div class="section tip-section">
      <h3 class="section-title">💡 技能 vs 插件</h3>
      <ul class="tip-list">
        <li><strong>技能 (Skill)</strong> = AI Agent 的工具能力。例如AI能搜索网页、能读写文件、能控制浏览器</li>
        <li><strong>插件 (Plugin)</strong> = 消息渠道集成。例如微信机器人、飞书、Discord 等消息平台接入</li>
        <li>部分技能通过安装插件来获得（如网页搜索），安装后自动注册为 Agent 工具</li>
        <li>内置技能由 openclaw.json 的 <code>commands</code> 字段控制，更改后重启 Gateway 生效</li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import { ref, onActivated } from 'vue'
import { ElMessage } from 'element-plus'

const builtinSkills = ref([])
const installableSkills = ref([])
const installing = ref('')
const installLog = ref([])
const manualSkillPkg = ref('')

async function loadSkills() {
  try {
    const res = await fetch('/api/skills')
    const data = await res.json()
    if (data.success) {
      builtinSkills.value = data.builtin || []
      installableSkills.value = data.installable || []
    }
  } catch (e) {
    ElMessage.error('加载技能列表失败: ' + e.message)
  }
}

async function updateSkill(id, value) {
  try {
    const res = await fetch(`/api/skills/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success('技能设置已更新，重启 Gateway 后生效')
      await loadSkills()
    } else {
      ElMessage.error(data.message || '更新失败')
    }
  } catch (e) {
    ElMessage.error('更新失败: ' + e.message)
  }
}

async function installSkill(skill) {
  installing.value = skill.pluginName
  installLog.value.push({ type: 'info', text: `[开始] 正在安装技能插件 ${skill.pluginName}...` })
  try {
    const res = await fetch('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: skill.pluginName })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(`${skill.name} 安装成功，重启 Gateway 后可用`)
      installLog.value.push({ type: 'success', text: `[完成] ${skill.name} 安装成功` })
      await loadSkills()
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

async function installManualSkill() {
  const name = manualSkillPkg.value.trim()
  if (!name) return
  installing.value = name
  installLog.value.push({ type: 'info', text: `[开始] 正在安装 ${name}...` })
  try {
    const res = await fetch('/api/plugins/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    })
    const data = await res.json()
    if (data.success) {
      ElMessage.success(`${name} 安装成功，重启 Gateway 后可用`)
      installLog.value.push({ type: 'success', text: `[完成] ${name} 安装成功` })
      manualSkillPkg.value = ''
      await loadSkills()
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

onActivated(() => loadSkills())
</script>

<style scoped>
.page { padding: 24px 28px; }
.page-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; }
.title { font-size: 22px; font-weight: 700; color: #f0f0f5; margin: 0; }
.subtitle { font-size: 13px; color: #6b7280; margin-top: 4px; }
.btn-ghost { background: rgba(255,255,255,0.04) !important; color: #8b8fa3 !important; border: 1px solid rgba(255,255,255,0.08) !important; border-radius: 10px !important; }
.btn-glow { background: linear-gradient(135deg, #ef4444, #f97316) !important; color: #fff !important; border: none !important; border-radius: 10px !important; font-weight: 600; }

.section { margin-bottom: 24px; }
.section-title { font-size: 14px; font-weight: 600; color: #d0d4e0; margin-bottom: 6px; }
.section-desc { font-size: 12px; color: #6b7280; margin-bottom: 14px; }

.skill-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 12px; }
.skill-card { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 16px; display: flex; gap: 14px; transition: all 0.2s; }
.skill-card:hover { border-color: rgba(255,255,255,0.12); }
.skill-card.installed { border-color: rgba(34,197,94,0.15); }
.skill-icon { font-size: 32px; flex-shrink: 0; line-height: 1; }
.skill-body { flex: 1; min-width: 0; }
.skill-name { font-size: 14px; font-weight: 600; color: #e0e4f0; margin-bottom: 4px; display: flex; align-items: center; gap: 8px; }
.skill-desc { font-size: 12px; color: #8b8fa3; line-height: 1.5; margin-bottom: 8px; }
.skill-pkg { font-size: 11px; color: #4b5563; margin-bottom: 6px; font-family: monospace; }
.skill-control { display: flex; align-items: center; gap: 8px; }
.skill-val { font-size: 12px; color: #6b7280; }
.skill-select { width: 180px; }
:deep(.skill-select .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; }

.tag-installed { font-size: 11px; background: rgba(34,197,94,0.12); color: #22c55e; padding: 1px 8px; border-radius: 4px; font-weight: 500; }
.tag-ok { color: #22c55e; font-size: 13px; }

.install-log { background: rgba(0,0,0,0.3); border-radius: 8px; padding: 12px; max-height: 200px; overflow-y: auto; font-family: monospace; font-size: 12px; }
.log-line { padding: 2px 0; color: #8b8fa3; }
.log-line.success { color: #22c55e; }
.log-line.error { color: #ef4444; }
.log-line.info { color: #6b7280; }

.tip-section { background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.06); border-radius: 12px; padding: 18px; }
.tip-list { color: #8b8fa3; font-size: 13px; line-height: 1.8; padding-left: 20px; margin: 0; }
.tip-list code { background: rgba(255,255,255,0.06); padding: 1px 6px; border-radius: 4px; font-size: 12px; color: #f97316; }

.manual-install { display: flex; gap: 12px; align-items: center; }
.manual-input { max-width: 400px; }
:deep(.manual-input .el-input__wrapper) { background: rgba(255,255,255,0.04) !important; border: 1px solid rgba(255,255,255,0.08) !important; box-shadow: none !important; border-radius: 8px !important; color: #d0d4e0 !important; }
</style>

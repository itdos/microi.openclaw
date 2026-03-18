/**
 * Skill（技能）管理路由
 * Skill 是 AI Agent 的工具能力，与 Plugin（消息渠道插件）不同
 * - 内置技能：OpenClaw 原生能力（文件操作、Shell、浏览器等）
 * - 插件技能：通过 npm 安装的扩展插件提供的额外工具
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const { OPENCLAW_HOME } = require('../utils')
const { readAppConfig, saveAppConfig } = require('../app-config')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

function readOpenClawConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return {}
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'))
  } catch { return {} }
}

function saveOpenClawConfig(cfg) {
  fs.mkdirSync(OPENCLAW_HOME, { recursive: true })
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8')
}

/**
 * 内置技能注册表
 * 这些技能由 OpenClaw 原生提供，通过 openclaw.json 的 commands 字段控制
 */
const BUILTIN_SKILLS = [
  {
    id: 'native-commands',
    name: '系统命令执行',
    icon: '💻',
    desc: 'AI 可以执行 Shell 命令（ls、cat、grep 等），完成文件管理和系统操作',
    category: 'system',
    configKey: 'native',
    values: ['auto', 'allow', 'deny'],
    valueLabels: { auto: '自动（推荐）', allow: '始终允许', deny: '禁止' }
  },
  {
    id: 'native-skills',
    name: '原生技能包',
    icon: '⚡',
    desc: '内置工具集：文件读写、目录操作、代码搜索、进程管理等 Agent 级能力',
    category: 'system',
    configKey: 'nativeSkills',
    values: ['auto', 'allow', 'deny'],
    valueLabels: { auto: '自动（推荐）', allow: '始终允许', deny: '禁止' }
  },
  {
    id: 'browser',
    name: '网页浏览器',
    icon: '🌐',
    desc: 'AI 控制 Chromium 浏览器执行网页操作（自动登录、发文章、抓取数据等）',
    category: 'tool',
    configKey: '_browser',
    isBrowserSkill: true
  },
  {
    id: 'compaction',
    name: '上下文压缩',
    icon: '📦',
    desc: '长对话自动压缩历史消息，保持 AI 在有限上下文窗口内的记忆连贯性',
    category: 'system',
    configKey: '_compaction',
    isCompactionSkill: true,
    values: ['safeguard', 'always', 'never'],
    valueLabels: { safeguard: '安全模式（推荐）', always: '始终压缩', never: '不压缩' }
  }
]

/**
 * 插件提供的技能列表
 * 扫描已安装插件中带有 skill 声明的插件
 */
const INSTALLABLE_SKILLS = [
  {
    id: 'web-search',
    name: '网页搜索',
    icon: '🔍',
    desc: 'AI 在对话中实时搜索互联网获取最新信息（Ollama 出品）',
    category: 'tool',
    pluginName: '@ollama/openclaw-web-search',
    isPlugin: true
  },
  {
    id: 'memory',
    name: '持久记忆',
    icon: '🧠',
    desc: 'AI 跨会话长期记忆，记住用户偏好、历史对话要点',
    category: 'tool',
    pluginName: '@memwyre/openclaw-plugin',
    isPlugin: true
  },
  {
    id: 'seo-tools',
    name: 'SEO 分析',
    icon: '📈',
    desc: 'AI SEO 关键词分析、网站优化建议',
    category: 'tool',
    pluginName: '@agentseo/openclaw-plugin',
    isPlugin: true
  }
]

/** 检查插件是否已安装 */
function isPluginInstalled(pluginName) {
  const extDir = path.join(OPENCLAW_HOME, 'extensions')
  if (!fs.existsSync(extDir)) return false
  // 从插件包名推断目录名
  const shortName = pluginName.split('/').pop().replace(/^openclaw-/, '')
  for (const name of fs.readdirSync(extDir)) {
    if (name === shortName || name === pluginName) return true
    // 检查 package.json 的 name 字段
    const pkgPath = path.join(extDir, name, 'package.json')
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
        if (pkg.name === pluginName) return true
      } catch {}
    }
  }
  return false
}

// GET /api/skills - 获取全部技能列表及其状态
router.get('/', (req, res) => {
  try {
    const clawCfg = readOpenClawConfig()
    const commands = clawCfg.commands || {}
    const browserCfg = clawCfg.browser || {}
    const compaction = clawCfg.agents?.defaults?.compaction?.mode || 'safeguard'

    // 内置技能 + 当前值
    const builtins = BUILTIN_SKILLS.map(s => {
      let value, enabled
      if (s.isBrowserSkill) {
        enabled = browserCfg.enabled !== false
        value = enabled ? 'enabled' : 'disabled'
      } else if (s.isCompactionSkill) {
        value = compaction
        enabled = compaction !== 'never'
      } else {
        value = commands[s.configKey] || 'auto'
        enabled = value !== 'deny'
      }
      return { ...s, value, enabled }
    })

    // 可安装技能（标记已安装状态）
    const installable = INSTALLABLE_SKILLS.map(s => ({
      ...s,
      installed: isPluginInstalled(s.pluginName),
      enabled: isPluginInstalled(s.pluginName)
    }))

    res.json({ success: true, builtin: builtins, installable })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

// PUT /api/skills/:id - 更新内置技能设置
router.put('/:id', (req, res) => {
  try {
    const { id } = req.params
    const { value } = req.body

    const skill = BUILTIN_SKILLS.find(s => s.id === id)
    if (!skill) return res.json({ success: false, message: '未知技能' })

    const clawCfg = readOpenClawConfig()

    if (skill.isBrowserSkill) {
      clawCfg.browser = clawCfg.browser || {}
      clawCfg.browser.enabled = value !== 'disabled'
    } else if (skill.isCompactionSkill) {
      clawCfg.agents = clawCfg.agents || {}
      clawCfg.agents.defaults = clawCfg.agents.defaults || {}
      clawCfg.agents.defaults.compaction = { mode: value }
    } else {
      clawCfg.commands = clawCfg.commands || {}
      clawCfg.commands[skill.configKey] = value
    }

    saveOpenClawConfig(clawCfg)

    if (global.broadcastLog) global.broadcastLog(`[Skills] 技能 [${skill.name}] 已设置为 ${value}`)
    res.json({ success: true })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

module.exports = router

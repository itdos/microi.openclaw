/**
 * 定时任务调度引擎
 * 基于 node-cron 实现，支持多步骤任务、变量传递、日志推送
 */
const cron = require('node-cron')
const fs = require('fs')
const path = require('path')
const { CONFIG_DIR } = require('../app-config')

const TASKS_FILE = path.join(CONFIG_DIR, 'tasks.json')
const LOGS_DIR = path.join(CONFIG_DIR, 'task-logs')

/** 已注册的 cron 实例 { taskId: CronTask } */
const cronJobs = {}

/** 当前正在执行的任务 { taskId: true } */
const runningTasks = {}

/** 内存日志缓冲（最近 200 条） */
const logBuffer = []
const MAX_LOG_BUFFER = 200

// ─── 数据读写 ───

function readTasks() {
  try {
    if (!fs.existsSync(TASKS_FILE)) return []
    return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf-8'))
  } catch { return [] }
}

function saveTasks(tasks) {
  fs.mkdirSync(path.dirname(TASKS_FILE), { recursive: true })
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2), 'utf-8')
}

function appendLog(entry) {
  logBuffer.push(entry)
  if (logBuffer.length > MAX_LOG_BUFFER) logBuffer.shift()
  // 持久化到日志文件
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true })
    const dateKey = new Date().toISOString().slice(0, 10)
    const logFile = path.join(LOGS_DIR, `${dateKey}.json`)
    let logs = []
    try { logs = JSON.parse(fs.readFileSync(logFile, 'utf-8')) } catch {}
    logs.push(entry)
    // 单日最多保留 500 条
    if (logs.length > 500) logs = logs.slice(-500)
    fs.writeFileSync(logFile, JSON.stringify(logs, null, 2), 'utf-8')
  } catch {}
  // WebSocket 广播
  if (global.broadcastTaskLog) global.broadcastTaskLog(entry)
}

// ─── 变量模板替换 ───

function replaceVars(str, vars) {
  if (typeof str !== 'string') return str
  return str.replace(/\{\{(\w+(?:\.\w+)*)\}\}/g, (_, key) => {
    const parts = key.split('.')
    let val = vars
    for (const p of parts) {
      if (val == null) return ''
      val = val[p]
    }
    return val == null ? '' : String(val)
  })
}

function replaceVarsDeep(obj, vars) {
  if (typeof obj === 'string') return replaceVars(obj, vars)
  if (Array.isArray(obj)) return obj.map(v => replaceVarsDeep(v, vars))
  if (obj && typeof obj === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(obj)) out[k] = replaceVarsDeep(v, vars)
    return out
  }
  return obj
}

// ─── 步骤执行器注册 ───

const executors = {}

function registerExecutor(type, fn) {
  executors[type] = fn
}

// ─── 任务执行 ───

async function executeTask(task) {
  if (runningTasks[task.id]) {
    appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'warn', message: '任务正在执行中，跳过本次触发' })
    return
  }
  runningTasks[task.id] = true
  const startTime = Date.now()
  const vars = {}

  appendLog({ taskId: task.id, taskName: task.name, time: startTime, level: 'info', message: `▶ 开始执行「${task.name}」(共 ${task.steps.length} 步)` })

  let success = true
  let retries = 0
  const maxRetries = task.maxRetries || 0

  while (true) {
    success = true
    for (let i = 0; i < task.steps.length; i++) {
      const step = task.steps[i]
      const stepConfig = replaceVarsDeep(step.config || {}, vars)
      const executor = executors[step.type]

      if (!executor) {
        appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'error', message: `[Step ${i + 1}/${task.steps.length}] 未知步骤类型: ${step.type}` })
        success = false
        break
      }

      // 条件步骤
      if (step.type === 'condition') {
        const condResult = await executor(stepConfig, vars)
        if (!condResult?.pass) {
          appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'info', message: `[Step ${i + 1}/${task.steps.length}] 条件不满足，跳过后续步骤` })
          break
        }
        continue
      }

      appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'info', message: `[Step ${i + 1}/${task.steps.length}] 执行: ${step.name || step.type}` })

      try {
        const result = await Promise.race([
          executor(stepConfig, vars),
          new Promise((_, rej) => setTimeout(() => rej(new Error('步骤超时')), task.stepTimeout || 120000))
        ])
        // 存储输出变量
        if (step.outputVar && result) {
          vars[step.outputVar] = result
        }
        appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'success', message: `[Step ${i + 1}/${task.steps.length}] ✅ 完成` })

        // delay 步骤
        if (step.type === 'delay') continue
      } catch (err) {
        appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'error', message: `[Step ${i + 1}/${task.steps.length}] ❌ 失败: ${err.message}` })
        success = false
        break
      }
    }

    if (success || retries >= maxRetries) break
    retries++
    appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'warn', message: `任务失败，正在重试 (${retries}/${maxRetries})...` })
    await new Promise(r => setTimeout(r, 3000))
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
  appendLog({
    taskId: task.id, taskName: task.name, time: Date.now(),
    level: success ? 'success' : 'error',
    message: success ? `✅ 任务完成，耗时 ${elapsed}s` : `❌ 任务失败，耗时 ${elapsed}s`
  })

  // 更新任务状态
  const tasks = readTasks()
  const idx = tasks.findIndex(t => t.id === task.id)
  if (idx >= 0) {
    tasks[idx].lastRunAt = Date.now()
    tasks[idx].lastRunStatus = success ? 'success' : 'failed'
    tasks[idx].runCount = (tasks[idx].runCount || 0) + 1
    saveTasks(tasks)
  }

  delete runningTasks[task.id]
}

// ─── Cron 管理 ───

function scheduleTask(task) {
  unscheduleTask(task.id)
  if (!task.enabled || !task.cron) return
  if (!cron.validate(task.cron)) {
    appendLog({ taskId: task.id, taskName: task.name, time: Date.now(), level: 'error', message: `无效的 cron 表达式: ${task.cron}` })
    return
  }
  cronJobs[task.id] = cron.schedule(task.cron, () => {
    // 获取最新任务数据
    const tasks = readTasks()
    const latest = tasks.find(t => t.id === task.id)
    if (latest && latest.enabled) executeTask(latest)
  })
}

function unscheduleTask(taskId) {
  if (cronJobs[taskId]) {
    cronJobs[taskId].stop()
    delete cronJobs[taskId]
  }
}

/** 初始化：加载所有已启用任务 */
function init() {
  const tasks = readTasks()
  let count = 0
  for (const task of tasks) {
    if (task.enabled) {
      scheduleTask(task)
      count++
    }
  }
  if (count > 0) {
    appendLog({ taskId: '_system', taskName: '系统', time: Date.now(), level: 'info', message: `调度引擎已启动，加载 ${count} 个定时任务` })
  }
}

// ─── 任务模板 ───

const TASK_TEMPLATES = [
  {
    id: 'tpl_ai_article',
    name: '📝 AI 写文章 + 推送通知',
    desc: '每天定时让 AI 生成技术文章并推送到消息平台',
    cron: '0 9 * * *',
    cronDesc: '每天 09:00',
    steps: [
      {
        type: 'ai-generate',
        name: 'AI 生成文章',
        config: { prompt: '请写一篇关于 Node.js 性能优化的技术博客，1500字左右，包含代码示例和实践建议。文章要有标题，结构清晰。' },
        outputVar: 'article'
      },
      {
        type: 'channel-notify',
        name: '推送到消息平台',
        config: { platform: 'feishu', message: '📝 今日 AI 文章已生成:\n\n{{article}}' }
      }
    ]
  },
  {
    id: 'tpl_daily_report',
    name: '📊 每日 AI 摘要报告',
    desc: '每天下班前 AI 生成当日工作摘要并推送',
    cron: '0 17 * * 1-5',
    cronDesc: '工作日 17:00',
    steps: [
      {
        type: 'ai-generate',
        name: 'AI 生成日报',
        config: { prompt: '请生成一份今日 AI 技术动态摘要，包含 3-5 条最新资讯要点，每条不超过 100 字。格式简洁，适合快速阅读。' },
        outputVar: 'report'
      },
      {
        type: 'channel-notify',
        name: '推送日报',
        config: { platform: 'feishu', message: '📊 今日 AI 快报:\n\n{{report}}' }
      }
    ]
  },
  {
    id: 'tpl_health_check',
    name: '🔍 定时健康检查',
    desc: '每隔 30 分钟请求 URL 检查服务是否存活',
    cron: '*/30 * * * *',
    cronDesc: '每 30 分钟',
    steps: [
      {
        type: 'http-request',
        name: '请求健康检查接口',
        config: { url: 'http://localhost:18789/health', method: 'GET' },
        outputVar: 'healthResp'
      }
    ]
  },
  {
    id: 'tpl_browser_csdn',
    name: '🌐 CSDN 发文（浏览器自动化）',
    desc: 'AI 写文章后通过有头浏览器自动发布到 CSDN（需先手动登录一次 CSDN，浏览器会记住登录状态）',
    cron: '0 10 * * *',
    cronDesc: '每天 10:00',
    steps: [
      {
        type: 'ai-generate',
        name: 'AI 生成文章',
        config: { prompt: '请写一篇原创技术博客，主题自选（前端/后端/AI/DevOps 均可），1200字左右，有代码有总结，适合 CSDN 发布。请直接输出标题和正文。' },
        outputVar: 'article'
      },
      {
        type: 'browser-action',
        name: '浏览器发布到 CSDN',
        config: { instruction: '请打开 CSDN 编辑器 (https://editor.csdn.net/md)，如果需要登录请提示用户手动登录。新建文章，将以下内容粘贴到编辑器中，设置好标题和标签后发布：\n\n{{article}}' }
      },
      {
        type: 'channel-notify',
        name: '发布通知',
        config: { platform: 'feishu', message: '✅ CSDN 文章已自动发布' }
      }
    ]
  },
  {
    id: 'tpl_browser_csdn_comment',
    name: '💬 CSDN 互评互赞（浏览器自动化）',
    desc: '有头浏览器自动浏览 CSDN 文章并评论点赞（需先手动登录一次 CSDN）',
    cron: '0 11 * * *',
    cronDesc: '每天 11:00',
    steps: [
      {
        type: 'browser-action',
        name: '浏览 CSDN 并评论',
        config: { instruction: '请打开 CSDN 首页 (https://www.csdn.net)，浏览推荐的技术文章（前5篇），对每篇文章：1) 阅读标题和内容摘要 2) 生成一条有见地的评论（20-50字，不要套话）3) 提交评论 4) 点赞。每篇文章之间间隔 30-60 秒，模拟真人浏览节奏。' }
      },
      {
        type: 'channel-notify',
        name: '完成通知',
        config: { platform: 'feishu', message: '✅ CSDN 互评任务完成' }
      }
    ]
  },
  {
    id: 'tpl_custom',
    name: '⚡ 自定义空白任务',
    desc: '从零开始新建一个自定义定时任务',
    cron: '0 8 * * *',
    cronDesc: '每天 08:00',
    steps: []
  }
]

module.exports = {
  readTasks,
  saveTasks,
  appendLog,
  executeTask,
  scheduleTask,
  unscheduleTask,
  registerExecutor,
  init,
  logBuffer,
  cronJobs,
  runningTasks,
  TASK_TEMPLATES,
  LOGS_DIR
}

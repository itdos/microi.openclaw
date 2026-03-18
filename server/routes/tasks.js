/**
 * 定时任务 CRUD + 控制 API
 */
const express = require('express')
const router = express.Router()
const cron = require('node-cron')
const fs = require('fs')
const path = require('path')
const engine = require('../scheduler/engine')

// GET /api/tasks — 获取所有任务
router.get('/', (req, res) => {
  const tasks = engine.readTasks()
  // 附加运行状态
  const result = tasks.map(t => ({
    ...t,
    isRunning: !!engine.runningTasks[t.id],
    isScheduled: !!engine.cronJobs[t.id]
  }))
  res.json({ success: true, tasks: result })
})

// GET /api/tasks/templates — 获取任务模板
router.get('/templates', (req, res) => {
  res.json({ success: true, templates: engine.TASK_TEMPLATES })
})

// GET /api/tasks/logs — 获取最近日志
router.get('/logs', (req, res) => {
  const { taskId, date } = req.query
  // 优先从指定日期文件读取
  if (date) {
    try {
      const logFile = path.join(engine.LOGS_DIR, `${date}.json`)
      if (fs.existsSync(logFile)) {
        let logs = JSON.parse(fs.readFileSync(logFile, 'utf-8'))
        if (taskId) logs = logs.filter(l => l.taskId === taskId)
        return res.json({ success: true, logs })
      }
    } catch {}
  }
  // 默认返回内存缓冲
  let logs = [...engine.logBuffer]
  if (taskId) logs = logs.filter(l => l.taskId === taskId)
  res.json({ success: true, logs })
})

// POST /api/tasks — 创建任务
router.post('/', (req, res) => {
  const { name, cron: cronExpr, cronDesc, steps, maxRetries, stepTimeout } = req.body
  if (!name) return res.json({ success: false, message: '任务名称不能为空' })
  if (!cronExpr || !cron.validate(cronExpr)) return res.json({ success: false, message: '无效的 cron 表达式' })

  const task = {
    id: 'task_' + Date.now(),
    name,
    enabled: true,
    cron: cronExpr,
    cronDesc: cronDesc || '',
    steps: steps || [],
    maxRetries: maxRetries || 0,
    stepTimeout: stepTimeout || 120000,
    lastRunAt: null,
    lastRunStatus: null,
    runCount: 0,
    createdAt: Date.now()
  }

  const tasks = engine.readTasks()
  tasks.push(task)
  engine.saveTasks(tasks)
  engine.scheduleTask(task)

  res.json({ success: true, task })
})

// PUT /api/tasks/:id — 更新任务
router.put('/:id', (req, res) => {
  const tasks = engine.readTasks()
  const idx = tasks.findIndex(t => t.id === req.params.id)
  if (idx < 0) return res.json({ success: false, message: '任务不存在' })

  const { name, cron: cronExpr, cronDesc, steps, enabled, maxRetries, stepTimeout } = req.body
  if (cronExpr && !cron.validate(cronExpr)) return res.json({ success: false, message: '无效的 cron 表达式' })

  if (name !== undefined) tasks[idx].name = name
  if (cronExpr !== undefined) tasks[idx].cron = cronExpr
  if (cronDesc !== undefined) tasks[idx].cronDesc = cronDesc
  if (steps !== undefined) tasks[idx].steps = steps
  if (enabled !== undefined) tasks[idx].enabled = enabled
  if (maxRetries !== undefined) tasks[idx].maxRetries = maxRetries
  if (stepTimeout !== undefined) tasks[idx].stepTimeout = stepTimeout

  engine.saveTasks(tasks)

  // 重新调度
  if (tasks[idx].enabled) {
    engine.scheduleTask(tasks[idx])
  } else {
    engine.unscheduleTask(tasks[idx].id)
  }

  res.json({ success: true, task: tasks[idx] })
})

// DELETE /api/tasks/:id — 删除任务
router.delete('/:id', (req, res) => {
  let tasks = engine.readTasks()
  const idx = tasks.findIndex(t => t.id === req.params.id)
  if (idx < 0) return res.json({ success: false, message: '任务不存在' })
  engine.unscheduleTask(req.params.id)
  tasks.splice(idx, 1)
  engine.saveTasks(tasks)
  res.json({ success: true })
})

// POST /api/tasks/:id/toggle — 启用/禁用
router.post('/:id/toggle', (req, res) => {
  const tasks = engine.readTasks()
  const idx = tasks.findIndex(t => t.id === req.params.id)
  if (idx < 0) return res.json({ success: false, message: '任务不存在' })

  tasks[idx].enabled = !tasks[idx].enabled
  engine.saveTasks(tasks)

  if (tasks[idx].enabled) {
    engine.scheduleTask(tasks[idx])
  } else {
    engine.unscheduleTask(tasks[idx].id)
  }

  res.json({ success: true, enabled: tasks[idx].enabled })
})

// POST /api/tasks/:id/run — 立即执行一次
router.post('/:id/run', (req, res) => {
  const tasks = engine.readTasks()
  const task = tasks.find(t => t.id === req.params.id)
  if (!task) return res.json({ success: false, message: '任务不存在' })
  if (engine.runningTasks[task.id]) return res.json({ success: false, message: '任务正在执行中' })

  // 异步执行
  engine.executeTask(task)
  res.json({ success: true, message: '任务已触发' })
})

module.exports = router

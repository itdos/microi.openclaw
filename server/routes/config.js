/**
 * config.yaml 读写
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const YAML = require('yaml')
const { OPENCLAW_DIR } = require('../utils')

const CONFIG_FILE = path.join(OPENCLAW_DIR, 'config.yaml')
const CONFIG_EXAMPLE = path.join(OPENCLAW_DIR, 'config.example.yaml')

// GET /api/config - 读取配置
router.get('/', (req, res) => {
  try {
    let filePath = CONFIG_FILE
    if (!fs.existsSync(filePath)) {
      filePath = CONFIG_EXAMPLE
    }
    if (!fs.existsSync(filePath)) {
      return res.json({ yaml: '', parsed: {} })
    }
    const content = fs.readFileSync(filePath, 'utf-8')
    let parsed = {}
    try { parsed = YAML.parse(content) || {} } catch { /* ignore */ }
    res.json({ yaml: content, parsed })
  } catch (e) {
    res.json({ yaml: '', parsed: {}, error: e.message })
  }
})

// POST /api/config - 保存配置
router.post('/', (req, res) => {
  try {
    const { yaml: yamlContent, config } = req.body
    let content = ''
    if (yamlContent) {
      content = yamlContent
    } else if (config) {
      // 从可视化编辑器构建 YAML
      // 先读取现有配置作为基础
      let base = {}
      if (fs.existsSync(CONFIG_FILE)) {
        try { base = YAML.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) || {} } catch { /* ignore */ }
      } else if (fs.existsSync(CONFIG_EXAMPLE)) {
        try { base = YAML.parse(fs.readFileSync(CONFIG_EXAMPLE, 'utf-8')) || {} } catch { /* ignore */ }
      }
      // 合并可视化编辑的字段
      if (config.llm) {
        base.llm = { ...base.llm, ...config.llm }
      }
      if (config.crawler) {
        base.crawler = base.crawler || {}
        if (config.crawler.urls && typeof config.crawler.urls === 'string') {
          base.crawler.urls = config.crawler.urls.split('\n').filter(Boolean)
        }
        if (config.crawler.depth) base.crawler.depth = config.crawler.depth
        if (config.crawler.interval) base.crawler.interval = config.crawler.interval
      }
      if (config.publish) {
        base.publish = { ...base.publish, ...config.publish }
      }
      if (config.schedule) {
        base.schedule = base.schedule || {}
        if (config.schedule.run_times) {
          try { base.schedule.run_times = JSON.parse(config.schedule.run_times) } catch { /* ignore */ }
        }
      }
      content = YAML.stringify(base, { indent: 2 })
    }

    if (!content) {
      return res.json({ success: false, message: '配置内容为空' })
    }

    // 备份旧配置
    if (fs.existsSync(CONFIG_FILE)) {
      fs.copyFileSync(CONFIG_FILE, CONFIG_FILE + '.bak')
    }
    fs.writeFileSync(CONFIG_FILE, content, 'utf-8')
    if (global.broadcastLog) global.broadcastLog('[INFO] 配置文件已保存')
    res.json({ success: true })
  } catch (e) {
    res.json({ success: false, message: e.message })
  }
})

module.exports = router

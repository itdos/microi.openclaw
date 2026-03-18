/**
 * 视频生成路由
 * 支持 MiniMax T2V（文生视频）等 API
 * 异步任务模型：提交 → 轮询 → 返回视频 URL
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const https = require('https')
const http = require('http')
const { OPENCLAW_HOME } = require('../utils')

const CONFIG_FILE = path.join(OPENCLAW_HOME, 'openclaw.json')

/** 视频生成 Provider 配置 */
const VIDEO_PROVIDERS = {
  minimaxi: {
    name: 'MiniMax',
    baseUrl: 'https://api.minimaxi.com/v1',
    models: [
      { id: 'video-01', name: 'Video-01（标准）', desc: '通用文生视频' },
      { id: 'video-01-live2d', name: 'Video-01-Live2D', desc: '动漫风格' },
      { id: 'T2V-01-Director', name: 'T2V-01-Director', desc: '导演模式，支持镜头语言' }
    ],
    defaultModel: 'video-01'
  }
}

/** 读取 openclaw.json 获取 provider apiKey */
function getProviderApiKey(provider) {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'))
    const prov = config.models?.providers?.[provider]
    return prov?.apiKey || ''
  } catch {
    return ''
  }
}

/** HTTPS/HTTP JSON 请求封装 */
function apiRequest(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const transport = parsed.protocol === 'https:' ? https : http
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method,
      headers
    }
    const req = transport.request(options, (res) => {
      let data = ''
      res.on('data', chunk => { data += chunk })
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(data) })
        } catch {
          resolve({ status: res.statusCode, data: { raw: data } })
        }
      })
    })
    req.on('error', reject)
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('请求超时')) })
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body))
    req.end()
  })
}

// ─── GET /api/video/providers ───
// 返回可用的视频生成 provider 及模型列表
router.get('/providers', (req, res) => {
  const providers = []
  for (const [key, prov] of Object.entries(VIDEO_PROVIDERS)) {
    const hasKey = !!getProviderApiKey(key)
    providers.push({
      id: key,
      name: prov.name,
      models: prov.models,
      defaultModel: prov.defaultModel,
      configured: hasKey
    })
  }
  res.json({ success: true, providers })
})

// ─── POST /api/video/generate ───
// 提交视频生成任务
router.post('/generate', async (req, res) => {
  const { prompt, provider = 'minimaxi', model, resolution } = req.body
  if (!prompt || typeof prompt !== 'string' || prompt.length > 2000) {
    return res.status(400).json({ success: false, message: '请输入有效的视频描述（最多 2000 字）' })
  }

  const provConfig = VIDEO_PROVIDERS[provider]
  if (!provConfig) {
    return res.status(400).json({ success: false, message: `不支持的 provider: ${provider}` })
  }

  const apiKey = getProviderApiKey(provider)
  if (!apiKey) {
    return res.status(400).json({
      success: false,
      message: `请先在「配置编辑」中设置 ${provConfig.name} 的 API Key`
    })
  }

  try {
    if (provider === 'minimaxi') {
      const result = await generateMiniMax(apiKey, provConfig.baseUrl, model || provConfig.defaultModel, prompt, resolution)
      res.json(result)
    } else {
      res.status(400).json({ success: false, message: '暂不支持该 provider' })
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message })
  }
})

// ─── GET /api/video/status/:taskId ───
// 查询视频生成任务状态
router.get('/status/:taskId', async (req, res) => {
  const { taskId } = req.params
  const { provider = 'minimaxi' } = req.query

  if (!taskId || !/^[a-zA-Z0-9_-]+$/.test(taskId)) {
    return res.status(400).json({ success: false, message: '无效的任务 ID' })
  }

  const provConfig = VIDEO_PROVIDERS[provider]
  if (!provConfig) return res.status(400).json({ success: false, message: '不支持的 provider' })

  const apiKey = getProviderApiKey(provider)
  if (!apiKey) return res.status(400).json({ success: false, message: 'API Key 未配置' })

  try {
    if (provider === 'minimaxi') {
      const result = await queryMiniMax(apiKey, provConfig.baseUrl, taskId)
      res.json(result)
    } else {
      res.status(400).json({ success: false, message: '暂不支持该 provider' })
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message })
  }
})

// ═══════════════════════════════
// MiniMax 视频生成实现
// ═══════════════════════════════

async function generateMiniMax(apiKey, baseUrl, model, prompt, resolution) {
  const body = { model, prompt }
  // MiniMax T2V-01-Director 支持分辨率选项
  if (resolution) body.resolution = resolution

  const { status, data } = await apiRequest('POST', `${baseUrl}/video_generation`, {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`
  }, body)

  if (data.base_resp?.status_code !== 0 && status >= 400) {
    throw new Error(data.base_resp?.status_msg || data.error?.message || `API 错误 (${status})`)
  }

  return {
    success: true,
    taskId: data.task_id,
    status: 'Processing',
    message: '视频生成任务已提交'
  }
}

async function queryMiniMax(apiKey, baseUrl, taskId) {
  const { status, data } = await apiRequest('GET',
    `${baseUrl}/query/video_generation?task_id=${encodeURIComponent(taskId)}`, {
      'Authorization': `Bearer ${apiKey}`
    })

  if (status >= 400) {
    throw new Error(data.base_resp?.status_msg || `查询失败 (${status})`)
  }

  const taskStatus = data.status || 'Unknown'
  const result = { success: true, taskId, status: taskStatus }

  if (taskStatus === 'Success' && data.file_id) {
    // 获取视频下载链接
    const fileResult = await apiRequest('GET',
      `${baseUrl}/files/retrieve?file_id=${encodeURIComponent(data.file_id)}`, {
        'Authorization': `Bearer ${apiKey}`
      })
    if (fileResult.data?.file?.download_url) {
      result.videoUrl = fileResult.data.file.download_url
      result.fileId = data.file_id
    }
  } else if (taskStatus === 'Fail') {
    result.error = data.base_resp?.status_msg || '视频生成失败'
  }

  return result
}

module.exports = router

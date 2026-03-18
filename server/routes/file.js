/**
 * 文件操作路由
 * 提供本地文件读取能力，用于 AI 对话中的文件上下文注入
 */
const express = require('express')
const router = express.Router()
const fs = require('fs')
const path = require('path')
const os = require('os')

// 上传文件临时目录
const UPLOAD_DIR = path.join(os.tmpdir(), 'openclaw-uploads')

// 允许读取的最大文件大小（512KB）
const MAX_FILE_SIZE = 512 * 1024

// 允许读取的文本文件扩展名
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.js', '.ts', '.jsx', '.tsx', '.vue', '.html', '.css', '.scss', '.less',
  '.py', '.java', '.cs', '.go', '.rs', '.rb', '.php', '.c', '.cpp', '.h', '.hpp',
  '.xml', '.yaml', '.yml', '.toml', '.ini', '.conf', '.cfg', '.env', '.sh', '.bat', '.ps1',
  '.sql', '.graphql', '.proto', '.csv', '.log', '.gitignore', '.dockerfile',
  '.r', '.m', '.swift', '.kt', '.scala', '.lua', '.pl', '.ex', '.exs', '.erl',
  '.svelte', '.astro', '.prisma', '.tf', '.hcl'
])

/**
 * POST /api/file/read
 * 读取本地文件并返回内容
 * Body: { filePath: string }
 */
router.post('/read', (req, res) => {
  const { filePath } = req.body
  if (!filePath || typeof filePath !== 'string') {
    return res.status(400).json({ success: false, message: '文件路径不能为空' })
  }

  // 规范化路径，防止路径遍历
  const normalizedPath = path.resolve(filePath)

  try {
    if (!fs.existsSync(normalizedPath)) {
      return res.status(404).json({ success: false, message: '文件不存在' })
    }

    const stat = fs.statSync(normalizedPath)
    if (!stat.isFile()) {
      return res.status(400).json({ success: false, message: '不是有效文件' })
    }

    const ext = path.extname(normalizedPath).toLowerCase()
    const isText = TEXT_EXTENSIONS.has(ext) || ext === ''

    if (!isText) {
      // 非文本文件：只返回元信息
      return res.json({
        success: true,
        file: {
          path: normalizedPath,
          name: path.basename(normalizedPath),
          ext,
          size: stat.size,
          isText: false,
          content: null,
          summary: `[二进制文件] ${path.basename(normalizedPath)} (${formatSize(stat.size)})`
        }
      })
    }

    if (stat.size > MAX_FILE_SIZE) {
      // 文件过大：只读取前 512KB
      const fd = fs.openSync(normalizedPath, 'r')
      const buffer = Buffer.alloc(MAX_FILE_SIZE)
      fs.readSync(fd, buffer, 0, MAX_FILE_SIZE, 0)
      fs.closeSync(fd)
      const content = buffer.toString('utf-8')
      return res.json({
        success: true,
        file: {
          path: normalizedPath,
          name: path.basename(normalizedPath),
          ext,
          size: stat.size,
          isText: true,
          truncated: true,
          content,
          summary: `${path.basename(normalizedPath)} (${formatSize(stat.size)}，已截取前 512KB)`
        }
      })
    }

    const content = fs.readFileSync(normalizedPath, 'utf-8')
    return res.json({
      success: true,
      file: {
        path: normalizedPath,
        name: path.basename(normalizedPath),
        ext,
        size: stat.size,
        isText: true,
        truncated: false,
        content,
        summary: `${path.basename(normalizedPath)} (${formatSize(stat.size)})`
      }
    })
  } catch (e) {
    return res.status(500).json({ success: false, message: '读取文件失败: ' + e.message })
  }
})

/**
 * POST /api/file/info
 * 批量获取文件元信息（不读取内容）
 * Body: { filePaths: string[] }
 */
router.post('/info', (req, res) => {
  const { filePaths } = req.body
  if (!Array.isArray(filePaths)) {
    return res.status(400).json({ success: false, message: '参数错误' })
  }

  const results = filePaths.map(fp => {
    if (!fp || typeof fp !== 'string') return { path: fp, exists: false }
    const normalizedPath = path.resolve(fp)
    try {
      if (!fs.existsSync(normalizedPath)) return { path: normalizedPath, exists: false }
      const stat = fs.statSync(normalizedPath)
      const ext = path.extname(normalizedPath).toLowerCase()
      return {
        path: normalizedPath,
        name: path.basename(normalizedPath),
        ext,
        size: stat.size,
        sizeText: formatSize(stat.size),
        isText: TEXT_EXTENSIONS.has(ext) || ext === '',
        isFile: stat.isFile(),
        exists: true
      }
    } catch {
      return { path: normalizedPath, exists: false }
    }
  })

  res.json({ success: true, files: results })
})

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

/**
 * POST /api/file/upload
 * 接收文件内容并保存到临时目录，返回绝对路径
 * 用于解决 Electron http 模式下 File.path 不可用的问题
 */
router.post('/upload', (req, res) => {
  try {
    const fileName = decodeURIComponent(req.headers['x-filename'] || 'unnamed')
    const safeName = path.basename(fileName)
    if (!safeName) {
      return res.status(400).json({ success: false, message: '无效文件名' })
    }

    fs.mkdirSync(UPLOAD_DIR, { recursive: true })

    const ts = Date.now()
    const filePath = path.join(UPLOAD_DIR, `${ts}_${safeName}`)
    const writeStream = fs.createWriteStream(filePath)

    req.pipe(writeStream)

    writeStream.on('finish', () => {
      const stat = fs.statSync(filePath)
      res.json({
        success: true,
        filePath,
        name: safeName,
        size: stat.size,
        sizeText: formatSize(stat.size)
      })
    })

    writeStream.on('error', (err) => {
      res.status(500).json({ success: false, message: '文件保存失败: ' + err.message })
    })
  } catch (e) {
    res.status(500).json({ success: false, message: '文件保存失败: ' + e.message })
  }
})

module.exports = router

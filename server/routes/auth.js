/**
 * 认证 & 额度路由
 * 代理 Microi 官方 API 实现登录状态校验和额度查询
 */
const express = require('express')
const router = express.Router()

const API_BASE = 'https://api.microi.net'

// GET /api/auth/check - 检查登录状态（前端定期调用）
router.get('/check', async (req, res) => {
  const token = req.headers['x-token'] || ''
  if (!token) {
    return res.json({ loggedIn: false })
  }
  try {
    const resp = await fetch(API_BASE + '/api/SysUser/GetCurrentUser', {
      headers: { 'Authorization': 'Bearer ' + token }
    })
    const data = await resp.json()
    if (data.Code === 1 && data.Data) {
      return res.json({ loggedIn: true, user: { nickname: data.Data.NickName || data.Data.UserName || '', phone: data.Data.Phone || '', avatar: data.Data.Avatar || '' } })
    }
    res.json({ loggedIn: false })
  } catch {
    res.json({ loggedIn: false })
  }
})

// GET /api/auth/quota - 获取今日额度
router.get('/quota', async (req, res) => {
  const token = req.headers['x-token'] || ''
  if (!token) {
    return res.json({ success: false, message: '未登录' })
  }
  try {
    const resp = await fetch(API_BASE + '/api/OpenClaw/GetQuota', {
      headers: { 'Authorization': 'Bearer ' + token }
    })
    const data = await resp.json()
    if (data.Code === 1) {
      return res.json({
        success: true,
        quota: {
          todayUsed: data.Data?.TodayUsed || 0,
          todayTotal: data.Data?.TodayTotal || 1000,
          remaining: (data.Data?.TodayTotal || 1000) - (data.Data?.TodayUsed || 0),
          vip: data.Data?.Vip || false,
          vipExpire: data.Data?.VipExpire || ''
        }
      })
    }
    // API 可能尚未上线，返回默认额度
    res.json({ success: true, quota: { todayUsed: 0, todayTotal: 1000, remaining: 1000, vip: false, vipExpire: '' } })
  } catch {
    // 接口未上线时返回默认额度
    res.json({ success: true, quota: { todayUsed: 0, todayTotal: 1000, remaining: 1000, vip: false, vipExpire: '' } })
  }
})

module.exports = router

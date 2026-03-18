import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/Login.vue'),
    meta: { title: '登录' }
  },
  {
    path: '/',
    component: () => import('@/views/Layout.vue'),
    redirect: '/chat',
    children: [
      { path: 'chat', name: 'chat', component: () => import('@/views/Chat.vue'), meta: { title: 'AI 对话' } },
      { path: 'environment', name: 'environment', component: () => import('@/views/Environment.vue'), meta: { title: '环境管理' } },
      { path: 'service', name: 'service', component: () => import('@/views/Service.vue'), meta: { title: '服务管理' } },
      { path: 'config', name: 'config', component: () => import('@/views/Config.vue'), meta: { title: 'AI 模型配置' } },
      { path: 'channels', name: 'channels', component: () => import('@/views/Channels.vue'), meta: { title: '消息平台' } },
      { path: 'tasks', name: 'tasks', component: () => import('@/views/Tasks.vue'), meta: { title: '定时任务' } },
      { path: 'plugins', name: 'plugins', component: () => import('@/views/Plugins.vue'), meta: { title: '插件管理' } },
      { path: 'skills', name: 'skills', component: () => import('@/views/Skills.vue'), meta: { title: '技能管理' } },
      { path: 'purchase', name: 'purchase', component: () => import('@/views/Purchase.vue'), meta: { title: '额度购买' } },
      { path: 'logs', name: 'logs', component: () => import('@/views/Logs.vue'), meta: { title: '实时日志' } },
      { path: 'remote', name: 'remote', component: () => import('@/views/Remote.vue'), meta: { title: '远程连接' } },
      { path: 'about', name: 'about', component: () => import('@/views/About.vue'), meta: { title: '关于' } }
    ]
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

export default router

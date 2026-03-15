import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  {
    path: '/',
    component: () => import('@/views/Layout.vue'),
    redirect: '/chat',
    children: [
      { path: 'chat', name: 'chat', component: () => import('@/views/Chat.vue'), meta: { title: 'AI 对话' } },
      { path: 'home', name: 'home', component: () => import('@/views/Home.vue'), meta: { title: '主页' } },
      { path: 'environment', name: 'environment', component: () => import('@/views/Environment.vue'), meta: { title: '环境管理' } },
      { path: 'service', name: 'service', component: () => import('@/views/Service.vue'), meta: { title: '服务管理' } },
      { path: 'config', name: 'config', component: () => import('@/views/Config.vue'), meta: { title: '配置编辑' } },
      { path: 'plugins', name: 'plugins', component: () => import('@/views/Plugins.vue'), meta: { title: '插件管理' } },
      { path: 'logs', name: 'logs', component: () => import('@/views/Logs.vue'), meta: { title: '实时日志' } },
      { path: 'remote', name: 'remote', component: () => import('@/views/Remote.vue'), meta: { title: '远程连接' } },
      { path: 'about', name: 'about', component: () => import('@/views/About.vue'), meta: { title: '关于' } }
    ]
  }
]

export default createRouter({
  history: createWebHashHistory(),
  routes
})

import { createRouter, createWebHashHistory } from 'vue-router'
import { useIdentity } from './identity'

export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/login', name: 'login', component: () => import('./components/LoginPage.vue'), meta: { public: true, section: '身份认证', title: '校园登录' } },
    { path: '/', component: () => import('./components/HomeDashboard.vue'), meta: { section: '总览', title: '今日工作台' } },
    { path: '/wellbeing', component: () => import('./components/WellbeingSpace.vue'), meta: { section: '学生服务', title: '暖心空间' } },
    { path: '/dormitory', component: () => import('./components/DormitoryDesk.vue'), meta: { section: '生活协同', title: '宿舍与日程' } },
    { path: '/academic', component: () => import('./components/AcademicHub.vue'), meta: { section: '学习成长', title: '选择今天要推进的事' } },
    { path: '/academic/interview', component: () => import('./components/InterviewRoom.vue'), meta: { section: '学习成长', title: 'AI 模拟复试' } },
    { path: '/academic/notes', component: () => import('./components/AcademicStudio.vue'), meta: { section: '学习成长', title: '笔记整理台' } },
    { path: '/academic/plan', component: () => import('./components/StudyPlan.vue'), meta: { section: '学习成长', title: '学习计划' } },
    { path: '/academic/credit', component: () => import('./components/AcademicCredit.vue'), meta: { section: '学习成长', title: '学业预警自检' } },
    { path: '/innovation', component: () => import('./components/InnovationLab.vue'), meta: { section: '创新实践', title: '竞赛孵化' } },
    { path: '/documents', component: () => import('./components/DocumentWorkshop.vue'), meta: { section: '效率工具', title: '文档工坊' } },
    { path: '/points', component: () => import('./components/PointsCenter.vue'), meta: { section: '成长激励', title: '积分中心' } },
    { path: '/evidence', component: () => import('./components/EvidencePage.vue'), meta: { section: '依据', title: '每条规则的出处' } },
    { path: '/counselor', component: () => import('./components/CounselorDesk.vue'), meta: { section: '育人协同', title: '辅导员工作台' } },
    { path: '/admin', component: () => import('./components/AdminConsole.vue'), meta: { section: '平台治理', title: '管理员控制台' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach((to) => {
  const { isAuthenticated } = useIdentity()
  if (!to.meta.public && !isAuthenticated.value) {
    return {
      path: '/login',
      query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : undefined,
    }
  }
  if (to.path === '/login' && isAuthenticated.value) {
    return '/'
  }
  return true
})

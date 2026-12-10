import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import ArtifactDetailView from '@/views/ArtifactDetailView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 从回滚记录打开对应构建产物的详情页；详情页负责历史回滚复查。
    { path: '/artifact/:id', name: 'artifact-detail', component: ArtifactDetailView, props: true },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router

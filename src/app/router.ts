import { createRouter, createWebHistory } from 'vue-router';
import { pageTitle } from '@/shared/brand';

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      component: () => import('@/modules/auth/LoginPage.vue'),
      meta: { title: '登录', public: true },
    },
    {
      path: '/focus/mac-authorize',
      component: () => import('@/modules/preferences/MacFocusAuthorization.vue'),
      meta: { title: '登录 Mac 菜单栏', standalone: true },
    },
    { path: '/', redirect: '/questions' },
    {
      path: '/notebooks/:id/playground',
      name: 'notebook-playground',
      component: () => import('@/modules/notebooks/playground/PlaygroundPage.vue'),
      meta: { title: 'JavaScript 练习台', standalone: true },
    },
    {
      path: '/notebooks/:id?',
      component: () => import('@/modules/notebooks/NotebooksPage.vue'),
      meta: { title: '算法做题本', localNotebooks: true },
    },
    {
      path: '/time-records',
      component: () => import('@/modules/time-records/TimeRecordsPage.vue'),
      beforeEnter: (to) =>
        to.query.preview === 'multi-task'
          ? {
              path: to.path,
              query: { ...to.query, preview: undefined },
              hash: to.hash,
              replace: true,
            }
          : undefined,
      meta: { title: '时间记录', localTimeRecords: true },
    },
    {
      path: '/time-records/stats',
      component: () => import('@/modules/time-records/FocusStatsPage.vue'),
      beforeEnter: (to) =>
        to.query.demo === '1'
          ? { path: to.path, query: { ...to.query, demo: undefined }, hash: to.hash, replace: true }
          : undefined,
      meta: { title: '数据统计', localTimeRecords: true },
    },
    {
      path: '/time-records/tasks',
      component: () => import('@/modules/time-records/FocusTasksPage.vue'),
      meta: { title: '任务清单', localTimeRecords: true },
    },
    {
      path: '/memos',
      component: () => import('@/modules/memos/MemosPage.vue'),
      meta: { title: '备忘录', localMemos: true },
    },
    {
      path: '/questions/:id?',
      component: () => import('@/modules/cloud/QuestionsPage.vue'),
      meta: { title: '我的题库' },
    },
    {
      path: '/reading/:id?',
      component: () => import('@/modules/cloud/QuestionsPage.vue'),
      meta: { title: '沉浸题库', immersive: true },
    },
    // Keep old bookmarks usable without exposing the removed pages.
    { path: '/experiences', redirect: () => ({ path: '/questions', query: {}, hash: '' }) },
    { path: '/reviews', redirect: () => ({ path: '/questions', query: {}, hash: '' }) },
    {
      path: '/settings',
      component: () => import('@/modules/cloud/SettingsPage.vue'),
      meta: { title: '数据管理', admin: true },
    },
    {
      path: '/preferences',
      component: () => import('@/modules/preferences/PreferencesPage.vue'),
      meta: { title: '设置' },
    },
    {
      path: '/:pathMatch(.*)*',
      component: () => import('@/shared/components/NotFoundPage.vue'),
      meta: { title: '页面不存在' },
    },
  ],
  scrollBehavior: (to, from) =>
    ['/questions', '/reading'].some(
      (base) => to.path.startsWith(base) && from.path.startsWith(base),
    )
      ? undefined
      : { top: 0 },
});
router.afterEach((to) => {
  document.title = pageTitle(String(to.meta.title || ''));
});

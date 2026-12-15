<script setup lang="ts">
import { productName } from '@/shared/brand';
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
  BookOpen,
  History,
  NotebookPen,
  StickyNote,
  Settings,
  Settings2,
  Menu,
  X,
} from 'lucide-vue-next';

import BrandLogo from '@/shared/components/BrandLogo.vue';
import { canEdit } from '@/modules/auth/session';
import SessionActions from '@/modules/auth/SessionActions.vue';

const route = useRoute();
const mobileOpen = ref(false);
const links = computed(() => [
  { to: '/questions', label: '我的题库', icon: BookOpen },
  { to: '/notebooks', label: '算法做题本', icon: NotebookPen },
  { to: '/time-records', label: '时间记录', icon: History },
  { to: '/memos', label: '备忘录', icon: StickyNote },
  ...(canEdit.value ? [{ to: '/settings', label: '数据管理', icon: Settings2 }] : []),
  { to: '/preferences', label: '设置', icon: Settings },
]);
</script>

<template>
  <div class="desk-shell">
    <button
      v-if="mobileOpen"
      class="mobile-mask"
      aria-label="关闭导航"
      @click="mobileOpen = false"
    ></button>
    <aside class="sidebar" :class="{ 'is-open': mobileOpen }">
      <RouterLink class="brand" to="/questions" @click="mobileOpen = false">
        <BrandLogo :size="48" />
        <span>{{ productName }}</span>
      </RouterLink>
      <nav id="primary-navigation" class="primary-nav" aria-label="主导航">
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          :class="{ active: route.path.startsWith(link.to) }"
          @click="mobileOpen = false"
        >
          <component :is="link.icon" :size="18" :stroke-width="1.7" />
          <span>{{ link.label }}</span>
        </RouterLink>
      </nav>
      <SessionActions class="sidebar-session" />
    </aside>
    <main class="main-shell">
      <header class="mobile-topbar">
        <button
          class="icon-button"
          :aria-label="mobileOpen ? '关闭导航' : '打开导航'"
          :aria-expanded="mobileOpen"
          aria-controls="primary-navigation"
          @click="mobileOpen = !mobileOpen"
        >
          <Menu v-if="!mobileOpen" :size="20" /><X v-else :size="20" />
        </button>
        <span class="mobile-brand"><BrandLogo :size="34" />{{ productName }}</span>
      </header>
      <div class="page-container"><RouterView /></div>
    </main>
  </div>
</template>

<style scoped>
.mobile-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  font-weight: 700;
}
.sidebar {
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
.sidebar-session {
  flex-shrink: 0;
  margin-block-start: auto;
}
</style>

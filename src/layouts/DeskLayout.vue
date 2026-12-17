<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Menu, X } from 'lucide-vue-next';
import { productName } from '@/shared/brand';
import BrandLogo from '@/shared/components/BrandLogo.vue';
import SidebarIcon, { type SidebarSymbol } from '@/shared/components/SidebarIcon.vue';
import SidebarHint from '@/shared/components/SidebarHint.vue';
import { canEdit } from '@/modules/auth/session';
import SessionActions from '@/modules/auth/SessionActions.vue';

const route = useRoute();
const links = [
  { to: '/questions', label: '我的题库', icon: 'library' },
  { to: '/notebooks', label: '算法做题本', icon: 'notebook' },
  { to: '/time-records', label: '时间记录', icon: 'timer' },
  { to: '/memos', label: '备忘录', icon: 'memo' },
  { to: '/settings', label: '数据管理', icon: 'data', admin: true, utility: true },
  { to: '/preferences', label: '设置', icon: 'settings', utility: true },
] satisfies {
  to: string;
  label: string;
  icon: SidebarSymbol;
  admin?: boolean;
  utility?: boolean;
}[];
const visibleLinks = computed(() => links.filter((link) => !link.admin || canEdit.value));
function isCurrent(path: string) {
  return route.path === path || route.path.startsWith(path + '/');
}

const preference = 'x2.sidebar.collapsed';
function initialCollapsed() {
  try {
    return localStorage.getItem(preference) !== 'false';
  } catch {
    return true;
  }
}
const collapsed = ref(initialCollapsed());
const mobileQuery = window.matchMedia?.('(max-width: 760px)');
const mobile = ref(mobileQuery?.matches ?? false);
const compact = computed(() => !mobile.value && collapsed.value);
const toggleLabel = computed(() => (collapsed.value ? '展开侧栏' : '收起侧栏'));
function toggleSidebar() {
  collapsed.value = !collapsed.value;
  try {
    localStorage.setItem(preference, String(collapsed.value));
  } catch {
    // The current tab can still switch layouts without persistent storage.
  }
}

const mobileOpen = ref(false);
const mobileButton = ref<HTMLButtonElement>();
const sidebar = ref<HTMLElement>();
function onResize(event: MediaQueryListEvent) {
  mobile.value = event.matches;
  mobileOpen.value = false;
}
mobileQuery?.addEventListener?.('change', onResize);
onBeforeUnmount(() => mobileQuery?.removeEventListener?.('change', onResize));
function closeDrawer() {
  if (!mobileOpen.value) return;
  mobileOpen.value = false;
  nextTick(() => mobileButton.value?.focus());
}
async function openDrawer() {
  mobileOpen.value = true;
  await nextTick();
  const active = sidebar.value?.querySelector<HTMLElement>('a.active');
  (active ?? sidebar.value?.querySelector<HTMLElement>('.brand'))?.focus();
}
watch(() => route.fullPath, closeDrawer);
</script>

<template>
  <div class="desk-shell" :class="{ 'is-compact': compact }">
    <button
      v-if="mobileOpen"
      class="mobile-mask"
      tabindex="-1"
      aria-label="关闭导航"
      @click="closeDrawer"
    ></button>
    <aside
      id="desk-sidebar"
      ref="sidebar"
      class="sidebar"
      :class="{ 'is-open': mobileOpen }"
      :inert="mobile && !mobileOpen"
      @keydown.esc="closeDrawer"
    >
      <div class="brand-row">
        <RouterLink class="brand" to="/questions" :aria-label="productName" @click="closeDrawer">
          <BrandLogo :size="42" />
          <span class="sidebar-label">{{ productName }}</span>
        </RouterLink>
        <button
          v-if="mobileOpen"
          type="button"
          class="icon-button"
          aria-label="收起导航"
          @click="closeDrawer"
        >
          <X :size="20" />
        </button>
      </div>
      <nav id="primary-navigation" class="primary-nav" aria-label="主导航">
        <SidebarHint
          v-for="link in visibleLinks"
          :key="link.to"
          :class="{ utility: link.utility }"
          :label="link.label"
          :enabled="compact"
        >
          <RouterLink
            :to="link.to"
            class="sidebar-action"
            :class="{ active: isCurrent(link.to) }"
            :aria-current="isCurrent(link.to) ? 'page' : undefined"
            :aria-label="link.label"
            @click="closeDrawer"
          >
            <SidebarIcon :name="link.icon" :active="isCurrent(link.to)" />
            <span class="sidebar-label">{{ link.label }}</span>
          </RouterLink>
        </SidebarHint>
      </nav>
      <div class="sidebar-footer">
        <SessionActions :compact="compact" :mobile="mobile" />
        <SidebarHint v-if="!mobile" :label="toggleLabel" :enabled="compact">
          <button
            class="sidebar-action sidebar-toggle"
            type="button"
            :aria-expanded="!collapsed"
            aria-controls="primary-navigation"
            :aria-label="toggleLabel"
            @click="toggleSidebar"
          >
            <SidebarIcon :name="collapsed ? 'expand' : 'collapse'" />
            <span class="sidebar-label">{{ toggleLabel }}</span>
          </button>
        </SidebarHint>
      </div>
    </aside>
    <main class="main-shell" :inert="mobileOpen">
      <header class="mobile-topbar">
        <button
          ref="mobileButton"
          class="icon-button"
          aria-label="打开导航"
          :aria-expanded="mobileOpen"
          aria-controls="desk-sidebar"
          @click="openDrawer"
        >
          <Menu :size="20" />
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
.desk-shell {
  --sidebar-width: 224px;
  --sidebar-motion: 200ms cubic-bezier(0.2, 0.75, 0.25, 1);
}
.desk-shell.is-compact {
  --sidebar-width: 76px;
}
.main-shell {
  margin-left: var(--sidebar-width);
  min-height: 100vh;
  transition: margin-left var(--sidebar-motion);
}
.sidebar {
  position: fixed;
  inset: 0 auto 0 0;
  width: var(--sidebar-width);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--line);
  z-index: 20;
  transition: width var(--sidebar-motion);
}
.brand-row {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  height: 88px;
  overflow: hidden;
}
.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  font-size: 25px;
  font-weight: 750;
  color: var(--heading);
}
.primary-nav {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding: 4px 13px 16px;
}
.primary-nav > :deep(div + div) {
  margin-top: 7px;
}
.primary-nav > :deep(:not(.utility) + .utility::before) {
  content: '';
  display: block;
  margin: 16px 10px;
  height: 1px;
  background: var(--line);
}
.primary-nav a.active {
  background: #fff1df;
  color: #30291f;
  font-weight: 650;
}
.sidebar-footer {
  flex: none;
  padding: 12px 13px 16px;
  border-top: 1px solid var(--line);
}
.sidebar-toggle {
  margin-top: 4px;
  color: var(--muted);
}
@media (max-width: 760px) {
  .main-shell {
    margin-left: 0;
    transition: none;
  }
  .sidebar {
    width: min(268px, 86vw);
    transform: translateX(-100%);
    transition: transform var(--sidebar-motion);
  }
  .sidebar.is-open {
    transform: translateX(0);
  }
  .brand-row {
    height: 76px;
  }
}
</style>

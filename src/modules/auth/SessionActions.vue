<script setup lang="ts">
import { computed, h, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NDropdown } from 'naive-ui';
import { ChevronRight } from 'lucide-vue-next';
import SidebarIcon from '@/shared/components/SidebarIcon.vue';
import SidebarHint from '@/shared/components/SidebarHint.vue';
import { identity, clearSession } from './session';

const props = defineProps<{ compact?: boolean; mobile?: boolean }>();
const router = useRouter();
const route = useRoute();
const open = ref(false);
const role = computed(() => (identity.value?.role === 'admin' ? '管理员' : '游客'));
const guestContext = computed(() => {
  if (identity.value?.role === 'admin') return '';
  const { localNotebooks, localTimeRecords, localMemos } = route.meta;
  if (localMemos) return '本地便签';
  if (localTimeRecords) return '本地记录';
  return localNotebooks ? '本地题本' : '只读';
});
const accountLabel = computed(() => [role.value, guestContext.value].filter(Boolean).join(' · '));
const options = [
  {
    key: 'logout',
    props: { role: 'menuitem' },
    label: '退出登录',
    icon: () => h(SidebarIcon, { name: 'logout', width: 20, height: 20 }),
  },
];
const menuTheme = {
  borderRadius: '12px',
  optionHeightMedium: '40px',
  optionIconSizeMedium: '20px',
  optionIconPrefixWidthMedium: '48px',
  optionIconSuffixWidthMedium: '16px',
  optionColorHover: 'var(--surface-2)',
  optionTextColor: 'var(--heading)',
};
watch([() => route.fullPath, () => props.mobile, () => props.compact], () => {
  open.value = false;
});
function dismissMenu(event: KeyboardEvent) {
  if (!open.value) return;
  event.stopPropagation();
  open.value = false;
}
async function select(key: string) {
  open.value = false;
  if (key !== 'logout') return;
  // Route guards ask about drafts before clearing the active session.
  const failure = await router.push('/login');
  if (!failure) clearSession();
}
</script>

<template>
  <SidebarHint v-if="identity" :label="accountLabel" :enabled="!!compact && !open">
    <NDropdown
      v-model:show="open"
      trigger="click"
      :placement="mobile ? 'top-start' : 'right'"
      :width="mobile ? 'trigger' : 136"
      :options="options"
      :menu-props="() => ({ role: 'menu' })"
      :theme-overrides="menuTheme"
      :style="{ boxShadow: '0 0 0 1px var(--line), 0 4px 16px rgb(0 0 0 / 7%)' }"
      @select="select"
    >
      <button
        type="button"
        class="sidebar-action"
        aria-haspopup="menu"
        :aria-expanded="open"
        :aria-label="'当前账号，' + accountLabel"
        @keydown.esc="dismissMenu"
      >
        <SidebarIcon name="account" />
        <span class="sidebar-label account-details">
          <span>
            <span class="session-role">{{ role }}</span>
            <small v-if="guestContext" class="session-context">{{ guestContext }}</small>
          </span>
          <ChevronRight
            class="account-chevron"
            :class="{ 'points-up': mobile }"
            :size="16"
            aria-hidden="true"
          />
        </span>
      </button>
    </NDropdown>
  </SidebarHint>
</template>

<style scoped>
.account-details {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.account-chevron {
  color: var(--muted);
  transition: transform 150ms ease;
}
.account-chevron.points-up {
  transform: rotate(-90deg);
}
[aria-expanded='true'] .account-chevron {
  transform: rotate(90deg);
}
.session-context {
  display: block;
  font-size: 11px;
  color: var(--muted);
  margin-top: 2px;
}
</style>

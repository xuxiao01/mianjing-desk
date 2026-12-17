<script setup lang="ts">
import { computed, h, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NDropdown } from 'naive-ui';
import { ChevronDown } from 'lucide-vue-next';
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
const options = computed(() => [
  { key: 'identity', label: accountLabel.value, disabled: true },
  { type: 'divider' as const, key: 'divider' },
  {
    key: 'logout',
    props: { role: 'menuitem' },
    label: '退出登录',
    icon: () => h(SidebarIcon, { name: 'logout', width: 17, height: 17 }),
  },
]);
watch([() => route.fullPath, () => props.mobile, () => props.compact], () => {
  open.value = false;
});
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
      :placement="mobile ? 'top-start' : 'right-end'"
      :options="options"
      :menu-props="() => ({ role: 'menu' })"
      :style="{ minWidth: '168px' }"
      @select="select"
    >
      <button
        type="button"
        class="sidebar-action"
        aria-haspopup="menu"
        :aria-expanded="open"
        :aria-label="'当前账号，' + accountLabel"
      >
        <SidebarIcon name="account" />
        <span class="sidebar-label account-details">
          <span>
            <span class="session-role">{{ role }}</span>
            <small v-if="guestContext" class="session-context">{{ guestContext }}</small>
          </span>
          <ChevronDown :size="15" aria-hidden="true" />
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
.session-context {
  display: block;
  font-size: 11px;
  color: var(--muted);
  margin-top: 2px;
}
</style>

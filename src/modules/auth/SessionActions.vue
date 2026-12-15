<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { LogOut, ShieldCheck, UserRound } from 'lucide-vue-next';
import { identity, clearSession } from './session';

const router = useRouter();
const route = useRoute();
const isAdmin = computed(() => identity.value?.role === 'admin');

const guestContext = computed(() => {
  const { localNotebooks, localTimeRecords, localMemos } = route.meta;
  if (localMemos) return '本地便签';
  if (localTimeRecords) return '本地记录';
  return localNotebooks ? '本地题本' : '只读';
});
async function logout() {
  // Route guards ask about drafts before clearing the active session.
  const failure = await router.push('/login');
  if (!failure) clearSession();
}
</script>
<template>
  <div v-if="identity" class="session-actions" role="group" aria-label="当前账号">
    <div class="session-icon" aria-hidden="true">
      <ShieldCheck v-if="isAdmin" :size="16" :stroke-width="1.7" />
      <UserRound v-else :size="16" :stroke-width="1.7" />
    </div>
    <div class="session-identity">
      <span class="session-role">{{ isAdmin ? '管理员' : '游客' }}</span>
      <span v-if="!isAdmin" class="session-context">{{ guestContext }}</span>
    </div>
    <button type="button" class="session-logout" aria-label="退出登录" @click="logout">
      <LogOut :size="14" :stroke-width="1.7" aria-hidden="true" />
      <span>退出</span>
    </button>
  </div>
</template>

<style scoped>
.session-actions {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
  min-height: 56px;
  padding: 6px 7px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
}
.session-icon {
  display: grid;
  place-items: center;
  height: 28px;
  border-radius: 6px;
  background: var(--surface);
  color: var(--heading);
}
.session-identity {
  display: grid;
  gap: 1px;
}
.session-role {
  color: var(--heading);
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
}
.session-context {
  color: var(--muted);
  font-size: 11px;
  line-height: 15px;
}
.session-logout {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 36px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.session-logout:hover {
  background: var(--surface-3);
  color: var(--heading);
}
.session-logout:focus-visible {
  outline: 1px solid var(--muted);
  outline-offset: -1px;
}
@media (max-width: 760px) {
  .session-logout {
    min-height: 44px;
  }
}
</style>

import { computed } from 'vue';
import { identity } from '@/modules/auth/session';

export const personalScope = computed(() => {
  const account = identity.value;
  if (account?.role === 'guest') return 'local';
  return account?.role === 'admin' && account.canEdit ? (account.user?.id ?? null) : null;
});

export function requirePersonalScope() {
  const scope = personalScope.value;
  if (scope === null) throw new Error('请先登录');
  return scope;
}

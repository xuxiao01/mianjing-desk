<script setup lang="ts">
import { productName } from '@/shared/brand';
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { NButton } from 'naive-ui';
import { identity } from '@/modules/auth/session';
import { focusAccountApi } from '@/modules/time-records/focusAccount';

const route = useRoute();
const signingIn = ref(false);
const approved = ref(false);
const error = ref('');
const challenge = computed(() => {
  const value = route.query.challenge;
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
});

async function authorize() {
  const input = challenge.value;
  if (!input || signingIn.value || identity.value?.role !== 'admin') return;
  signingIn.value = true;
  error.value = '';
  try {
    await focusAccountApi.authorize(input);
    approved.value = true;
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '授权失败，请重试';
  } finally {
    signingIn.value = false;
  }
}
</script>

<template>
  <main class="mac-auth">
    <section>
      <h1>登录 Mac 菜单栏</h1>
      <p v-if="!challenge">请从 Mac 小工具重新打开授权页。</p>
      <template v-else-if="identity?.role !== 'admin'">
        <p>请使用 {{ productName }} 管理员账号授权。</p>
        <RouterLink :to="{ path: '/login', query: { returnTo: route.fullPath } }"
          >登录管理员账号</RouterLink
        >
      </template>
      <template v-else>
        <p>允许这台 Mac 查看、开始、暂停和继续账号的专注计时。</p>
        <p v-if="approved" role="status">已授权，可关闭此页。Mac 小工具会自动登录。</p>
        <NButton v-else type="primary" :loading="signingIn" @click="authorize">允许此 Mac</NButton>
        <p v-if="error" role="alert">{{ error }}</p>
      </template>
    </section>
  </main>
</template>

<style scoped>
.mac-auth {
  display: grid;
  min-height: 100dvh;
  place-items: center;
  padding: 16px;
}
.mac-auth section {
  width: min(440px, 100%);
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.mac-auth h1 {
  margin: 0;
}
</style>

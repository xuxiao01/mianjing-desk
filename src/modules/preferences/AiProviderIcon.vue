<script setup lang="ts">
import { computed } from 'vue';
import { Cloud, Server } from 'lucide-vue-next';

const props = defineProps<{ baseUrl: string }>();
const provider = computed(() => {
  try {
    const { hostname } = new URL(props.baseUrl);
    if (hostname === 'api.openai.com') return 'openai';
    if (hostname.endsWith('.aliyuncs.com') && hostname.startsWith('dashscope')) return 'bailian';
  } catch {
    // An unknown or incomplete endpoint uses the generic service icon.
  }
  return 'custom';
});
</script>

<template>
  <span class="provider" :class="provider" aria-hidden="true">
    <Cloud v-if="provider === 'bailian'" :size="27" />
    <svg
      v-else-if="provider === 'openai'"
      viewBox="-12 -12 24 24"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      stroke-width="1.55"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <path
        v-for="i in 6"
        :key="i"
        :transform="'rotate(' + i * 60 + ')'"
        d="M-3.46 2V-7.35L1.2-10.04A6.2 6.2 0 0 1 10.33-3.23"
      />
    </svg>
    <Server v-else :size="23" />
  </span>
</template>

<style scoped>
.provider {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--muted);
}
.openai {
  color: var(--heading);
  background: #f3f3f5;
}
.bailian {
  color: #fa842c;
  background: #fff4eb;
}
</style>

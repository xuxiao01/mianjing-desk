<script setup lang="ts">
import { computed, ref } from 'vue';
import { companyLogo } from './companyLogos';

const props = defineProps<{ name: string }>();
const logo = computed(() => companyLogo(props.name));
const failed = ref(false);
</script>

<template>
  <span
    class="company-logo"
    aria-hidden="true"
    :style="{ backgroundColor: failed ? undefined : logo?.background }"
  >
    <img v-if="logo && !failed" :src="logo.src" alt="" @error="failed = true" />
    <template v-else>{{ Array.from(name.trim())[0] }}</template>
  </span>
</template>

<style scoped>
.company-logo {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  color: #585961;
  background: var(--surface-2);
}
.company-logo img {
  width: 68%;
  height: 68%;
  object-fit: contain;
}
@container (max-width: 360px) {
  .company-logo {
    width: 30px;
    height: 30px;
  }
}
</style>

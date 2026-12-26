<script setup lang="ts">
import { useId } from 'vue';

defineProps<{ title: string; count?: number }>();
const headingId = useId();
</script>

<template>
  <section class="management-panel" :aria-labelledby="headingId">
    <header>
      <h2 :id="headingId">
        <slot name="icon" />
        {{ title }}
        <span v-if="count !== undefined" class="panel-count">{{ count }}</span>
      </h2>
      <slot name="action" />
    </header>
    <slot />
  </section>
</template>

<style scoped>
.management-panel {
  min-width: 0;
  container-type: inline-size;
  padding: clamp(16px, 2cqi, 24px);
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface);
}
header,
h2 {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  justify-content: space-between;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
h2 {
  margin: 0;
  font-size: 19px;
  line-height: 1.4;
  color: var(--heading);
}
.panel-count {
  padding: 2px 9px;
  background: var(--surface-3);
  color: var(--text);
  border-radius: 6px;
  font-size: 14px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}
@container (max-width: 340px) {
  header,
  h2 {
    gap: 6px;
  }
  h2 {
    font-size: 16px;
  }
  .panel-count {
    font-size: 13px;
    padding: 1px 6px;
  }
  header {
    margin-bottom: 14px;
  }
}
</style>

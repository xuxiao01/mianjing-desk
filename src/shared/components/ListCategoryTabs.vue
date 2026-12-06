<script setup lang="ts">
import type { ListFilterOption } from './listFilterTypes';
defineProps<{ value: string; options: readonly ListFilterOption[] }>();
const emit = defineEmits<{ change: [value: string] }>();
</script>
<template>
  <div class="filter-category-scroll">
    <div
      class="filter-category-tabs"
      :style="{ '--filter-category-count': options.length }"
      role="group"
      aria-label="题目分类"
    >
      <button
        v-for="option in options"
        :key="option.value"
        type="button"
        :title="option.label"
        :aria-pressed="value === option.value"
        @click="emit('change', option.value)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
<style scoped>
.filter-category-scroll {
  min-width: 0;
  overflow-x: auto;
  padding: 3px;
  margin: -3px;
}
.filter-category-tabs {
  display: grid;
  grid-template-columns: repeat(var(--filter-category-count), minmax(88px, 1fr));
  gap: 4px;
  min-width: calc(var(--filter-category-count) * 92px + 2px);
  padding: 3px;
  border-radius: 8px;
  background: var(--surface-2);
}
.filter-category-tabs button {
  box-sizing: border-box;
  height: 40px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.filter-category-tabs button:hover {
  color: var(--text);
}
.filter-category-tabs button[aria-pressed='true'] {
  background: var(--surface);
  color: var(--heading);
  border-color: var(--line-strong);
}
.filter-category-tabs button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
</style>

<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next';
import { formatTaskFocusDuration, type FocusTaskStatGroup } from './focusTaskStats';

defineProps<{ groups: readonly FocusTaskStatGroup[] }>();
</script>

<template>
  <p v-if="!groups.length" class="task-stats-empty" role="status">这段时间暂无任务专注记录</p>
  <ul v-else class="task-stats-list">
    <li v-for="group in groups" :key="group.key">
      <details v-if="group.children.length" class="task-stats-group">
        <summary class="task-stats-row">
          <ChevronRight class="task-stats-chevron" :size="16" aria-hidden="true" />
          <span class="task-stats-name">{{ group.title }}</span>
          <span class="task-stats-time">{{ formatTaskFocusDuration(group.seconds) }}</span>
        </summary>
        <ul class="task-stats-children" :aria-label="`${group.title}的计时明细`">
          <li v-for="child in group.children" :key="child.key" class="task-stats-row child-row">
            <span class="task-stats-name">{{ child.title }}</span>
            <span class="task-stats-time">{{ formatTaskFocusDuration(child.seconds) }}</span>
          </li>
        </ul>
      </details>
      <div v-else class="task-stats-row">
        <span class="task-stats-name">{{ group.title }}</span>
        <span class="task-stats-time">{{ formatTaskFocusDuration(group.seconds) }}</span>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.task-stats-list,
.task-stats-children {
  margin: 0;
  padding: 0;
  list-style: none;
}
.task-stats-list {
  margin-block-start: 16px;
  border-block-start: 1px solid var(--line);
}
.task-stats-list > li + li {
  border-block-start: 1px solid var(--line);
}
.task-stats-row {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 10px 12px;
  font-size: 14px;
}
summary.task-stats-row {
  list-style: none;
  cursor: pointer;
}
summary.task-stats-row::-webkit-details-marker {
  display: none;
}
summary.task-stats-row:hover {
  background: var(--surface-2);
}
.task-stats-chevron {
  color: var(--muted);
}
.task-stats-group[open] .task-stats-chevron {
  transform: rotate(90deg);
}
.task-stats-name {
  grid-column: 2;
  min-width: 0;
  overflow-wrap: anywhere;
}
.task-stats-time {
  grid-column: 3;
  justify-self: end;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.task-stats-children {
  padding-block-end: 6px;
}
.child-row {
  padding-inline-start: 24px;
  min-height: 36px;
  padding-block: 5px;
  color: var(--muted);
  font-size: 13px;
}
.child-row .task-stats-time {
  font-weight: 500;
}
.task-stats-empty {
  margin: 0;
  padding: 20px 0 4px;
  color: var(--muted);
  text-align: center;
}
@media (max-width: 520px) {
  .task-stats-row {
    gap: 8px;
    padding-inline: 4px;
    font-size: 13px;
  }
  .child-row {
    padding-inline-start: 12px;
    font-size: 12px;
  }
}
</style>

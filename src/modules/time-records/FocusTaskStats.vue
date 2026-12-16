<script setup lang="ts">
import { computed } from 'vue';
import { Check } from 'lucide-vue-next';
import FocusAllocationRing from './FocusAllocationRing.vue';
import { focusTaskColors } from './focusTaskColors';
import type { FocusTaskStat } from './focusTaskStats';
import { formatFocusPercent, formatStudyTime, focusDurationParts } from './focusModel';

const props = defineProps<{
  title: string;
  rows: readonly FocusTaskStat[];
  parents?: readonly FocusTaskStat[];
  selectedKey?: string;
}>();
defineEmits<{ select: [key: string] }>();

const total = computed(() => {
  // Sum the distributed minutes so the child ring agrees with its parent row.
  const ms = props.rows.reduce((sum, row) => sum + row.elapsedMs, 0);
  const minutes = props.rows.reduce((sum, row) => sum + row.displayMinutes, 0);
  return { label: formatStudyTime(ms, minutes), parts: focusDurationParts(ms, minutes), ms };
});
const entries = computed(() => {
  const selectable = new Set(props.parents?.map((group) => group.key));
  return props.rows.map((row, index) => ({
    task: { id: row.key, title: row.title },
    color: focusTaskColors[index % focusTaskColors.length]!,
    percent: (row.elapsedMs * 100) / total.value.ms,
    time: formatStudyTime(row.elapsedMs, row.displayMinutes),
    selectable: selectable.has(row.key),
  }));
});
</script>

<template>
  <div class="task-stats">
    <div class="task-stats-ring" role="group" :aria-label="title + ' · ' + total.label">
      <FocusAllocationRing :rows="entries" />
      <div class="task-stats-ring-center" aria-live="polite" aria-atomic="true">
        <span class="task-stats-ring-title" :title="title">{{ title }}</span>
        <strong class="task-stats-ring-total">
          <span v-for="part in total.parts" :key="part.unit">{{ part.value }} {{ part.unit }}</span>
        </strong>
      </div>
    </div>
    <ul class="task-stats-list" :aria-label="title + '的计时明细'">
      <li v-for="row in entries" :key="row.task.id">
        <component
          :is="row.selectable ? 'button' : 'div'"
          class="task-stats-row"
          :type="row.selectable ? 'button' : undefined"
          :data-task-key="row.task.id"
          :aria-pressed="row.selectable ? selectedKey === row.task.id : undefined"
          :style="{ '--task-color': row.color }"
          @click="row.selectable && $emit('select', row.task.id)"
        >
          <span class="task-stats-swatch" aria-hidden="true"></span>
          <span class="task-stats-name" :title="row.task.title">{{ row.task.title }}</span>
          <span class="task-stats-share">{{ formatFocusPercent(row.percent) }}</span>
          <span class="task-stats-time">{{ row.time }}</span>
          <Check
            v-if="selectedKey === row.task.id"
            class="task-stats-check"
            :size="16"
            aria-hidden="true"
          />
        </component>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.task-stats {
  container-type: inline-size;
  padding-top: 14px;
}
.task-stats-ring {
  display: grid;
  place-items: center;
  width: min(100%, 222px);
  margin: 0 auto 14px;
}
.task-stats-ring > * {
  grid-area: 1 / 1;
}
.task-stats-ring .allocation-ring {
  width: 100%;
}
.task-stats-ring-center {
  display: grid;
  width: 57%;
  gap: 4px;
  text-align: center;
  pointer-events: none;
}
.task-stats-ring-title {
  overflow: hidden;
  color: var(--muted);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.task-stats-ring-total {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0 5px;
  min-width: 0;
  color: var(--heading);
  font-size: 16px;
  font-weight: 650;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.task-stats-ring-total span {
  white-space: nowrap;
}
.task-stats-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.task-stats-list > li + li {
  margin-top: 3px;
}
.task-stats-row {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr) auto 9em 16px;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 8px 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  text-align: start;
}
button.task-stats-row {
  cursor: pointer;
}
button.task-stats-row:hover {
  background: var(--surface-2);
}
.task-stats-row[aria-pressed='true'] {
  background: color-mix(in srgb, var(--task-color) 10%, var(--surface));
}
.task-stats-check {
  color: var(--task-color);
}
.task-stats-swatch {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: var(--task-color);
}
.task-stats-name {
  overflow-wrap: anywhere;
}
.task-stats-share {
  color: var(--muted);
  font-size: 13px;
}
.task-stats-time {
  justify-self: end;
  color: var(--heading);
  font-weight: 600;
  white-space: nowrap;
}
@container (max-width: 385px) {
  .task-stats-ring {
    width: min(100%, 196px);
  }
  .task-stats-ring-total {
    font-size: 14px;
  }
  .task-stats-row {
    grid-template-columns: 10px minmax(0, 1fr) auto 16px;
    gap: 2px 8px;
    padding-inline: 8px;
  }
  .task-stats-share {
    grid-column: 3;
    grid-row: 2;
    text-align: end;
    font-size: 12px;
  }
  .task-stats-time {
    grid-area: 1 / 3;
    font-size: 13px;
  }
  .task-stats-swatch,
  .task-stats-name,
  .task-stats-check {
    grid-row: 1 / 3;
  }
}
</style>

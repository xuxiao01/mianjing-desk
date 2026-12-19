<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Check } from 'lucide-vue-next';
import { statsColors, statsSector, ringWidth, ringRadius } from './focusStatsRing';
import type { FocusTaskStat } from './focusTaskStats';
import { formatFocusPercent, formatStudyTime, focusDurationParts } from './focusModel';

const props = defineProps<{
  title: string;
  rows: readonly FocusTaskStat[];
  parents?: readonly FocusTaskStat[];
  selectedKey?: string;
}>();
const emit = defineEmits<{ select: [key: string] }>();

const total = computed(() => {
  // Sum the distributed minutes so the child ring agrees with its parent row.
  const ms = props.rows.reduce((sum, row) => sum + row.elapsedMs, 0);
  const minutes = props.rows.reduce((sum, row) => sum + row.displayMinutes, 0);
  return { label: formatStudyTime(ms, minutes), parts: focusDurationParts(ms, minutes), ms };
});
const entries = computed(() => {
  const selectable = new Set(props.parents?.map((group) => group.key));
  let elapsed = 0;
  const turn = (2 * Math.PI) / total.value.ms;
  return props.rows.map((row, index) => {
    const start = elapsed * turn;
    elapsed += row.elapsedMs;
    return {
      ...row,
      color: statsColors[index % statsColors.length]!,
      path: props.rows.length === 1 ? null : statsSector(start, elapsed * turn),
      percent: (row.elapsedMs * 100) / total.value.ms,
      time: formatStudyTime(row.elapsedMs, row.displayMinutes),
      selectable: !props.parents || selectable.has(row.key),
    };
  });
});

const hovered = ref<string>();
const pinned = ref<string>();
const checkedKey = computed(() => (props.parents ? props.selectedKey : pinned.value));
watch(
  () => props.rows,
  () => {
    hovered.value = undefined;
    pinned.value = undefined;
  },
);
const highlighted = computed(() => hovered.value ?? pinned.value);
const center = computed(() => {
  const row = entries.value.find((item) => item.key === highlighted.value);
  return row
    ? { title: row.title, parts: focusDurationParts(row.elapsedMs, row.displayMinutes) }
    : { title: props.title, parts: total.value.parts };
});
function select(key: string) {
  hovered.value = undefined;
  if (props.parents) emit('select', key);
  else pinned.value = pinned.value === key ? undefined : key;
}
function preview(event: PointerEvent, key: string) {
  if (event.pointerType === 'mouse') hovered.value = key;
}
</script>

<template>
  <div class="task-stats">
    <div class="task-stats-ring" role="group" :aria-label="title + ' · ' + total.label">
      <svg viewBox="-127 -127 254 254" aria-hidden="true">
        <g
          v-for="row in entries"
          :key="row.key"
          :class="{ selectable: row.selectable, dimmed: highlighted && highlighted !== row.key }"
          @pointerenter="preview($event, row.key)"
          @pointerleave="hovered = undefined"
          @click="row.selectable && select(row.key)"
        >
          <title>{{ row.title }} · {{ formatFocusPercent(row.percent) }}</title>
          <path v-if="row.path" :d="row.path" :fill="row.color" />
          <circle
            v-else
            :r="ringRadius"
            :stroke="row.color"
            :stroke-width="ringWidth"
            fill="none"
          />
        </g>
      </svg>
      <div class="task-stats-ring-center">
        <span class="task-stats-ring-title" :title="center.title">{{ center.title }}</span>
        <strong
          class="task-stats-ring-total"
          :class="{ long: String(center.parts[0]?.value).length >= 3 }"
        >
          <span v-for="part in center.parts" :key="part.unit"
            ><b>{{ part.value }}</b
            >{{ part.unit === '小时' ? '时' : '分' }}</span
          >
        </strong>
      </div>
    </div>
    <ul class="task-stats-list" :aria-label="title + '的计时明细'">
      <li v-for="row in entries" :key="row.key">
        <component
          :is="row.selectable ? 'button' : 'div'"
          class="task-stats-row"
          :type="row.selectable ? 'button' : undefined"
          :data-task-key="row.key"
          :aria-pressed="row.selectable ? checkedKey === row.key : undefined"
          :style="{ '--task-color': row.color }"
          @click="row.selectable && select(row.key)"
          @pointerenter="preview($event, row.key)"
          @pointerleave="hovered = undefined"
          @focus="
            ($event.currentTarget as HTMLElement).matches(':focus-visible') && (hovered = row.key)
          "
          @blur="hovered = undefined"
        >
          <span class="task-stats-swatch" aria-hidden="true"></span>
          <span class="task-stats-name" :title="row.title"
            ><span>{{ row.title }}</span>
            <Check
              v-if="checkedKey === row.key"
              class="task-stats-check"
              :size="14"
              aria-hidden="true"
            />
          </span>
          <span class="task-stats-share">{{ formatFocusPercent(row.percent) }}</span>
          <span class="task-stats-time">{{ row.time }}</span>
        </component>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.task-stats {
  container-type: inline-size;
  padding-top: 12px;
}
.task-stats-ring {
  display: grid;
  place-items: center;
  width: min(100%, 254px);
  container-type: inline-size;
  margin: 0 auto 12px;
}
.task-stats-ring > * {
  grid-area: 1 / 1;
}
.task-stats-ring svg {
  display: block;
  width: 100%;
}
.selectable {
  cursor: pointer;
}
.dimmed {
  opacity: 0.34;
}
@media (prefers-reduced-motion: no-preference) {
  .task-stats-ring g {
    transition: opacity 0.16s;
  }
}
.task-stats-ring-center {
  display: grid;
  width: 48%;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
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
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.task-stats-ring-total span {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  white-space: nowrap;
}
.task-stats-ring-total b {
  font-size: clamp(18px, 10.2cqi, 26px);
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.035em;
}
.task-stats-ring-total.long b {
  font-size: clamp(14px, 7.7cqi, 20px);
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
  grid-template-columns: 11px minmax(0, 1fr) auto 8em;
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
  background: color-mix(in srgb, var(--task-color) 15%, var(--surface));
}
.task-stats-check {
  flex: none;
  color: color-mix(in srgb, var(--task-color) 70%, var(--heading));
}
.task-stats-swatch {
  width: 11px;
  height: 11px;
  border-radius: 4px;
  background: var(--task-color);
}
.task-stats-name {
  display: flex;
  align-items: center;
  gap: 6px;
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
    width: min(100%, 225px);
  }
  .task-stats-row {
    grid-template-columns: 11px minmax(0, 1fr) auto;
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
  .task-stats-name {
    grid-row: 1 / 3;
  }
}
</style>

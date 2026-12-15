<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { ArrowLeft, ChevronRight } from 'lucide-vue-next';
import { focusTaskColors } from './focusTaskColors';
import type { FocusTaskStatGroup } from './focusTaskStats';
import { formatStudyTime, focusDurationParts } from './focusModel';

const props = defineProps<{ groups: readonly FocusTaskStatGroup[] }>();
const chartConfig = {
  colors: focusTaskColors,
  separatorDegrees: 1.25,
};

const selectedKey = ref<string>();
const backButton = useTemplateRef<HTMLButtonElement>('backButton');
const taskList = useTemplateRef<HTMLUListElement>('taskList');

function hasBreakdown(group: FocusTaskStatGroup) {
  return group.children.some((child) => child.key !== 'direct');
}

const selectedGroup = computed(() =>
  props.groups.find((group) => group.key === selectedKey.value && hasBreakdown(group)),
);
const onlyGroup = computed(() =>
  props.groups.length === 1 && hasBreakdown(props.groups[0]!) ? props.groups[0] : undefined,
);
const activeGroup = computed(() => selectedGroup.value ?? onlyGroup.value);

watch(selectedGroup, (group) => {
  if (!group) selectedKey.value = undefined;
});

const title = computed(() => activeGroup.value?.title ?? '全部任务');
const canGoBack = computed(() => !!selectedGroup.value && props.groups.length > 1);
const totalMs = computed(
  () =>
    activeGroup.value?.elapsedMs ??
    props.groups.reduce((total, group) => total + group.elapsedMs, 0),
);
const totalTime = computed(() => formatStudyTime(totalMs.value, activeGroup.value?.displayMinutes));
const timeParts = computed(() =>
  focusDurationParts(totalMs.value, activeGroup.value?.displayMinutes),
);

const rows = computed(() => {
  let colorIndex = 0;
  const entries = activeGroup.value
    ? activeGroup.value.children.map((row) => ({ ...row, expandable: false }))
    : props.groups.map((group) => ({ ...group, expandable: hasBreakdown(group) }));
  return entries.map((row) => ({
    ...row,
    color: row.elapsedMs > 0 ? chartConfig.colors[colorIndex++ % chartConfig.colors.length] : null,
  }));
});

const ringFill = computed(() => {
  const segments = rows.value.filter((row) => row.color);
  if (segments.length <= 1) return segments[0]?.color ?? 'var(--surface-2)';

  let elapsed = 0;
  const stops = segments.flatMap((row) => {
    const start = (elapsed / totalMs.value) * 360;
    elapsed += row.elapsedMs;
    const end = (elapsed / totalMs.value) * 360;
    const gap = Math.min(chartConfig.separatorDegrees, (end - start) / 8);
    return [`${row.color} ${start}deg ${end - gap}deg`, `var(--surface) ${end - gap}deg ${end}deg`];
  });
  return `conic-gradient(${stops.join(', ')})`;
});

async function openGroup(key: string) {
  selectedKey.value = key;
  await nextTick();
  backButton.value?.focus({ preventScroll: true });
}

async function returnToOverview() {
  const previousKey = selectedKey.value;
  selectedKey.value = undefined;
  await nextTick();
  const buttons = taskList.value?.querySelectorAll('button');
  Array.from(buttons ?? [])
    .find((button) => button.dataset.taskKey === previousKey)
    ?.focus({ preventScroll: true });
}
</script>

<template>
  <p v-if="!groups.length" class="task-stats-empty" role="status">这段时间暂无任务专注记录</p>
  <div v-else class="task-stats">
    <button
      v-if="canGoBack"
      ref="backButton"
      class="task-stats-back"
      type="button"
      @click="returnToOverview"
    >
      <ArrowLeft :size="16" aria-hidden="true" />
      返回全部任务
    </button>
    <div class="task-stats-chart">
      <div
        class="task-stats-ring"
        role="group"
        :aria-label="`${title} · ${totalTime}`"
        :style="{ '--ring-fill': ringFill }"
      >
        <div class="task-stats-ring-center" aria-hidden="true">
          <span class="task-stats-ring-title" :title="title">{{ title }}</span>
          <strong class="task-stats-ring-total">
            <span v-for="part in timeParts" :key="part.unit">{{ part.value }} {{ part.unit }}</span>
          </strong>
        </div>
      </div>
      <ul ref="taskList" class="task-stats-list" :aria-label="`${title}的计时明细`">
        <li v-for="row in rows" :key="row.key">
          <component
            :is="row.expandable ? 'button' : 'div'"
            class="task-stats-row"
            :type="row.expandable ? 'button' : undefined"
            :data-task-key="row.expandable ? row.key : undefined"
            @click="row.expandable && openGroup(row.key)"
          >
            <span
              class="task-stats-swatch"
              :style="row.color ? { backgroundColor: row.color } : undefined"
              aria-hidden="true"
            />
            <span class="task-stats-name">{{ row.title }}</span>
            <span class="task-stats-time">{{
              formatStudyTime(row.elapsedMs, row.displayMinutes)
            }}</span>
            <ChevronRight
              v-if="row.expandable"
              class="task-stats-chevron"
              :size="16"
              aria-hidden="true"
            />
          </component>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.task-stats {
  container-type: inline-size;
  margin-block-start: 16px;
  padding-block-start: 16px;
  border-block-start: 1px solid var(--line);
}
.task-stats-chart {
  display: grid;
  grid-template-columns: 184px minmax(0, 1fr);
  align-items: center;
  gap: clamp(24px, 5cqi, 40px);
  max-inline-size: 780px;
  margin-inline: auto;
  padding-block: 7px 4px;
}
.task-stats-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 4px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: 13px;
}
.task-stats-ring {
  display: grid;
  inline-size: 100%;
  aspect-ratio: 1;
  margin-inline: auto;
  padding: 22px;
  border-radius: 50%;
  background: var(--ring-fill);
}
.task-stats-ring-center {
  display: grid;
  min-width: 0;
  place-content: center;
  gap: 4px;
  padding-inline: 4px;
  border-radius: 50%;
  background: var(--surface);
  text-align: center;
}
.task-stats-ring-title {
  display: -webkit-box;
  overflow: hidden;
  color: var(--muted);
  font-size: 13px;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.task-stats-ring-total {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0 5px;
  color: var(--heading);
  font-size: 17px;
  font-weight: 650;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}
.task-stats-ring-total span {
  white-space: nowrap;
}
.task-stats-list {
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.task-stats-list > li + li {
  border-block-start: 1px solid var(--line);
}
.task-stats-row {
  display: grid;
  grid-template-columns: 9px minmax(0, 1fr) auto 16px;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 44px;
  padding: 8px 6px;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: 14px;
  text-align: start;
}
button.task-stats-row {
  border-radius: 6px;
}
button.task-stats-row:hover,
.task-stats-back:hover {
  background: var(--surface-2);
}
.task-stats-swatch {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  background: var(--surface-2);
}
.task-stats-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
.task-stats-time {
  justify-self: end;
  color: var(--heading);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.task-stats-chevron {
  color: var(--muted);
}
.task-stats-empty {
  margin: 0;
  padding: 20px 0 4px;
  color: var(--muted);
  text-align: center;
}
@container (max-width: 560px) {
  .task-stats-chart {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .task-stats-ring {
    inline-size: 158px;
    padding: 18px;
  }
  .task-stats-ring-total {
    font-size: 15px;
  }
}
@container (max-width: 350px) {
  .task-stats-row {
    grid-template-columns: 8px minmax(0, 1fr) auto 14px;
    gap: 6px;
    padding-inline: 3px;
    font-size: 13px;
  }
}
</style>

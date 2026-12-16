<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { NButton, NSelect } from 'naive-ui';
import { ArrowLeft } from 'lucide-vue-next';
import PageHeading from '@/shared/components/PageHeading.vue';
import FocusPeriodPicker from './FocusPeriodPicker.vue';
import { personalScope } from '@/modules/personal/access';
import FocusTaskStats from './FocusTaskStats.vue';
import TomatoGlyph from './TomatoGlyph.vue';
import { focusDurationParts, minuteMs, tomatoGrades, tomatoLabels } from './focusModel';
import {
  calendarFocusRange,
  dateFocusRange,
  focusCalendarDay,
  shiftLocalDay,
  summarizeFocus,
  type FocusRange,
} from './focusStats';
import {
  readFocusStatsParent,
  saveFocusStatsParent,
  readFocusStatsSelection,
  saveFocusStatsSelection,
  type FocusStatsSelection,
} from './focusStatsPreference';
import { summarizeTaskFocus } from './focusTaskStats';
import { useFocusTasks } from './focusTasks';
import { useFocusTimer } from './useFocusTimer';

const { records, now, statsTimeZone, readFailed, loadingRecords, reloadRecords, wakeClock } =
  useFocusTimer();
const { tasks } = useFocusTasks();
const statsConfig = {
  periods: [
    { value: 'today', label: '今日' },
    { value: 'week', label: '本周' },
    { value: 'lastWeek', label: '上周' },
    { value: 'month', label: '本月' },
    { value: 'year', label: '本年' },
  ],
} as const;
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const selection = ref(readFocusStatsSelection(focusCalendarDay(Date.now(), statsTimeZone.value)));
const period = computed(() => selection.value.period);
const pickedDates = computed(() =>
  selection.value.period === 'date' ? selection.value.dates : null,
);
const today = computed(() => focusCalendarDay(now.value, statsTimeZone.value));
const weeklyRange = computed(() => calendarFocusRange(today.value, 'week'));
const range = computed(() => {
  const current = selection.value;
  if (current.period === 'date') return dateFocusRange(...current.dates);
  if (current.period === 'today') return dateFocusRange(today.value);
  if (current.period === 'lastWeek') return calendarFocusRange(today.value, 'week', -1);
  return calendarFocusRange(today.value, current.period);
});
const weekly = computed(() =>
  summarizeFocus(records.value, weeklyRange.value, statsTimeZone.value),
);
const weeklyTime = computed(() => focusDurationParts(weekly.value.elapsedMs));
const taskGroups = computed(() =>
  summarizeTaskFocus(records.value, range.value, tasks.value, statsTimeZone.value),
);

const preferredKey = ref<string>();
watch(
  personalScope,
  (scope) => {
    preferredKey.value = readFocusStatsParent(scope);
  },
  { immediate: true },
);

const parents = computed(() =>
  taskGroups.value.filter((group) => group.children.some((child) => child.key !== 'direct')),
);
const parentOptions = computed(() =>
  parents.value.map(({ key, title }) => ({
    label: title,
    value: key,
  })),
);
// A temporary fallback for this period must not replace the user's choice.
const activeParent = computed(
  () => parents.value.find((group) => group.key === preferredKey.value) ?? parents.value[0],
);
const childRows = computed(() =>
  [...(activeParent.value?.children ?? [])].sort((a, b) => b.elapsedMs - a.elapsedMs),
);

function selectParent(key: string) {
  if (!parents.value.some((group) => group.key === key)) return;
  preferredKey.value = key;
  saveFocusStatsParent(personalScope.value, key);
}

let dayRefresh: number | undefined;
onMounted(() => {
  reloadRecords();
  wakeClock();
  dayRefresh = window.setInterval(wakeClock, minuteMs);
});
onUnmounted(() => window.clearInterval(dayRefresh));

function labelRange({ start, end }: FocusRange) {
  const last = shiftLocalDay(end, -1);
  return start === last
    ? dateFormat.format(start)
    : `${dateFormat.format(start)} – ${dateFormat.format(last)}`;
}

function selectPeriod(next: FocusStatsSelection) {
  selection.value = next;
  saveFocusStatsSelection(next);
}
</script>

<template>
  <PageHeading title="数据统计">
    <RouterLink v-slot="{ href, navigate }" to="/time-records" custom>
      <NButton tag="a" :href="href" @click="navigate">
        <template #icon><ArrowLeft :size="16" /></template>
        返回时间记录
      </NButton>
    </RouterLink>
  </PageHeading>

  <div v-if="readFailed" class="stats-card stats-state">
    <p role="status">暂时无法读取学习记录。</p>
    <NButton size="small" @click="reloadRecords">重试读取</NButton>
  </div>
  <p v-else-if="loadingRecords" class="stats-card stats-state" role="status">正在读取学习记录…</p>
  <template v-else>
    <section class="stats-card weekly-card" aria-labelledby="weekly-heading">
      <header class="stats-header">
        <h2 id="weekly-heading">本周专注</h2>
        <span>{{ labelRange(weeklyRange) }}</span>
      </header>
      <div class="weekly-body">
        <dl class="weekly-metrics">
          <div>
            <dt>专注时长</dt>
            <dd>
              <span v-for="part in weeklyTime" :key="part.unit" class="duration-part">
                <strong>{{ part.value }}</strong> {{ part.unit }}
              </span>
            </dd>
          </div>
          <div>
            <dt>番茄收获</dt>
            <dd>
              <strong>{{ weekly.count }}</strong> 枚
            </dd>
          </div>
        </dl>
        <dl class="weekly-tomatoes">
          <div v-for="grade in tomatoGrades" :key="grade">
            <dt>
              <TomatoGlyph :grade="grade" :half="weekly.counts[grade] === 0.5" />
              {{ tomatoLabels[grade] }}
            </dt>
            <dd>{{ weekly.counts[grade] }} 枚</dd>
          </div>
        </dl>
      </div>
    </section>

    <div class="stats-results">
      <div class="stats-card period-controls" role="group" aria-label="统计时段">
        <div class="period-filter">
          <div class="stats-segments" role="group" aria-label="快捷周期">
            <button
              v-for="option in statsConfig.periods"
              :key="option.value"
              type="button"
              :aria-pressed="period === option.value"
              @click="selectPeriod({ period: option.value })"
            >
              {{ option.label }}
            </button>
          </div>
          <FocusPeriodPicker
            :value="pickedDates"
            :latest="today"
            @apply="selectPeriod({ period: 'date', dates: $event })"
          />
        </div>
        <span v-if="period !== 'date'" class="period-date-range" aria-live="polite">
          {{ labelRange(range) }}
        </span>
      </div>

      <div class="stats-panels">
        <section class="stats-card" aria-labelledby="task-stats-heading">
          <header class="stats-header">
            <h2 id="task-stats-heading">父任务统计</h2>
          </header>
          <FocusTaskStats
            v-if="taskGroups.length"
            title="全部任务"
            :rows="taskGroups"
            :parents="parents"
            :selected-key="activeParent?.key"
            @select="selectParent"
          />
          <p v-else class="stats-state" role="status">这段时间暂无任务专注记录</p>
        </section>

        <section class="stats-card" aria-labelledby="child-stats-heading">
          <header class="stats-header">
            <h2 id="child-stats-heading">子任务统计</h2>
            <NSelect
              v-if="activeParent"
              class="parent-picker"
              aria-label="选择父任务"
              size="small"
              filterable
              :value="activeParent.key"
              :options="parentOptions"
              @update:value="selectParent"
            />
          </header>
          <FocusTaskStats v-if="activeParent" :title="activeParent.title" :rows="childRows" />
          <p v-else class="stats-state" role="status">该时段暂无子任务记录</p>
        </section>
      </div>
    </div>
  </template>
</template>

<style scoped>
.stats-card {
  min-width: 0;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.stats-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.stats-header h2 {
  margin: 0;
  color: var(--heading);
  font-size: 18px;
  font-weight: 650;
}
.stats-header > span,
.period-date-range {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.weekly-body {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(220px, 3fr);
  gap: clamp(16px, 2.4vw, 30px);
  align-items: center;
  margin-top: 18px;
}
.weekly-body dl {
  margin: 0;
}
.weekly-body dd {
  margin: 0;
  color: var(--heading);
  font-variant-numeric: tabular-nums;
}
.weekly-metrics {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  border-radius: 8px;
  background: var(--surface-2);
}
.weekly-metrics > div {
  min-width: 0;
  padding: clamp(12px, 2vw, 24px);
}
.weekly-metrics > div + div {
  border-inline-start: 1px solid var(--line);
}
.weekly-metrics dt {
  color: var(--muted);
  font-size: 13px;
}
.weekly-metrics dd {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 6px;
  margin-top: 8px;
  font-size: 13px;
}
.duration-part {
  white-space: nowrap;
}
.weekly-metrics strong {
  font-size: clamp(29px, 3.2vw, 48px);
  font-weight: 660;
  line-height: 1.06;
  letter-spacing: -0.035em;
}
.weekly-metrics .duration-part + .duration-part strong {
  font-size: clamp(19px, 2.15vw, 31px);
}
.weekly-tomatoes > div {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 6px 0;
}
.weekly-tomatoes > div + div {
  border-top: 1px solid var(--line);
}
.weekly-tomatoes dt {
  display: flex;
  align-items: center;
  gap: 8px;
}
.weekly-tomatoes dd {
  text-align: end;
}
.stats-results {
  container: focus-stats / inline-size;
  margin-top: 16px;
}
.stats-panels {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  margin-top: 16px;
}
.stats-panels .stats-header {
  min-height: 32px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
  box-sizing: content-box;
}
.stats-header .parent-picker {
  width: min(52%, 210px);
}
@container focus-stats (min-width: 760px) {
  .stats-panels {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.stats-segments {
  display: inline-flex;
  align-items: stretch;
  padding: 3px;
  border-radius: 7px;
  background: var(--surface-2);
}
.stats-segments button {
  min-width: 42px;
  min-height: 30px;
  padding: 3px 12px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.stats-segments button[aria-pressed='true'] {
  border-color: var(--line);
  background: var(--surface);
  color: var(--heading);
  font-weight: 600;
}
.period-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  justify-content: space-between;
  padding-block: 12px;
}
.period-filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-width: 0;
}
.stats-state {
  margin: 0;
  padding: 28px 8px;
  color: var(--muted);
  text-align: center;
}
.stats-state p {
  margin: 0 0 12px;
}

@media (max-width: 760px) {
  .weekly-body {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .weekly-tomatoes > div {
    padding-block: 4px;
  }
  .stats-segments button {
    min-height: 38px;
    padding-inline: 9px;
  }
}
</style>

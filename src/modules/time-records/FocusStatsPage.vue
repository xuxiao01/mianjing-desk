<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NButton, NDatePicker } from 'naive-ui';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-vue-next';
import PageHeading from '@/shared/components/PageHeading.vue';
import FocusStatsTrend from './FocusStatsTrend.vue';
import TomatoGlyph from './TomatoGlyph.vue';
import { minuteMs, tomatoGrades, tomatoLabels } from './focusModel';
import {
  calendarFocusRange,
  dateFocusGranularity,
  dateFocusRange,
  focusDurationParts,
  focusTrend,
  formatFocusDuration,
  localDay,
  shiftLocalDay,
  summarizeFocus,
  type FocusCalendarPeriod,
  type FocusRange,
} from './focusStats';
import { createDemoFocusRecords } from './focusStatsDemo';
import { useFocusTimer } from './useFocusTimer';

const route = useRoute();
const { records, now, readFailed, loadingRecords, reloadRecords, wakeClock } = useFocusTimer();
const statsConfig = {
  periods: [
    { value: 'week', label: '周' },
    { value: 'month', label: '月' },
    { value: 'year', label: '年' },
    { value: 'date', label: '日期' },
  ],
  dateModes: [
    { value: 'day', label: '单日' },
    { value: 'range', label: '日期范围' },
  ],
} as const;
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const period = ref<FocusCalendarPeriod | 'date'>('week');
const offset = ref(0);
const dateMode = ref<'day' | 'range'>('day');
const pickedDay = ref<number | null>(null);
const pickedRange = ref<[number, number] | null>(null);
const today = computed(() => localDay(now.value));
const selectedDay = computed(() => pickedDay.value ?? today.value);
const selectedDates = computed<[number, number]>(
  () => pickedRange.value ?? [selectedDay.value, selectedDay.value],
);
const isDemo = computed(() => import.meta.env.DEV && route.query.demo === '1');
const demoRecords = import.meta.env.DEV
  ? computed(() => createDemoFocusRecords(today.value))
  : undefined;
const source = computed(() => (isDemo.value && demoRecords ? demoRecords.value : records.value));
const weeklyRange = computed(() => calendarFocusRange(today.value, 'week'));
const range = computed(() =>
  period.value === 'date'
    ? dateMode.value === 'day'
      ? dateFocusRange(selectedDay.value)
      : dateFocusRange(...selectedDates.value)
    : calendarFocusRange(today.value, period.value, offset.value),
);
const granularity = computed(() => {
  if (period.value === 'year') return 'month';
  return period.value === 'date' ? dateFocusGranularity(range.value) : 'day';
});
const weekly = computed(() => summarizeFocus(source.value, weeklyRange.value));
const weeklyTime = computed(() => focusDurationParts(weekly.value.elapsedMs));
const selected = computed(() => summarizeFocus(source.value, range.value));
const buckets = computed(() => focusTrend(source.value, range.value, granularity.value));

watch(
  isDemo,
  (demo) => {
    if (!demo) reloadRecords();
  },
  { immediate: true },
);

let dayRefresh: number | undefined;
onMounted(() => {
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

function choosePeriod(next: typeof period.value) {
  if (period.value === next) return;
  offset.value = 0;
  period.value = next;
}

function isFuture(value: number) {
  return localDay(value) > today.value;
}

function setDay(value: number | null) {
  if (value !== null && !isFuture(value)) pickedDay.value = localDay(value);
}

function setRangeDate(value: number | null, edge: 'start' | 'end') {
  if (value === null || isFuture(value)) return;
  const day = localDay(value);
  const [start, end] = selectedDates.value;
  pickedRange.value = edge === 'start' ? [day, Math.max(day, end)] : [Math.min(start, day), day];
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

  <div v-if="isDemo" class="demo-strip">
    <span><strong>示例数据</strong> · 用于预览统计效果</span>
    <RouterLink to="/time-records/stats">查看真实数据</RouterLink>
  </div>

  <div v-if="readFailed && !isDemo" class="stats-card stats-state">
    <p role="status">暂时无法读取学习记录。</p>
    <NButton size="small" @click="reloadRecords">重试读取</NButton>
  </div>
  <p v-else-if="loadingRecords && !isDemo" class="stats-card stats-state" role="status">
    正在读取学习记录…
  </p>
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

    <section class="stats-card trend-card" aria-labelledby="trend-heading">
      <header class="stats-header">
        <h2 id="trend-heading">专注趋势</h2>
        <div class="stats-segments" role="group" aria-label="统计周期">
          <button
            v-for="option in statsConfig.periods"
            :key="option.value"
            type="button"
            :aria-pressed="period === option.value"
            @click="choosePeriod(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </header>

      <div class="period-controls">
        <template v-if="period === 'date'">
          <div class="stats-segments" role="group" aria-label="日期选择方式">
            <button
              v-for="option in statsConfig.dateModes"
              :key="option.value"
              type="button"
              :aria-pressed="dateMode === option.value"
              @click="dateMode = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <div class="date-fields">
            <label v-if="dateMode === 'day'" class="date-field">
              <span>日期</span>
              <NDatePicker
                type="date"
                :value="selectedDay"
                :is-date-disabled="isFuture"
                @update:value="setDay"
              />
            </label>
            <template v-else>
              <label class="date-field">
                <span>开始日期</span>
                <NDatePicker
                  type="date"
                  :value="selectedDates[0]"
                  :is-date-disabled="isFuture"
                  @update:value="setRangeDate($event, 'start')"
                />
              </label>
              <label class="date-field">
                <span>结束日期</span>
                <NDatePicker
                  type="date"
                  :value="selectedDates[1]"
                  :is-date-disabled="isFuture"
                  @update:value="setRangeDate($event, 'end')"
                />
              </label>
            </template>
          </div>
        </template>
        <div v-else class="period-navigation">
          <NButton size="small" quaternary aria-label="上一期" @click="offset--">
            <template #icon><ChevronLeft :size="18" /></template>
          </NButton>
          <span aria-live="polite">{{ labelRange(range) }}</span>
          <NButton
            size="small"
            quaternary
            aria-label="下一期"
            :disabled="offset === 0"
            @click="offset++"
          >
            <template #icon><ChevronRight :size="18" /></template>
          </NButton>
        </div>
      </div>

      <div class="period-metrics" aria-label="所选时段汇总">
        <dl class="period-totals">
          <div>
            <dt>专注时长</dt>
            <dd>{{ formatFocusDuration(selected.elapsedMs) }}</dd>
          </div>
          <div>
            <dt>番茄收获</dt>
            <dd>{{ selected.count }} 枚</dd>
          </div>
        </dl>
        <ul class="period-tomatoes">
          <li v-for="grade in tomatoGrades" :key="grade">
            <TomatoGlyph :grade="grade" :half="selected.counts[grade] === 0.5" />
            <span>{{ tomatoLabels[grade] }}</span>
            <strong>{{ selected.counts[grade] }}</strong>
          </li>
        </ul>
      </div>

      <FocusStatsTrend
        v-if="selected.elapsedMs"
        :buckets="buckets"
        :granularity="granularity"
        :show-weekdays="period === 'week'"
      />
      <p v-else class="stats-state" role="status">这段时间暂无学习记录</p>
    </section>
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
.demo-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 13px;
}
.demo-strip strong,
.demo-strip a {
  color: var(--heading);
}
.demo-strip a {
  padding: 4px 0;
  text-decoration: underline;
  text-underline-offset: 3px;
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
.period-navigation > span {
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
.weekly-body dl,
.period-totals {
  margin: 0;
}
.weekly-body dd,
.period-totals dd {
  margin: 0;
  color: var(--heading);
  font-variant-numeric: tabular-nums;
}
.weekly-metrics,
.period-totals {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
}
.weekly-metrics {
  border-radius: 8px;
  background: var(--surface-2);
}
.weekly-metrics > div {
  min-width: 0;
  padding: clamp(12px, 2vw, 24px);
}
.weekly-metrics > div + div,
.period-totals > div + div {
  border-inline-start: 1px solid var(--line);
}
.weekly-metrics dt,
.period-totals dt {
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
.trend-card {
  margin-top: 16px;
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
  align-items: end;
  gap: 10px 14px;
  min-height: 36px;
  margin-top: 12px;
}
.period-navigation {
  display: flex;
  align-items: center;
  gap: 7px;
}
.period-navigation .n-button {
  width: 36px;
  height: 36px;
}
.date-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  min-width: 0;
}
.date-field {
  display: grid;
  gap: 4px;
  width: 144px;
  max-width: 100%;
  color: var(--muted);
  font-size: 12px;
}
.period-metrics {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px 20px;
  margin-top: 14px;
  padding: 12px 14px;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}
.period-totals {
  min-width: min(270px, 100%);
  gap: 10px;
}
.period-totals > div + div {
  padding-inline-start: 14px;
}
.period-totals dd {
  margin-top: 2px;
  font-size: 16px;
  font-weight: 600;
}
.period-tomatoes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin: 0;
  padding: 0;
  color: var(--muted);
  font-size: 12px;
  list-style: none;
}
.period-tomatoes li {
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.period-tomatoes .tomato-glyph {
  font-size: 16px;
}
.period-tomatoes strong {
  font-variant-numeric: tabular-nums;
  color: var(--heading);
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
  .period-metrics {
    padding-inline: 0;
  }
  .stats-segments button,
  .period-navigation .n-button {
    min-height: 36px;
  }
}
</style>

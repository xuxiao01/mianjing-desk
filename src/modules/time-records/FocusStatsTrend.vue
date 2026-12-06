<script setup lang="ts">
import { computed } from 'vue';
import { minuteMs } from './focusModel';
import { formatFocusDuration, type FocusBucket, type FocusGranularity } from './focusStats';

const props = defineProps<{
  buckets: FocusBucket[];
  granularity: FocusGranularity;
  showWeekdays: boolean;
}>();

const formats = {
  month: new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' }),
  day: new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }),
  weekday: new Intl.DateTimeFormat('zh-CN', { weekday: 'short' }),
  decimal: new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }),
};

const chartConfig = {
  intervals: 4,
  maxLabels: 7,
  tickUnitsMs: [60 * minuteMs, 15 * minuteMs, 5 * minuteMs, minuteMs, 15_000, 5000, 1000],
};
const ticks = computed(() => {
  const maximum = props.buckets.reduce((max, bucket) => Math.max(max, bucket.elapsedMs), 0);
  const target = maximum / chartConfig.intervals;
  const unit = chartConfig.tickUnitsMs.find((increment) => increment * 2 <= target) ?? 1000;
  const step = Math.max(unit, Math.ceil(target / unit) * unit);
  return Array.from(
    { length: chartConfig.intervals + 1 },
    (_, index) => (chartConfig.intervals - index) * step,
  );
});
const labelStep = computed(() => Math.ceil(props.buckets.length / chartConfig.maxLabels));

function axisLabel(elapsedMs: number): string {
  if (!elapsedMs) return '0';
  if (elapsedMs < minuteMs) return `${elapsedMs / 1000} 秒`;
  if (elapsedMs < 60 * minuteMs) return `${formats.decimal.format(elapsedMs / minuteMs)} 分`;
  return `${formats.decimal.format(elapsedMs / (60 * minuteMs))} 小时`;
}

function label(timestamp: number): string {
  if (props.showWeekdays) return formats.weekday.format(timestamp);
  const date = new Date(timestamp);
  if (props.granularity === 'month') {
    return date.getMonth() === 0 && props.buckets.length > 12
      ? `${date.getFullYear()}年`
      : `${date.getMonth() + 1}月`;
  }
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function fullDate(timestamp: number): string {
  return formats[props.granularity].format(timestamp);
}
</script>

<template>
  <div class="trend-chart" aria-hidden="true">
    <ol class="trend-axis">
      <li v-for="tick in ticks" :key="tick">{{ axisLabel(tick) }}</li>
    </ol>
    <div class="trend-scroll">
      <div class="trend-plot" :style="{ '--bar-count': buckets.length }">
        <div class="trend-grid">
          <span v-for="tick in ticks" :key="tick" />
        </div>
        <div
          v-for="(bucket, index) in buckets"
          :key="bucket.start"
          class="trend-column"
          :title="`${fullDate(bucket.start)} · ${formatFocusDuration(bucket.elapsedMs)} · ${bucket.count} 枚番茄`"
        >
          <span
            v-if="bucket.elapsedMs"
            class="trend-bar"
            :style="{ '--bar-height': `${(100 * bucket.elapsedMs) / ticks[0]!}%` }"
          />
          <span v-if="index % labelStep === 0" class="trend-label">{{ label(bucket.start) }}</span>
        </div>
      </div>
    </div>
  </div>
  <details class="trend-details">
    <summary>查看统计明细</summary>
    <div class="trend-table-scroll" tabindex="0" role="region" aria-label="专注明细">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ granularity === 'month' ? '月份' : '日期' }}</th>
            <th scope="col">专注时长</th>
            <th scope="col">番茄</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="bucket in buckets" :key="bucket.start">
            <td>{{ fullDate(bucket.start) }}</td>
            <td>{{ formatFocusDuration(bucket.elapsedMs) }}</td>
            <td>{{ bucket.count }} 枚</td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>

<style scoped>
.trend-chart {
  --plot-height: clamp(148px, 23vh, 232px);
  --label-height: 32px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding-top: 20px;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.trend-axis,
.trend-grid {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: var(--plot-height);
  margin: 0;
  padding: 0;
}
.trend-axis {
  position: relative;
  top: -0.75em;
  height: calc(var(--plot-height) + 1.5em);
  text-align: right;
  white-space: nowrap;
  list-style: none;
}
.trend-scroll {
  overflow: auto hidden;
}
.trend-plot {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--bar-count), minmax(0, 1fr));
  align-items: end;
  min-width: calc(var(--bar-count) * 7px + 24px);
  height: calc(var(--plot-height) + var(--label-height));
  padding: 0 12px var(--label-height);
}
.trend-grid {
  position: absolute;
  inset: 0 0 auto;
  pointer-events: none;
}
.trend-grid span {
  width: 100%;
  border-top: 1px solid var(--line);
}
.trend-grid span:last-child {
  border-color: var(--control-line, var(--line));
}
.trend-column {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: end;
  height: 100%;
}
.trend-bar {
  width: min(60%, 44px);
  height: max(2px, var(--bar-height));
  border-radius: 4px 4px 0 0;
  background: var(--heading);
  opacity: 0.78;
}
.trend-column:hover .trend-bar {
  opacity: 1;
}
.trend-label {
  position: absolute;
  top: calc(100% + 8px);
  white-space: nowrap;
}
.trend-details {
  margin-top: 8px;
  border-top: 1px solid var(--line);
}
.trend-details summary {
  width: fit-content;
  padding: 10px 0 2px;
  color: var(--text);
  font-size: 13px;
  cursor: pointer;
}
.trend-table-scroll {
  max-height: 320px;
  margin-top: 12px;
  overflow: auto;
}
.trend-table-scroll table {
  width: 100%;
  border-spacing: 0;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.trend-table-scroll :is(th, td) {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  text-align: start;
}
.trend-table-scroll th {
  position: sticky;
  top: 0;
  background: var(--surface-2);
}
@media (max-width: 760px) {
  .trend-chart {
    gap: 7px;
    font-size: 11px;
  }
}
</style>

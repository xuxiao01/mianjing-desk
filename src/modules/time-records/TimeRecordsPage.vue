<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue';
import { NButton, NPagination, useDialog, type DialogReactive } from 'naive-ui';
import { ChartColumnIncreasing, ListTodo } from 'lucide-vue-next';
import { personalScope } from '@/modules/personal/access';
import PageHeading from '@/shared/components/PageHeading.vue';
import FocusTimerCard from './FocusTimerCard.vue';
import TomatoGlyph from './TomatoGlyph.vue';
import {
  focusDurationParts,
  formatStudyTime,
  minuteMs,
  tomatoGrades,
  tomatoLabels,
  type FocusRecord,
} from './focusModel';
import { dateFocusRange, focusCalendarDay, summarizeFocus } from './focusStats';
import { useFocusTasks } from './focusTasks';
import { useFocusMessages } from './useFocusMessages';
import { useFocusTimer } from './useFocusTimer';

const timer = useFocusTimer();
const {
  records,
  now,
  statsTimeZone,
  readFailed,
  loadingRecords,
  reloadRecords,
  removeRecord,
  wakeClock,
} = timer;
const { tasks, readFailed: taskReadFailed, loading: tasksLoading, reloadTasks } = useFocusTasks();
const dialog = useDialog();
const notify = useFocusMessages(timer);
const recordsHeading = ref<HTMLElement>();
let confirmation: DialogReactive | undefined;
let deleting = false;
const pageSize = 10;
const page = ref(1);
const pageCount = computed(() => Math.max(1, Math.ceil(records.value.length / pageSize)));
const sortedRecords = computed(() => [...records.value].sort((a, b) => b.endedAt - a.endedAt));
watch(pageCount, (count) => {
  page.value = Math.min(page.value, count);
});
const todayDate = computed(() => focusCalendarDay(now.value, statsTimeZone.value));
const today = computed(() => {
  const { elapsedMs, count, counts } = summarizeFocus(
    records.value,
    dateFocusRange(todayDate.value),
    statsTimeZone.value,
  );
  return {
    parts: focusDurationParts(elapsedMs),
    count,
    counts,
  };
});

const dateFormat = computed(
  () =>
    new Intl.DateTimeFormat('zh-CN', {
      timeZone: statsTimeZone.value,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }),
);
const timeFormat = computed(
  () =>
    new Intl.DateTimeFormat('zh-CN', {
      timeZone: statsTimeZone.value,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
);

function recordTime({ openedAt, elapsedMs }: FocusRecord) {
  if (openedAt === null) {
    const detail = '未记录开始时间';
    return { date: '—', detail, timeLabel: detail };
  }
  const end = openedAt + elapsedMs;
  const date = dateFormat.value.format(openedAt);
  const endDate = dateFormat.value.format(end);
  const endTime = timeFormat.value.format(end);
  const endLabel = endDate === date ? endTime : `${endDate} ${endTime}`;
  const detail = `${timeFormat.value.format(openedAt)} – ${endLabel}`;
  return { date, detail, timeLabel: `${date} ${detail}` };
}

const visibleRows = computed(() => {
  const start = (page.value - 1) * pageSize;
  return sortedRecords.value
    .slice(start, start + pageSize)
    .map((record) => ({ record, ...recordTime(record) }));
});

function confirmRemoval(record: FocusRecord, timeLabel: string, event: MouseEvent) {
  if (confirmation) return;
  const scope = personalScope.value;
  const trigger = event.currentTarget as HTMLElement;
  confirmation = dialog.warning({
    title: '删除学习记录？',
    content: `${timeLabel} · 专注 ${formatStudyTime(record.elapsedMs)}`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (scope !== personalScope.value) return true;
      if (deleting) return false;
      deleting = true;
      try {
        await removeRecord(record.id);
        if (scope === personalScope.value) notify('success', '已删除专注记录');
        return true;
      } catch {
        if (scope !== personalScope.value) return true;
        notify('error', '删除失败，请重试。');
        return false;
      } finally {
        deleting = false;
      }
    },
    onAfterLeave: () => {
      confirmation = undefined;
      void nextTick(() => {
        const target = trigger.isConnected ? trigger : recordsHeading.value;
        target?.focus({ preventScroll: true });
      });
    },
  });
}

let dayRefresh: number | undefined;
onMounted(() => {
  reloadRecords();
  wakeClock();
  dayRefresh = window.setInterval(wakeClock, minuteMs);
});
watch(personalScope, () => confirmation?.destroy());
onBeforeUnmount(() => confirmation?.destroy());
onUnmounted(() => window.clearInterval(dayRefresh));
</script>

<template>
  <PageHeading class="time-records-heading" title="时间记录">
    <div class="focus-heading-actions">
      <RouterLink v-slot="{ href, navigate }" to="/time-records/tasks" custom>
        <NButton tag="a" :href="href" @click="navigate">
          <template #icon><ListTodo :size="17" /></template>
          任务清单
        </NButton>
      </RouterLink>
      <RouterLink v-slot="{ href, navigate }" to="/time-records/stats" custom>
        <NButton tag="a" :href="href" @click="navigate">
          <template #icon><ChartColumnIncreasing :size="17" /></template>
          数据统计
        </NButton>
      </RouterLink>
    </div>
  </PageHeading>

  <FocusTimerCard
    :tasks="tasks"
    :tasks-unavailable="tasksLoading || taskReadFailed"
    @start-warning="notify('warning', $event)"
  >
    <p v-if="tasksLoading || taskReadFailed" class="muted" role="status">
      {{ tasksLoading ? '正在读取任务…' : '暂时无法读取任务清单。' }}
      <NButton v-if="taskReadFailed" size="tiny" @click="reloadTasks">重试读取</NButton>
    </p>
    <template #today>
      <section class="summary-card" aria-labelledby="focus-today-heading">
        <h2 id="focus-today-heading" class="visually-hidden">今日专注</h2>
        <p v-if="loadingRecords || readFailed" class="muted" role="status">
          {{ loadingRecords ? '正在读取学习记录…' : '暂时无法计算今日统计。' }}
        </p>
        <dl v-else class="focus-metrics">
          <div>
            <dt>今日已记录</dt>
            <dd>
              <span v-for="part in today.parts" :key="part.unit" class="today-part">
                <strong>{{ part.value }}</strong> {{ part.unit }}
              </span>
            </dd>
          </div>
          <div>
            <dt>番茄收获</dt>
            <dd>
              <strong>{{ today.count }}</strong> 枚
            </dd>
          </div>
        </dl>
        <ul v-if="!loadingRecords && !readFailed" class="today-tomatoes">
          <li v-for="grade in tomatoGrades" :key="grade" :title="tomatoLabels[grade]">
            <TomatoGlyph :grade="grade" :half="today.counts[grade] === 0.5" />
            <span class="visually-hidden">{{ tomatoLabels[grade] }}</span>
            <strong>{{ today.counts[grade] }}<span class="visually-hidden"> 枚</span></strong>
          </li>
        </ul>
      </section>
    </template>
  </FocusTimerCard>

  <section class="records-card" aria-labelledby="focus-record-heading">
    <h2 id="focus-record-heading" ref="recordsHeading" tabindex="-1">专注记录</h2>
    <div v-if="readFailed" class="history-message">
      <p class="muted" role="status">暂时无法读取学习记录。</p>
      <NButton size="small" @click="reloadRecords">重试读取</NButton>
    </div>
    <p v-else-if="loadingRecords" class="history-message muted" role="status">正在读取学习记录…</p>
    <p v-else-if="!records.length" class="history-message muted">暂无学习记录</p>
    <template v-else>
      <table class="focus-history">
        <colgroup>
          <col class="history-time-col" />
          <col class="history-duration-col" />
          <col />
          <col class="history-action-col" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">时间</th>
            <th scope="col">专注用时</th>
            <th scope="col">番茄</th>
            <th scope="col" class="history-action">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ record, date, detail, timeLabel } in visibleRows" :key="record.id">
            <td>
              <span class="history-date">{{ date }}</span>
              <span class="record-detail">{{ detail }}</span>
            </td>
            <td class="history-duration">
              <template
                v-for="(part, index) in focusDurationParts(record.elapsedMs)"
                :key="part.unit"
              >
                {{ index ? ' ' : '' }}<span>{{ part.value }} {{ part.unit }}</span>
              </template>
            </td>
            <td>
              <div v-if="record.reward" class="record-tomato">
                <TomatoGlyph :grade="record.reward.grade" :half="record.reward.count === 0.5" />
                <div>
                  {{ tomatoLabels[record.reward.grade] }}
                  <span class="reward-count">{{ record.reward.count }} 枚</span>
                </div>
              </div>
              <span v-else class="muted">—</span>
            </td>
            <td class="history-action">
              <NButton
                class="history-delete"
                quaternary
                size="small"
                type="error"
                :aria-label="`删除 ${timeLabel} 的学习记录`"
                @click="confirmRemoval(record, timeLabel, $event)"
              >
                删除
              </NButton>
            </td>
          </tr>
        </tbody>
      </table>
      <div class="records-pagination">
        <span>共 {{ records.length }} 条</span>
        <nav v-if="pageCount > 1" aria-label="专注记录分页">
          <NPagination
            v-model:page="page"
            :page-size="pageSize"
            :item-count="records.length"
            :page-slot="5"
          />
        </nav>
      </div>
    </template>
  </section>
</template>

<style scoped>
.time-records-heading {
  flex-wrap: wrap;
}
.time-records-heading :deep(.heading-actions) {
  max-width: 100%;
  margin-inline-start: auto;
}
.focus-heading-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.records-card {
  min-width: 0;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

.records-card h2 {
  margin: 0;
  color: var(--heading);
  font-size: 18px;
  font-weight: 650;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
  overflow: hidden;
  white-space: nowrap;
}
.summary-card {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  padding-block: 18px;
  border-top: 1px solid #e6e3dc;
}
.focus-metrics,
.focus-metrics > div,
.today-tomatoes,
.today-tomatoes li {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.focus-metrics {
  flex: 1;
  justify-content: space-between;
}
.focus-metrics dt {
  color: var(--muted);
  font-size: 13px;
}
.focus-metrics dd {
  margin: 0;
  color: var(--heading);
  font-size: 14px;
}
.focus-metrics strong {
  font-size: clamp(21px, 3cqi, 29px);
  line-height: 1.1;
}
.today-part {
  display: inline-block;
  white-space: nowrap;
}
.today-part + .today-part {
  margin-inline-start: 6px;
}
.today-tomatoes {
  gap: 16px;
  padding: 0 0 0 16px;
  border-left: 1px solid var(--line-strong);
  list-style: none;
}
.today-tomatoes li {
  gap: 4px;
}
.today-tomatoes strong {
  font-weight: 600;
}
.today-tomatoes strong::before {
  content: '×' / '';
  margin-right: 3px;
}
.today-tomatoes .tomato-glyph {
  font-size: 22px;
}
@container focus-timer (width < 680px) {
  .summary-card {
    flex-direction: column;
    gap: 14px;
    padding-block: 14px;
  }
  .focus-metrics {
    width: 100%;
    justify-content: space-around;
  }
  .focus-metrics > div {
    flex-direction: column;
    gap: 4px;
  }
  .focus-metrics > div + div {
    border-left: 1px solid var(--line);
    padding-left: 8%;
  }
  .today-tomatoes {
    padding: 0;
    border: 0;
    gap: 22px;
  }
}
.records-card {
  margin-top: 16px;
}
.focus-history {
  width: 100%;
  margin-top: 16px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
  color: var(--text);
  font-size: 14px;
}
.history-time-col {
  width: 41%;
}
.history-duration-col {
  width: 29%;
}
.history-action-col {
  width: 80px;
}
.focus-history th {
  background: var(--surface-2);
  color: var(--muted);
  font-weight: 600;
  text-align: left;
}
.focus-history th:first-child {
  border-radius: 6px 0 0 6px;
}
.focus-history th:last-child {
  border-radius: 0 6px 6px 0;
}
.focus-history th,
.focus-history td {
  padding: 10px 12px;
  overflow-wrap: anywhere;
}
.focus-history tbody tr + tr td {
  border-top: 1px solid var(--line);
}
.focus-history .history-action {
  text-align: center;
}
.history-delete {
  min-width: 44px;
  min-height: 36px;
}
.history-duration {
  font-variant-numeric: tabular-nums;
}
.history-duration span {
  display: inline-block;
}
.history-date,
.record-detail {
  display: block;
  font-variant-numeric: tabular-nums;
}
.record-detail {
  margin-top: 3px;
  color: var(--muted);
  font-size: 12px;
}
.record-tomato {
  display: flex;
  align-items: center;
  gap: 6px;
}
.reward-count {
  display: block;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.history-message {
  margin: 0;
  padding: 20px 0 4px;
  text-align: center;
}
.records-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding-top: 16px;
  color: var(--muted);
  font-size: 13px;
}
.history-message p {
  margin-top: 0;
}
@media (max-width: 760px) {
  .focus-history {
    font-size: 12px;
  }
  .history-time-col {
    width: 33%;
  }
  .history-duration-col {
    width: 24%;
  }
  .history-action-col {
    width: 50px;
  }
  .focus-history th,
  .focus-history td {
    padding: 8px 3px;
  }
  .history-delete {
    min-height: 44px;
  }
  .record-tomato {
    gap: 4px;
  }
  .record-tomato .tomato-glyph {
    font-size: 16px;
  }
}
@media (max-width: 360px) {
  .record-tomato .tomato-glyph {
    display: none;
  }
}
</style>

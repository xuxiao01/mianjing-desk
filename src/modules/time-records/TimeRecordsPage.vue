<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref } from 'vue';
import { NButton, useDialog, useMessage, type DialogReactive } from 'naive-ui';
import { ChartColumnIncreasing, ListTodo, Monitor } from 'lucide-vue-next';
import PageHeading from '@/shared/components/PageHeading.vue';
import FocusTimerCard from './FocusTimerCard.vue';
import TomatoGlyph from './TomatoGlyph.vue';
import { focusCompanionUI } from './focusCompanion';
import { allocationRows } from './focusAllocation';
import {
  focusModeLabels,
  formatStudyTime,
  minuteMs,
  tomatoGrades,
  tomatoLabels,
  type FocusRecord,
} from './focusModel';
import { dateFocusRange, localDay, summarizeFocus } from './focusStats';
import { useFocusTasks } from './focusTasks';
import { useFocusTimer } from './useFocusTimer';

const { records, now, readFailed, loadingRecords, reloadRecords, removeRecord, wakeClock } =
  useFocusTimer();
const { tasks, readFailed: taskReadFailed, loading: tasksLoading, reloadTasks } = useFocusTasks();
const dialog = useDialog();
const message = useMessage();
const { available: macAvailable, status: macStatus, connect, disconnect } = focusCompanionUI;
function toggleMacConnection() {
  if (macStatus.value === 'off' || macStatus.value === 'error') connect();
  else disconnect();
}

const recordsHeading = ref<HTMLElement>();
let confirmation: DialogReactive | undefined;
let deleting = false;
const pageLength = 20;
const limit = ref(pageLength);
const visibleRecords = computed(() =>
  records.value.slice(0, limit.value).map((record) => ({ record, rows: allocationRows(record) })),
);
const todayDate = computed(() => localDay(now.value));
const today = computed(() => {
  const { elapsedMs, count, counts } = summarizeFocus(
    records.value,
    dateFocusRange(todayDate.value),
  );
  const minutes = Math.floor(elapsedMs / minuteMs);
  const seconds = Math.floor(elapsedMs / 1000) % 60;
  const showMinutes = minutes > 0 || seconds === 0;
  return {
    timeValue: showMinutes ? minutes : seconds,
    timeUnit: showMinutes ? '分钟' : '秒',
    extraSeconds: minutes > 0 ? seconds : 0,
    count,
    counts,
  };
});

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function timeRange(record: FocusRecord) {
  const end = timeFormat.format(record.endedAt);
  if (record.openedAt === null) return `结束于 ${end}`;
  const start = timeFormat.format(record.openedAt);
  const openingDate = dateFormat.format(record.openedAt);
  return openingDate === dateFormat.format(record.endedAt)
    ? `${start} – ${end}`
    : `${openingDate} ${start} – ${end}`;
}

function confirmRemoval(record: FocusRecord, event: MouseEvent) {
  if (confirmation) return;
  const trigger = event.currentTarget as HTMLElement;
  confirmation = dialog.warning({
    title: '删除学习记录？',
    content: `${dateFormat.format(record.endedAt)} ${timeRange(record)} · 专注 ${formatStudyTime(record.elapsedMs)}`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (deleting) return false;
      deleting = true;
      try {
        await removeRecord(record.id);
        return true;
      } catch {
        message.error('删除失败，请重试。');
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
onBeforeUnmount(() => confirmation?.destroy());
onUnmounted(() => window.clearInterval(dayRefresh));
</script>

<template>
  <PageHeading class="time-records-heading" title="时间记录">
    <div class="focus-heading-actions">
      <NButton v-if="macAvailable" @click="toggleMacConnection">
        <template #icon><Monitor :size="17" /></template>
        {{
          macStatus === 'connected'
            ? '断开 Mac 计时'
            : macStatus === 'connecting' || macStatus === 'pairing'
              ? '取消连接'
              : '连接 Mac 计时'
        }}
      </NButton>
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
  <p v-if="macStatus === 'pairing'" class="muted" role="status">请在 Mac 菜单栏允许连接。</p>
  <p v-else-if="macStatus === 'connecting'" class="muted" role="status">正在连接 Mac 菜单栏…</p>
  <p v-else-if="macStatus === 'error'" class="muted" role="status">
    未能连接 Mac 计时。请打开最新版面经台快捷入口，允许浏览器访问本机网络后重试。
  </p>
  <div class="focus-overview">
    <FocusTimerCard :tasks="tasks" :tasks-unavailable="tasksLoading || taskReadFailed">
      <p v-if="tasksLoading || taskReadFailed" class="muted" role="status">
        {{ tasksLoading ? '正在读取任务…' : '暂时无法读取任务清单。' }}
        <NButton v-if="taskReadFailed" size="tiny" @click="reloadTasks">重试读取</NButton>
      </p>
    </FocusTimerCard>
    <section class="summary-card" aria-labelledby="focus-today-heading">
      <h2 id="focus-today-heading">今日专注</h2>
      <p v-if="loadingRecords || readFailed" class="muted" role="status">
        {{ loadingRecords ? '正在读取学习记录…' : '暂时无法计算今日统计。' }}
      </p>
      <dl v-else class="focus-metrics">
        <div>
          <dt>专注时长</dt>
          <dd>
            <strong>{{ today.timeValue }}</strong> {{ today.timeUnit }}
            <span v-if="today.extraSeconds" class="extra-seconds">{{ today.extraSeconds }} 秒</span>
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
        <li v-for="grade in tomatoGrades" :key="grade">
          <TomatoGlyph :grade="grade" :half="today.counts[grade] === 0.5" />
          <span>{{ tomatoLabels[grade] }}</span>
          <strong>{{ today.counts[grade] }} 枚</strong>
        </li>
      </ul>
    </section>
  </div>

  <section class="records-card" aria-labelledby="focus-record-heading">
    <h2 id="focus-record-heading" ref="recordsHeading" tabindex="-1">最近记录</h2>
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
          <tr v-for="{ record, rows } in visibleRecords" :key="record.id">
            <td>
              <span class="history-date">{{ dateFormat.format(record.endedAt) }}</span>
              <span class="record-detail">{{ timeRange(record) }}</span>
            </td>
            <td>
              <span>{{ formatStudyTime(record.elapsedMs) }}</span>
              <span class="record-detail">
                {{ focusModeLabels[record.mode] }} ·
                {{ record.status === 'completed' ? '已完成' : '提前结束' }}
              </span>
              <span v-if="record.parentTask" class="record-detail" :title="record.parentTask.title">
                父任务 · {{ record.parentTask.title }}
              </span>
              <span v-if="record.task" class="record-detail" :title="record.task.title">
                任务 · {{ record.task.title }}
              </span>
              <span v-for="row in rows" :key="row.task.id" class="record-detail">
                {{ row.task.title }} · {{ row.duration }}
              </span>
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
                :aria-label="`删除 ${dateFormat.format(record.endedAt)} ${timeRange(record)} 的学习记录`"
                @click="confirmRemoval(record, $event)"
              >
                删除
              </NButton>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="limit < records.length" class="more-records">
        <NButton @click="limit += pageLength">加载更多</NButton>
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
.focus-overview {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 16px;
}
.summary-card,
.records-card {
  min-width: 0;
  padding: clamp(16px, 2.2vw, 26px);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}
.summary-card h2,
.records-card h2 {
  margin: 0;
  color: var(--heading);
  font-size: 18px;
  font-weight: 650;
}
.focus-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin: 22px 0 16px;
  padding: 6px 0;
}
.focus-metrics > div {
  padding: 0 10px;
  text-align: center;
}
.focus-metrics > div + div {
  border-inline-start: 1px solid var(--line);
}
.focus-metrics dt {
  color: var(--muted);
  font-size: 13px;
}
.focus-metrics dd {
  margin: 8px 0 0;
  color: var(--heading);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.focus-metrics strong {
  font-size: clamp(28px, 3.2vw, 44px);
  line-height: 1;
}
.extra-seconds {
  display: block;
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
}
.today-tomatoes {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.today-tomatoes li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  border-top: 1px solid var(--line);
}
.today-tomatoes strong {
  font-weight: 550;
  font-variant-numeric: tabular-nums;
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
.history-message,
.more-records {
  margin: 0;
  padding: 20px 0 4px;
  text-align: center;
}
.history-message p {
  margin-top: 0;
}
@media (max-width: 1040px) {
  .focus-overview {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 760px) {
  .focus-history {
    font-size: 12px;
  }
  .history-time-col {
    width: 36%;
  }
  .history-duration-col {
    width: 26%;
  }
  .history-action-col {
    width: 56px;
  }
  .focus-history th,
  .focus-history td {
    padding: 8px 5px;
  }
  .history-delete {
    min-height: 44px;
  }
  .record-tomato .tomato-glyph {
    font-size: 16px;
  }
}
</style>

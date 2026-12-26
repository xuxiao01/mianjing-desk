<script setup lang="ts">
import { computed, ref, onBeforeUnmount, watch } from 'vue';
import { NButton, useMessage } from 'naive-ui';
import { Sparkles, ChevronDown, Undo2 } from 'lucide-vue-next';
import { request } from '@/shared/api/http';
import { identity } from '@/modules/auth/session';
import { focusAccountApi, type FocusDevice } from './focusAccount';
import { distributeRemainingShares } from './focusAllocation';
import type { useFocusTimer } from './useFocusTimer';

const { timer } = defineProps<{ timer: ReturnType<typeof useFocusTimer> }>();
const emit = defineEmits<{ busy: [value: boolean] }>();
const {
  reviewRecord,
  reviewRange,
  reviewOpen,
  allocationDraft,
  reviewLocked,
  canAdjustShares,
  fixedShares,
  session,
} = timer;
type Project = { ref: string; label: string; weights: Record<string, number> };
type Analysis = {
  projects: Project[];
  used: string[];
  fallback: boolean;
  legacy: boolean;
  draftVersion: string;
  direct: number;
  interactions: number;
  inferred: number;
  shared: number;
  total: number;
};
const message = useMessage();
const rows = computed(() => reviewRecord.value?.allocations ?? []);
const context = computed(() =>
  JSON.stringify([
    identity.value?.user?.id,
    reviewOpen.value,
    reviewRecord.value?.id,
    reviewRange.value,
    rows.value.map((r) => r.id),
  ]),
);
const shares = computed(() =>
  rows.value.map(({ id, percent }, i) => ({ id, percent, locked: fixedShares.value.has(i) })),
);
const result = ref<Analysis>();
const failure = ref('');
const unchanged = ref(false);
const backup = ref<{ values: number[]; fixed: string[] }>();
const devices = ref<FocusDevice[]>([]);
const device = ref('');
const status = ref(''),
  details = ref(false),
  editing = ref(false),
  setup = ref(false);
const from = ref(''),
  to = ref('');
const settingsUrl = import.meta.env.BASE_URL + 'preferences';
const base = '/mianjing/focus-attributions';
let running: { job?: string; abort: AbortController } | undefined;
const fields = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 16);
const display = (t: number) => fields(t).slice(5).replace('T', ' ');
function edit() {
  if (running) cancel();
  const range = reviewRange.value;
  if (!range) return;
  from.value = fields(range.fromMs);
  to.value = fields(range.toMs);
  editing.value = true;
}
function commitTime() {
  if (!editing.value) return true;
  const start = Date.parse(from.value + '+08:00');
  const end = timer.durationDraft.value
    ? Date.parse(to.value + '+08:00')
    : start + (reviewRecord.value?.elapsedMs ?? 0);
  const pending = session.value.pending;
  if (
    !pending?.openedAt ||
    !Number.isFinite(end - start) ||
    end - start < 60000 ||
    start < pending.openedAt - 86400000 ||
    end > pending.endedAt + 86400000
  ) {
    message.warning('请检查起止时间，校正范围限原时段前后一天');
    return false;
  }
  const current = reviewRange.value;
  if (current && (fields(current.fromMs) !== from.value || fields(current.toMs) !== to.value))
    timer.setRange(start, end);
  editing.value = false;
  return true;
}
function cancel() {
  const old = running;
  running = undefined;
  status.value = '';
  old?.abort.abort();
  if (old?.job) void request(base + '/' + old.job, { method: 'DELETE' }).catch(() => {});
}
watch(
  context,
  () => {
    cancel();
    failure.value = '';
    result.value = undefined;
    backup.value = undefined;
    details.value = false;
    editing.value = false;
    setup.value = false;
    devices.value = [];
  },
  { flush: 'sync' },
);
watch(
  () => JSON.stringify(shares.value),
  () => {
    failure.value = '';
    unchanged.value = false;
    if (running) {
      cancel();
      failure.value = '分配已变更，本次分析已取消';
    }
  },
  { flush: 'sync' },
);
watch(
  () => !!status.value,
  (b) => emit('busy', b),
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  cancel();
  emit('busy', false);
});
function apply(data: Analysis) {
  const weights = rows.value.map(({ id }) =>
    Math.round(data.projects.reduce((s, p) => s + (p.weights[id] ?? 0), 0)),
  );
  if (!weights.some((v, i) => v > 0 && !fixedShares.value.has(i))) {
    failure.value = '未锁定任务缺少线索';
    return false;
  }
  timer.applyShares(
    distributeRemainingShares(
      rows.value.map((r) => r.percent),
      fixedShares.value,
      weights,
    ),
  );
  return true;
}
function undo() {
  if (!backup.value) return;
  timer.applyShares(backup.value.values, backup.value.fixed);
  result.value = undefined;
  backup.value = undefined;
  details.value = false;
}
const errors: Record<string, string> = {
  model_timeout: '模型响应超时，请重试或切换模型',
  connection_error: '无法连接模型服务，请检查网络和服务地址',
  provider_error: '模型服务拒绝请求，请检查密钥、模型权限或额度',
  incompatible: 'Mac 未能安全读取本轮对话，请检查日志格式及大小',
  empty: '本轮没有可匹配的对话',
  failed: '模型未能完成分析，请检查配置或稍后重试',
};
async function analyze() {
  if (running) {
    cancel();
    return;
  }
  if (!canAdjustShares.value || !reviewRecord.value || !reviewRange.value || !allocationDraft.value)
    return;
  if (!commitTime()) return;
  const task: { job?: string; abort: AbortController } = { abort: new AbortController() };
  const signal = task.abort.signal;
  running = task;
  failure.value = '';
  status.value = '检查配置…';
  setup.value = false;
  editing.value = false;
  try {
    const [list, models] = await Promise.all([
      focusAccountApi.devices(signal),
      request<{ enabled: boolean; approved: boolean }[]>('/mianjing/ai/configs', { signal }),
    ]);
    if (signal.aborted) return;
    devices.value = list.filter((d) => d.attribution);
    if (!models.some((m) => m.enabled && m.approved) || !devices.value.length) {
      setup.value = true;
      message.info(
        !models.some((m) => m.enabled && m.approved)
          ? '请先在设置中启用模型'
          : '请在 Mac 菜单栏授权 Codex 归因',
      );
      return;
    }
    if (devices.value.length === 1) device.value = devices.value[0].id;
    if (!devices.value.some((d) => d.id === device.value)) {
      message.info('请选择读取对话的 Mac');
      return;
    }
    if (devices.value.find((d) => d.id === device.value)?.workspace?.state === 'paused') {
      setup.value = true;
      message.info('本机索引已暂停，请在设置中恢复后再分析');
      return;
    }
    const draftVersion = crypto.randomUUID();
    const { fromMs, toMs } = reviewRange.value;
    const added = allocationDraft.value.addedTaskIds;
    const body = {
      draftVersion,
      requestId: crypto.randomUUID(),
      roundId: reviewRecord.value.id,
      deviceId: device.value,
      revision: timer.revision(),
      fromMs,
      toMs,
      elapsedMs: reviewRecord.value.elapsedMs,
      shares: shares.value,
      additionalTaskIds: added?.length ? added : undefined,
    };
    status.value = '等待 Mac…';
    const { jobId } = await request<{ jobId: string }>(base, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    task.job = jobId;
    if (signal.aborted) {
      void request(base + '/' + jobId, { method: 'DELETE' }).catch(() => {});
      return;
    }
    const deadline = Date.now() + 440000;
    while (Date.now() < deadline) {
      const reply = await request<{ status: string; result: Analysis | null }>(base + '/' + jobId, {
        signal,
      });
      if (signal.aborted) return;
      if (reply.status === 'done') {
        const data = reply.result;
        if (!data || data.draftVersion !== draftVersion || !canAdjustShares.value)
          throw new Error('本轮分配状态已变化');
        const old = {
          values: rows.value.map((r) => r.percent),
          fixed: [...allocationDraft.value.fixedTaskIds],
        };
        running = undefined;
        if (apply(data)) {
          unchanged.value = rows.value.every((r, i) => r.percent === old.values[i]);
          backup.value = old;
          result.value = data;
          details.value = false;
        }
        return;
      }
      if (errors[reply.status]) throw new Error(errors[reply.status]);
      status.value =
        reply.status === 'waiting'
          ? '等待 Mac…'
          : reply.status === 'preparing'
            ? '正在准备本轮索引…'
            : reply.status === 'reading'
              ? '正在提取相关对话…'
              : 'AI 正在分析时间分配…';
      await new Promise((resolve) => setTimeout(resolve, 750));
      if (signal.aborted) return;
    }
    throw new Error('分析超时');
  } catch (e) {
    if (!signal.aborted) failure.value = e instanceof Error ? e.message : '分析失败';
  } finally {
    if (running === task) cancel();
    else if (!running) status.value = '';
  }
}
defineExpose({ analyze, cancel, commitTime });
const changing = ref(false);
async function correct(p: Project, event: Event) {
  const taskId = (event.target as HTMLSelectElement).value;
  (event.target as HTMLSelectElement).value = '-';
  const current = result.value;
  const before = JSON.stringify(shares.value);
  changing.value = true;
  try {
    await request('/mianjing/focus-project-links/' + p.ref, {
      method: taskId ? 'PUT' : 'DELETE',
      body: taskId ? JSON.stringify({ taskId }) : undefined,
    });
    if (current !== result.value) return;
    if (taskId && before === JSON.stringify(shares.value) && current && !reviewLocked.value) {
      p.weights = { [taskId]: Object.values(p.weights).reduce((a, b) => a + b, 0) };
      apply(current);
    }
    message.success(taskId ? '已记住项目对应关系' : '已清除对应关系，下次自动识别');
  } catch {
    message.error('修改失败，请重试');
  } finally {
    changing.value = false;
  }
}
const minutes = (ms: number) => Math.round(ms / 60000) + ' 分钟';
</script>
<template>
  <div v-if="reviewRange" class="analysis">
    <div class="line">
      <button type="button" :disabled="reviewLocked" @click="editing ? (editing = false) : edit()">
        {{ display(reviewRange.fromMs) }} –
        {{
          fields(reviewRange.fromMs).slice(0, 10) === fields(reviewRange.toMs).slice(0, 10)
            ? fields(reviewRange.toMs).slice(11)
            : display(reviewRange.toMs)
        }}
        <ChevronDown :size="14" />
      </button>
      <select v-if="devices.length > 1" v-model="device" :disabled="!!status" aria-label="选择 Mac">
        <option value="">选择 Mac</option>
        <option v-for="d in devices" :key="d.id" :value="d.id">Mac · {{ d.id.slice(0, 6) }}</option>
      </select>
      <span v-if="status" role="status">{{ status }}</span>
      <a v-else-if="setup" :href="settingsUrl" target="_blank" rel="noopener">查看设置 ↗</a>
      <template v-else-if="result">
        <span v-if="unchanged" role="status">AI 建议与当前比例一致</span>
        <button type="button" class="accent" @click="details = !details">
          <Sparkles :size="14" /> {{ details ? '收起依据' : '查看分析依据' }}</button
        ><button type="button" :disabled="reviewLocked || changing" @click="undo">
          <Undo2 :size="14" /> 撤销
        </button></template
      >
    </div>
    <div v-if="failure && !editing" class="line failure" role="alert">
      <span>{{ failure }}。本次未调整比例。</span>
      <button v-if="canAdjustShares" type="button" @click="analyze">重新分析</button>
    </div>
    <div v-if="editing" class="line">
      <label>开始 <input v-model="from" type="datetime-local" /></label>
      <label v-if="timer.durationDraft.value"
        >结束 <input v-model="to" type="datetime-local"
      /></label>
      <span>北京时间</span
      ><NButton size="small" :disabled="reviewLocked" @click="commitTime">应用时间</NButton>
    </div>
    <div v-if="result && details" class="evidence">
      <div>
        交互线索 {{ minutes(result.direct) }} · 上下文推断 {{ minutes(result.inferred) }} ·
        按比例分摊 {{ minutes(result.shared) }}
      </div>
      <div class="muted">
        {{ result.interactions }} 次匹配 · 线索覆盖
        {{ Math.round((result.direct / result.total) * 100) }}% · {{ result.used.join('、') }}
        {{ result.fallback ? '· 已切换备用配置' : '' }}
        {{ result.legacy ? '· 旧会话缺少暂停明细' : '' }}
      </div>
      <div v-for="p in result.projects" :key="p.ref" class="line">
        <span
          >{{ p.label || '未命名项目' }} →
          {{
            rows
              .filter((r) => p.weights[r.id])
              .map((r) => r.title)
              .join('、')
          }}</span
        >
        <select
          :disabled="changing || reviewLocked || !!status"
          aria-label="纠正项目对应关系"
          :value="'-'"
          @change="correct(p, $event)"
        >
          <option value="-" disabled>纠正并记住</option>
          <option v-for="r in rows" :key="r.id" :value="r.id">{{ r.title }}</option>
          <option value="">取消记忆</option>
        </select>
      </div>
    </div>
  </div>
</template>
<style scoped>
.analysis {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 10px;
}
.line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 5px 0;
}
.line > :first-child {
  margin-right: auto;
}
.failure {
  color: #91510a;
  background: #fff8e9;
  padding: 8px 12px;
  border-radius: 8px;
  overflow-wrap: anywhere;
}
.failure button {
  font-weight: 600;
}
button {
  background: none;
  border: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  padding: 0;
  color: inherit;
}
button:hover,
.accent {
  color: #127665;
}
.evidence {
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface-2);
  line-height: 1.9;
  overflow-wrap: anywhere;
}
select,
input {
  color: inherit;
  max-width: 100%;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 6px;
  padding: 5px;
}
</style>

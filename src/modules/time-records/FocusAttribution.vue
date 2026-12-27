<script setup lang="ts">
import { computed, ref, onBeforeUnmount, watch } from 'vue';
import { NButton, useMessage } from 'naive-ui';
import { CircleCheck, ChevronDown, ChevronRight, Undo2 } from 'lucide-vue-next';
import {
  analysisJob,
  jobVersion,
  terminalStatus,
  type AnalysisSummary,
  type AnalysisProgress,
} from './focusAnalysis';
import { request } from '@/shared/api/http';
import { rememberSources, setMapping } from './focusMappings';
import { identity } from '@/modules/auth/session';
import { focusAccountApi, type FocusDevice } from './focusAccount';
import { distributeRemainingShares } from './focusAllocation';
import {
  currentRows,
  suggest,
  behavior,
  type Suggestion,
  type EvidenceSegment,
} from './focusIntent';
import type { FocusRecord, FocusAllocationDraft } from './focusModel';
import type { useFocusTimer } from './useFocusTimer';

const { timer, active = true } = defineProps<{
  timer: ReturnType<typeof useFocusTimer>;
  active?: boolean;
}>();

const {
  reviewRecord,
  reviewRange,
  reviewOpen,
  allocationDraft,
  reviewLocked,

  fixedShares,
  session,
} = timer;
type Project = { ref: string; label: string; weights: Record<string, number> };
type Analysis = Partial<Suggestion> & {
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
const rows = computed(() => currentRows(reviewRecord.value));
const canAnalyze = computed(
  () => !reviewLocked.value && shares.value.some((s) => !s.locked && s.percent > 0),
);
const context = computed(() =>
  JSON.stringify([
    identity.value?.user?.id,
    reviewOpen.value,
    reviewRecord.value?.id,
    reviewRange.value,
    reviewRecord.value?.elapsedMs,
    rows.value.map((r) => r.id),
  ]),
);
const shares = computed(() =>
  rows.value.map(({ id, percent }, i) => ({ id, percent, locked: fixedShares.value.has(i) })),
);
const result = ref<Analysis>();
const failure = ref('');
const unchanged = ref(false);
const backup = ref<{
  values: number[];
  fixed: string[];
  pending?: FocusRecord;
  draft?: FocusAllocationDraft;
}>();
const preview = ref(false);
const manuallyEdited = ref(false);
const changing = ref(false);
const remember = ref(true);
const mappingLabels = {
  thread: '会话例外',
  project: '项目默认',
  note: '任务说明',
  purpose: '工作目的',
  manual: '本次纠正',
};
let replacing = false;
const missing = computed(() =>
  (result.value?.candidates ?? []).filter(
    (t) =>
      !rows.value.some((r) => r.id === t.id) &&
      result.value?.segments?.some((s) => s.task === t.id),
  ),
);
const proposal = computed(() =>
  session?.value.pending && result.value?.segments
    ? suggest(session.value.pending, allocationDraft.value, result.value.segments, missing.value)
    : undefined,
);
function replace(pending: FocusRecord, draft?: FocusAllocationDraft) {
  replacing = true;
  try {
    timer.replaceReview(pending, draft);
  } finally {
    replacing = false;
  }
}
function accept(includeMissing = false) {
  const pending = session.value.pending;
  if (!pending || !result.value?.segments || reviewLocked.value) return;
  const next = suggest(
    pending,
    allocationDraft.value,
    result.value.segments,
    includeMissing ? missing.value : [],
  );
  if (!next) {
    failure.value = '未锁定任务缺少线索';
    return;
  }
  backup.value = {
    values: rows.value.map((r) => r.percent),
    fixed: [...(allocationDraft.value?.fixedTaskIds ?? [])],
    pending,
    draft: allocationDraft.value,
  };
  unchanged.value =
    next.rows.length === rows.value.length &&
    next.rows.every((r, i) => r.percent === rows.value[i].percent);
  replace(next.pending, next.draft);
  preview.value = false;
  failure.value = '';
}
async function correctSegment(segment: EvidenceSegment, event: Event) {
  const select = event.target as HTMLSelectElement;
  const taskId = select.value;
  const active = result.value;
  const roundId = reviewRecord.value?.id;
  if (!taskId || reviewLocked.value || changing.value || !active?.segments || !roundId) return;
  const persist = remember.value;
  if (persist) {
    changing.value = true;
    try {
      await setMapping('thread', segment.thread, taskId, { roundId, receipt: segment.receipt });
      if (active !== result.value) return;
      message.success('已记住会话用途，下次分析生效');
    } catch (e) {
      select.value = segment.task ?? '';
      message.error(e instanceof Error ? e.message : '未能保存会话用途');
      return;
    } finally {
      changing.value = false;
    }
  }
  // Keep deliberate changes of purpose and one-off edits intact.
  const related = persist
    ? active.segments.filter(
        (s) =>
          s === segment ||
          (s.thread === segment.thread && s.task === segment.task && s.mapping !== 'manual'),
      )
    : [segment];
  for (const s of related) {
    s.task = taskId;
    s.mapping = persist ? 'thread' : 'manual';
  }
  const pending = session.value.pending,
    draft = allocationDraft.value;
  if (pending && draft?.corrections?.some((c) => c.thread === segment.thread)) {
    replace(pending, {
      ...draft,
      corrections: draft.corrections.filter((c) => c.thread !== segment.thread),
    });
  }
  if (!preview.value) accept();
}
function taskName(id: string | null) {
  return (
    [...rows.value, ...(result.value?.candidates ?? [])].find((r) => r.id === id)?.title ?? '未匹配'
  );
}
function basis(id: string) {
  const group = result.value?.segments?.filter((s) => s.task === id) ?? [];
  const main = group.slice().sort((a, b) => b.ms - a.ms)[0];
  return (
    minutes(group.reduce((n, s) => n + s.ms, 0)) +
    ' · ' +
    (behavior[main?.kind] ?? '对话') +
    ' · ' +
    group.reduce((n, s) => n + s.count, 0) +
    ' 次交互'
  );
}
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
type Task = {
  started?: number;
  job?: string;
  abort: AbortController;
  stop?: boolean;
  changed?: boolean;
};
type Reply = AnalysisSummary & {
  result: Analysis | null;
  progress?: AnalysisProgress;
  canRetry?: boolean;
  fromMs?: number;
  toMs?: number;
  elapsedMs?: number;
  selected?: string[];
};
const progress = ref<AnalysisProgress>();
const clock = ref(Date.now());
const timeLeft = computed(() => {
  const seconds = Math.max(0, Math.ceil(((progress.value?.deadline ?? 0) - clock.value) / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
});
watch(status, (value, _, cleanup) => {
  if (!value) return;
  clock.value = Date.now();
  const interval = setInterval(() => {
    clock.value = Date.now();
  }, 1000);
  cleanup(() => clearInterval(interval));
});
const retryJob = ref<Reply>();
const partial = ref(false);
let running: Task | undefined;
let viewed = '';
let expiration: ReturnType<typeof setTimeout> | undefined;
function clearResult() {
  manuallyEdited.value = false;
  clearTimeout(expiration);
  preview.value = false;
  result.value = undefined;
  retryJob.value = undefined;
  backup.value = undefined;
  partial.value = false;
  progress.value = undefined;
  details.value = false;
  unchanged.value = false;
}
const fields = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 16);
const display = (t: number) => fields(t).slice(5).replace('T', ' ');
function edit() {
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
function detach() {
  const task = running;
  running = undefined;
  task?.abort.abort();
  status.value = '';
}
function cancel() {
  const old = running;
  if (!old) return;
  old.stop = true;
  detach();
  if (old.job) {
    if (analysisJob.value?.jobId === old.job) analysisJob.value = null;
    viewed = old.job + '/*';
    void request(base + '/' + old.job, { method: 'DELETE' }).catch(() => {
      failure.value = '未能停止分析，请稍后查看进度';
    });
  }
}
watch(
  context,
  (_, before) => {
    if (replacing) return;
    const prior = before ? JSON.parse(before) : [];
    if (
      reviewOpen.value &&
      prior[1] &&
      prior[0] === identity.value?.user?.id &&
      prior[2] === reviewRecord.value?.id &&
      running
    )
      cancel();
    else detach();
    clearResult();
    viewed = '';
    failure.value = '';
    editing.value = false;
    setup.value = false;
    devices.value = [];
  },
  { flush: 'sync' },
);
watch(() => JSON.stringify(shares.value), markEdited, { flush: 'sync' });
onBeforeUnmount(() => {
  detach();
  clearTimeout(expiration);
});
function acceptLegacy(data: Analysis) {
  if (reviewLocked.value) return;
  const values = rows.value.map((r) => r.percent);
  const fixed = [...(allocationDraft.value?.fixedTaskIds ?? [])];
  if (!apply(data)) return;
  unchanged.value = rows.value.every((r, i) => r.percent === values[i]);
  backup.value = { values, fixed };
  preview.value = false;
  failure.value = '';
}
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
  if (backup.value.pending) replace(backup.value.pending, backup.value.draft);
  else timer.applyShares(backup.value.values, backup.value.fixed);
  preview.value = true;
  manuallyEdited.value = false;
  unchanged.value = false;
  failure.value = '';

  backup.value = undefined;
  details.value = false;
}
const errors: Record<string, string> = {
  offline: 'Mac 未接单，请检查设备是否在线',
  index_timeout: '本机索引准备超时',
  upload_incomplete: '上传未完成，部分对话未收到',
  missing: '部分对话已变化或缺失，已跳过',
  interrupted: '分析中断',
  invalid_response: '无法解析模型返回的结果',
  invalid_key: '模型服务拒绝了密钥',
  rate_limit: '模型服务限流或额度不足',
  quota: '模型服务余额不足',
  oversized: '单组对话超出分析限制',
  call_limit: '已达到本轮调用次数上限',
  model_timeout: '模型响应超时，请重试或切换模型',
  connection_error: '无法连接模型服务，请检查网络和服务地址',
  provider_error: '模型服务拒绝请求，请检查密钥、模型权限或额度',
  incompatible: 'Mac 未能安全读取本轮对话，请检查日志格式及大小',
  empty: '本轮没有可匹配的对话',
  failed: '模型未能完成分析，请检查配置或稍后重试',
};
async function analyze() {
  if (changing.value) return;
  if (running) {
    cancel();
    return;
  }
  if (!canAnalyze.value || !reviewRecord.value || !reviewRange.value) return;
  if (!commitTime() || !reviewRecord.value || !reviewRange.value) return;
  const task: Task = { started: performance.now(), abort: new AbortController() };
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
    const added = allocationDraft.value?.addedTaskIds;
    const body = {
      version: 2,
      background: true,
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
    if (task.stop) {
      await request(base + '/' + jobId, { method: 'DELETE' });
      return;
    }
    if (signal.aborted) return;
    clearResult();
    await follow(task, jobId, draftVersion);
  } catch (e) {
    if (!signal.aborted) failure.value = e instanceof Error ? e.message : '分析失败';
  } finally {
    if (running === task) detach();
  }
}
function matches(reply: Reply) {
  return (
    (!reply.roundId || reply.roundId === reviewRecord.value?.id) &&
    (reply.fromMs === undefined ||
      (reply.fromMs === reviewRange.value?.fromMs &&
        reply.toMs === reviewRange.value?.toMs &&
        reply.elapsedMs === reviewRecord.value?.elapsedMs)) &&
    (!reply.selected ||
      JSON.stringify(reply.selected) === JSON.stringify(rows.value.map((r) => r.id)))
  );
}
async function follow(task: Task, id: string, draftVersion?: string) {
  const signal = task.abort.signal;
  while (!signal.aborted) {
    let reply: Reply;
    try {
      reply = await request<Reply>(base + '/' + id, { signal });
    } catch (error) {
      if (!signal.aborted && error instanceof Error && 'status' in error && error.status === 0) {
        status.value = '网络中断，正在恢复进度…';
        task.changed = true;
        await new Promise((resolve) => setTimeout(resolve, 3000));
        continue;
      }
      throw error;
    }
    if (signal.aborted || running !== task) return;
    if (reply.jobId && terminalStatus(reply.status)) viewed = jobVersion(reply);
    if (!matches(reply)) {
      if (!terminalStatus(reply.status)) cancel();
      throw new Error('本轮时段或任务已变化，请重新分析');
    }
    // Make the server's job available on immediate reopen, before the session poll.
    if (reply.jobId && reply.roundId && reply.expiresAt && reply.run) {
      const { jobId, roundId, expiresAt, run, status: jobStatus } = reply;
      const cached = analysisJob.value;
      if (
        cached?.jobId !== jobId ||
        cached.run !== run ||
        cached.status !== jobStatus ||
        cached.expiresAt !== expiresAt
      )
        analysisJob.value = { jobId, roundId, expiresAt, run, status: jobStatus };
    }
    if (terminalStatus(reply.status)) {
      // Reopening an existing job is not an end-to-end timing sample.
      if (task.started !== undefined) {
        console.info('focus-analysis', {
          job: id,
          status: reply.status,
          totalMs: Math.round(performance.now() - task.started),
        });
      }
      clearResult();
      progress.value = reply.progress;
      retryJob.value = reply.canRetry ? reply : undefined;
      partial.value = reply.status === 'partial';
      if (reply.expiresAt) {
        expiration = setTimeout(
          () => {
            clearResult();
            failure.value = '分析结果已过期，请重新分析';
          },
          Math.max(0, reply.expiresAt - Date.now()),
        );
      }
      const data = reply.result;
      if (!data) throw new Error(errors[reply.progress?.reason ?? ''] ?? errors.failed);
      const auto =
        !!draftVersion &&
        data.draftVersion === draftVersion &&
        !task.changed &&
        reply.status === 'done' &&
        canAnalyze.value &&
        !document.hidden;
      result.value = data;
      manuallyEdited.value = !!task.changed;
      preview.value = true;
      if (data.segments) {
        const owner = identity.value?.user?.id;
        if (owner && reviewRecord.value)
          rememberSources(owner, reviewRecord.value.id, data.segments);
        if (auto && data.auto) accept();
      } else {
        // Older jobs have project weights only. They still need a deliberate
        // apply action if the draft changed while the model was running.
        if (auto) acceptLegacy(data);
      }
      return;
    }
    progress.value = reply.progress;
    if (errors[reply.status]) throw new Error(errors[reply.status]);
    if (!['waiting', 'preparing', 'reading', 'processing'].includes(reply.status))
      throw new Error('分析状态未知');
    status.value =
      reply.status === 'waiting'
        ? '等待 Mac 接单…'
        : reply.status === 'preparing'
          ? '正在准备本轮索引…'
          : reply.status === 'reading'
            ? '正在读取并上传相关对话…'
            : 'AI 正在分析';
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
async function resume(job: AnalysisSummary, retry = false) {
  if (running || !reviewOpen.value || job.roundId !== reviewRecord.value?.id) return;
  const task: Task = {
    started: retry ? performance.now() : undefined,
    job: job.jobId,
    abort: new AbortController(),
  };
  running = task;
  failure.value = '';
  status.value = retry ? '正在补算…' : '正在恢复分析…';
  try {
    if (retry) {
      await request(base + '/' + job.jobId + '/retry', {
        method: 'POST',
        body: JSON.stringify({ run: job.run, requestId: crypto.randomUUID() }),
      });
    }
    await follow(task, job.jobId);
  } catch (e) {
    if (!task.abort.signal.aborted)
      failure.value = e instanceof Error ? e.message : '读取分析进度失败';
  } finally {
    if (running === task) detach();
  }
}
watch(
  [context, analysisJob],
  () => {
    const job = analysisJob.value;
    if (
      !job ||
      replacing ||
      running ||
      job.expiresAt <= Date.now() ||
      viewed === jobVersion(job) ||
      viewed === job.jobId + '/*'
    )
      return;
    void resume(job);
  },
  { immediate: true },
);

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
const minutes = (ms: number) =>
  ms > 0 && ms < 30000 ? '不足 1 分钟' : Math.round(ms / 60000) + ' 分钟';
const breakdown = computed(() => {
  const groups = new Map<
    string | null,
    { ms: number; labels: Set<string>; study: number; commands: number; recovered: number }
  >();
  for (const s of result.value?.segments ?? []) {
    const g = groups.get(s.task) ?? {
      ms: 0,
      labels: new Set<string>(),
      study: 0,
      commands: 0,
      recovered: 0,
    };
    g.ms += s.ms;
    g.labels.add(s.label || '未命名项目');
    g.study += s.studyMs ?? 0;
    g.commands += s.instructions ?? 0;
    g.recovered += s.recovered ?? 0;
    groups.set(s.task, g);
  }
  return Array.from(groups, ([id, g]) => ({ id, ...g })).sort((a, b) => b.ms - a.ms);
});
const matched = computed(() => breakdown.value.reduce((n, g) => n + (g.id ? g.ms : 0), 0));
const conflicts = computed(() => breakdown.value.filter((g) => g.id && g.labels.size > 1));
const summary = computed(() => {
  if (status.value || failure.value || !matched.value || !result.value?.segments) return '';
  const groups = breakdown.value.filter((g) => g.id && g.ms > 0);
  const top = groups.slice(0, groups.length > 2 ? 2 : 1);
  const names = top.map((g) => '「' + taskName(g.id) + '」').join('和');
  const percent = Math.round((top.reduce((sum, g) => sum + g.ms, 0) * 100) / matched.value);
  const kinds = new Map<string, number>();
  for (const segment of result.value.segments) {
    if (
      top.some((g) => g.id === segment.task) &&
      behavior[segment.kind] &&
      segment.kind !== 'unknown'
    )
      kinds.set(segment.kind, (kinds.get(segment.kind) ?? 0) + segment.ms);
  }
  const main = [...kinds].sort((a, b) => b[1] - a[1])[0];
  return (
    names +
    '占已匹配时间的 ' +
    percent +
    '%' +
    (main ? '，以' + behavior[main[0]] + '为主' : '') +
    '。'
  );
});
function markEdited() {
  if (running && !replacing) running.changed = true;
}
function enter() {
  // Returning to the tab must never cancel a job or retry a paid request.
  if (
    running ||
    changing.value ||
    result.value ||
    failure.value ||
    setup.value ||
    devices.value.length > 1
  )
    return;
  return analyze();
}
const hasResult = computed(() => !!result.value);
defineExpose({
  enter,
  markEdited,
  analyze,
  cancel,
  commitTime,
  status,
  changing,
  canAnalyze,
  hasResult,
  summary,
  failure,
});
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
      <select
        v-if="active && devices.length > 1"
        v-model="device"
        :disabled="!!status"
        aria-label="选择 Mac"
      >
        <option value="">选择 Mac</option>
        <option v-for="d in devices" :key="d.id" :value="d.id">Mac · {{ d.id.slice(0, 6) }}</option>
      </select>
    </div>
    <div v-if="editing" class="line">
      <label>开始 <input v-model="from" type="datetime-local" /></label>
      <label v-if="timer.durationDraft.value"
        >结束 <input v-model="to" type="datetime-local"
      /></label>
      <span>北京时间</span
      ><NButton size="small" :disabled="reviewLocked" @click="commitTime">应用时间</NButton>
    </div>

    <template v-if="active">
      <div v-if="status" class="analysis-progress" role="status">
        <div class="line">
          <strong>{{ status }}</strong>
          <span v-if="progress?.total"
            >{{ progress.completed }}/{{ progress.total }} 批
            <template v-if="progress.deadline">· 最多剩余 {{ timeLeft }}</template></span
          >
        </div>
        <progress
          v-if="progress?.total"
          :value="progress.completed"
          :max="progress.total"
          aria-label="已完成分析批次"
        />
        <progress v-else aria-label="正在准备分析" />
        <span
          ><template v-if="progress && progress.attempts > 1"
            >单批已重试 {{ progress.attempts - 1 }} 次 · </template
          >可稍后查看，分析将在后台继续</span
        >
      </div>
      <div v-else-if="setup" class="line">
        <a :href="settingsUrl" target="_blank" rel="noopener">查看设置 ↗</a>
      </div>
      <div v-else-if="result" class="analysis-result">
        <div class="line">
          <span class="result-title" role="status"
            ><CircleCheck :size="19" aria-hidden="true" />
            <strong>{{ partial ? '部分分析完成' : '分析完成' }}</strong>
            <template v-if="result.interactions">
              · 已匹配 {{ result.interactions }} 次交互</template
            >
          </span>
          <button
            v-if="backup && !preview"
            type="button"
            :disabled="reviewLocked || changing"
            @click="undo"
          >
            <Undo2 :size="14" /> 撤销
          </button>
          <button type="button" :aria-expanded="details" @click="details = !details">
            {{ details ? '收起依据' : '查看分析依据'
            }}<component :is="details ? ChevronDown : ChevronRight" :size="14" />
          </button>
        </div>
        <div v-if="!partial" class="finished"></div>
        <span v-if="unchanged && !preview" role="status">AI 建议与当前比例一致</span>
      </div>
      <div v-else-if="!canAnalyze && !failure" role="status">请检查时长并解锁需要分配的任务。</div>
      <div v-if="!status && (partial || retryJob) && progress" class="evidence partial">
        <strong
          >{{ partial ? '部分分析完成' : '分析未完成' }} · {{ progress.completed }}/{{
            progress.total
          }}
          批</strong
        >
        <div v-if="progress.incompleteUpload">
          {{ progress.selective ? '部分对话未上传' : '上传未完成，剩余数量未知' }}
        </div>
        <div v-else-if="progress.reason === 'missing'">部分对话已变化或缺失，已跳过</div>
        <div v-for="(range, i) in progress.ranges" :key="i">
          {{ display(range.start) }} – {{ fields(range.end).slice(11) }} ·
          {{ range.error === 'model_timeout' ? '模型响应超时' : (errors[range.error] ?? '未完成') }}
          · 尝试 {{ range.attempts }} 次
        </div>
        <div v-if="retryJob" class="line">
          <span
            >{{
              progress.selective ? '仅补传未完成片段' : '旧版 Mac 会重传本轮过滤后的对话'
            }}，补算可能产生费用</span
          >
          <NButton size="small" :disabled="reviewLocked" @click="resume(retryJob, true)"
            >仅重试失败部分</NButton
          >
        </div>
      </div>
      <div v-if="failure && !editing" class="line failure" role="alert">
        <span>{{ failure }}。本次未调整比例。</span>
        <button v-if="canAnalyze" type="button" @click="analyze">重新分析</button>
      </div>
      <div v-if="preview && result && !status" class="evidence suggestion" role="status">
        <strong v-if="manuallyEdited"
          >{{ partial ? '部分分析完成' : 'AI 分析已完成' }}，已保留你的手动调整</strong
        >
        <strong v-else>{{
          missing.length ? '发现可能漏选的任务' : '以下为建议，当前比例未变'
        }}</strong>
        <div v-for="g in conflicts" :key="g.id ?? ''">
          {{ [...g.labels].join('、') }} 都计入了「{{ taskName(g.id) }}」，请核对。
        </div>
        <div v-if="!conflicts.length && result.ambiguous">
          多个目录归到了同一任务，请核对会话用途。
        </div>
        <div v-else-if="!conflicts.length && result.unverified">
          部分会话的归属不确定，可在「查看分析依据」里改选任务。
        </div>
        <div v-if="result.segments && (!manuallyEdited || partial || result.unverified)">
          已匹配 {{ minutes(matched) }} /
          {{ minutes(result.total) }}，按已匹配权重分配未锁定的时间。
        </div>
        <div v-for="task in missing" :key="task.id">{{ task.title }} · {{ basis(task.id) }}</div>
        <NButton
          v-if="!result.segments"
          size="small"
          type="primary"
          :disabled="reviewLocked"
          @click="acceptLegacy(result)"
          >应用建议</NButton
        >
        <div v-else-if="proposal" class="line proposal">
          <span>{{ proposal.rows.map((t) => t.title + ' ' + t.percent + '%').join(' · ') }}</span>
          <button
            v-if="
              missing.length &&
              session.pending &&
              result.segments &&
              suggest(session.pending, allocationDraft, result.segments, [])
            "
            type="button"
            :disabled="reviewLocked"
            @click="accept(false)"
          >
            忽略漏选并应用
          </button>
          <NButton size="small" type="primary" :disabled="reviewLocked" @click="accept(true)">{{
            missing.length ? '加入并应用' : partial ? '应用当前建议' : '应用建议'
          }}</NButton>
        </div>
        <span v-else>未锁定任务缺少线索，已保留当前分配</span>
      </div>
      <div v-if="result && details && !status" class="evidence">
        <template v-if="result.segments">
          <div><strong>各任务的估算依据</strong> · 分钟数为分摊前的权重</div>
          <div v-for="g in breakdown" :key="g.id ?? ''">
            <strong>{{ taskName(g.id) }}</strong> · {{ [...g.labels].join('、') }} ·
            {{ minutes(g.ms) }}
            <span v-if="g.study"> · 含连续阅读推算 {{ minutes(g.study) }}</span>
            <span v-if="g.commands"> · {{ g.commands }} 次短指令或确认</span>
            <span v-if="g.recovered"> · 同一会话补回 {{ g.recovered }} 条</span>
          </div>
          <div class="muted">以下为分析时的统计，AI 后台执行时长不单独累加。</div>
        </template>
        <div>
          交互线索 {{ minutes(result.direct) }} · 上下文推断 {{ minutes(result.inferred) }} ·
          <template v-if="result.segments"
            >未匹配工作 {{ minutes(result.unmatched ?? 0) }} · 无消息间隙</template
          ><template v-else>按比例分摊</template> {{ minutes(result.shared) }}
        </div>
        <div class="muted">
          {{ result.interactions }} 次匹配 · 线索覆盖
          {{ Math.round(((result.direct + result.inferred) / result.total) * 100) }}% ·
          {{ result.used.join('、') }}
          {{ result.fallback ? '· 已切换备用配置' : '' }}
          {{ result.legacy ? '· 旧会话缺少暂停明细' : '' }}
        </div>
        <template v-if="result.segments">
          <label v-if="rows.length > 1"
            ><input v-model="remember" type="checkbox" :disabled="changing" />
            记住会话用途，同步修改本会话中归到同一任务的片段（立即保存）</label
          >
          <a :href="settingsUrl + '#focus-mappings'" target="_blank" rel="noopener"
            >管理项目映射 ↗</a
          >
          <div v-for="(seg, i) in result.segments" :key="i" class="line segment">
            <span
              >{{ display(seg.at).slice(6) }}–{{ display(seg.end).slice(6) }} · {{ seg.label }} ·
              会话 {{ seg.thread.slice(0, 6) }} · 以{{ behavior[seg.kind] }}为主 ·
              {{ seg.count }} 次 · {{ minutes(seg.ms)
              }}{{ seg.mapping ? ' · ' + mappingLabels[seg.mapping] : '' }}</span
            >
            <select
              v-if="rows.length > 1"
              aria-label="纠正本段任务"
              :disabled="changing || reviewLocked || !!status"
              :value="seg.task ?? ''"
              @change="correctSegment(seg, $event)"
            >
              <option v-if="!rows.some((t) => t.id === seg.task)" :value="seg.task ?? ''" disabled>
                {{ taskName(seg.task) }}
              </option>
              <option v-for="t in rows" :key="t.id" :value="t.id">{{ t.title }}</option>
            </select>
            <span v-else>{{ taskName(seg.task) }}</span>
          </div>
        </template>
        <div v-for="p in result.segments ? [] : result.projects" :key="p.ref" class="line">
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
    </template>
  </div>
</template>
<style scoped>
.analysis-progress {
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted, #666);
}
.analysis-progress progress {
  width: 100%;
  height: 5px;
  accent-color: #178777;
}
.analysis .partial {
  background: #fff7e6;
  color: #895211;
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 8px;
  line-height: 1.6;
}

.line.proposal {
  justify-content: flex-end;
  padding: 3px 0 0;
}
.proposal > span {
  overflow-wrap: anywhere;
}
.evidence.suggestion {
  background: #e8f7f3;
  color: #136253;
  margin-bottom: 0;
}
.segment {
  border-top: 1px solid var(--line);
}
.evidence {
  max-height: 220px;
  overflow: auto;
}
.analysis {
  font-size: 13px;
  color: var(--muted);
  margin-bottom: 0;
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
button:not(.n-button) {
  background: none;
  border: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  padding: 0;
  color: inherit;
}
button:not(.n-button):hover {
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

.analysis-progress,
.analysis-result {
  margin-top: 8px;
  margin-bottom: 4px;
}
.line strong {
  color: var(--heading);
  font-size: 14px;
}
.result-title {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.result-title svg {
  color: white;
  fill: #69a885;
}
.finished {
  background: #82b99b;
  border-radius: 5px;
  height: 5px;
  margin: 5px 0 8px;
}
.analysis-progress progress {
  border: none;
  border-radius: 5px;
  overflow: hidden;
}
.analysis-progress progress::-webkit-progress-bar {
  background: var(--surface-2);
}
.analysis-progress progress::-webkit-progress-value {
  background: #69a885;
  border-radius: 5px;
}
.analysis-progress progress:indeterminate {
  appearance: auto;
}
@media (max-width: 639px) {
  .analysis-result .line {
    gap: 4px 10px;
    justify-content: flex-end;
  }
  .result-title {
    flex-basis: 100%;
  }
  .analysis-progress,
  .analysis-result {
    margin: 0;
  }
  .analysis-result .line {
    padding-block: 0;
  }
  .finished {
    margin-bottom: 0;
  }
}
</style>

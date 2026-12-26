<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { Folder, MessagesSquare, ArrowRight, Network, Search } from 'lucide-vue-next';
import { NButton, NSelect, useMessage } from 'naive-ui';
import { useFocusTasks } from '@/modules/time-records/focusTasks';
import {
  getMappings,
  readSources,
  setMapping,
  type Mappings,
  type Source,
} from '@/modules/time-records/focusMappings';

const { owner } = defineProps<{ owner: number }>();
const { tasks, loading, readFailed, reloadTasks } = useFocusTasks();
const message = useMessage();
const data = ref<Mappings>();
const sources = ref<Source[]>([]);
const busy = ref(false),
  failed = ref(false),
  pending = ref(true);
const scope = ref<'project' | 'thread'>('project');
const search = ref('');
const abort = new AbortController();
let generation = 0;
async function refresh() {
  if (busy.value) return;
  const current = ++generation;
  try {
    const response = await getMappings(abort.signal);
    if (current !== generation) return;
    data.value = response;
    sources.value = [...readSources(owner), ...(response.sources ?? [])].sort(
      (a, b) => b.at - a.at,
    );
    failed.value = false;
  } catch {
    if (current === generation) failed.value = true;
  } finally {
    if (current === generation) pending.value = false;
  }
}
onMounted(() => {
  void refresh();
  window.addEventListener('focus', refresh);
});
onBeforeUnmount(() => {
  abort.abort();
  window.removeEventListener('focus', refresh);
});
const options = computed(() => {
  const active = tasks.value.filter((t) => t.completedAt === null);
  const parents = new Map(active.map((t) => [t.id, t.title]));
  const groups = new Set(active.map((t) => t.parentId));
  return active
    .filter((t) => !groups.has(t.id) && (!t.parentId || parents.has(t.parentId)))
    .map((t) => ({
      value: t.id,
      label: t.parentId ? parents.get(t.parentId) + ' / ' + t.title : t.title,
    }));
});
const projectMap = computed(
  () => new Map(data.value?.projects.map((p) => [p.projectRef, p.taskId])),
);
const threadMap = computed(() => new Map(data.value?.threads.map((t) => [t.thread, t.taskId])));
const rows = computed(() => {
  const isProject = scope.value === 'project';
  const saved = isProject ? projectMap.value : threadMap.value;
  const recent = new Map<string, Source>();
  for (const s of sources.value) {
    const id = isProject ? s.projectRef : s.thread;
    if (!recent.has(id)) recent.set(id, s);
  }
  const ids = new Set([...saved.keys(), ...recent.keys()]);
  return [...ids]
    .map((id) => {
      const source = recent.get(id);
      const title = source?.label || (isProject ? '项目' : '会话') + ' ' + id.slice(0, 8);
      const task = saved.get(id);
      const parent = source && projectMap.value.get(source.projectRef);
      const fallback =
        !isProject && parent ? options.value.find((o) => o.value === parent)?.label : null;
      const stale = task && !options.value.some((o) => o.value === task);
      const detail = isProject
        ? '项目 ' + id.slice(0, 6)
        : '会话 ' +
          id.slice(0, 6) +
          (source
            ? ' · ' +
              new Date(source.at).toLocaleString('zh-CN', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
                timeZone: 'Asia/Shanghai',
              })
            : '');
      return { id, title, source, task, detail, stale, fallback };
    })
    .filter((r) =>
      [r.title, r.detail, options.value.find((o) => o.value === r.task)?.label]
        .join(' ')
        .toLowerCase()
        .includes(search.value.trim().toLowerCase()),
    );
});
async function change(id: string, value: string | null, source?: Source) {
  if (busy.value || !data.value) return;
  generation++;
  busy.value = true;
  const mode = scope.value;
  try {
    await setMapping(mode, id, value ?? '', source);
    if (mode === 'project') {
      data.value.projects = data.value.projects.filter((p) => p.projectRef !== id);
      if (value) data.value.projects.push({ projectRef: id, taskId: value });
    } else {
      data.value.threads = data.value.threads.filter((t) => t.thread !== id);
      if (value) data.value.threads.push({ thread: id, taskId: value });
    }
    message.success(value ? '映射已保存，下次分析生效' : '已清除映射');
  } catch (e) {
    message.error(e instanceof Error ? e.message : '无法保存映射');
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section id="focus-mappings" class="mapping" aria-labelledby="mapping-heading">
    <header>
      <h2 id="mapping-heading"><Network :size="19" />AI 项目映射</h2>
      <span v-if="data?.local" class="preview">仅本机保存</span>
    </header>
    <p>
      选择任务后自动保存。会话例外优先于项目默认。清除例外后沿用项目默认，没有默认时由 AI 判断。
    </p>
    <p v-if="failed || readFailed" role="alert">
      暂时无法读取映射或任务。<NButton
        text
        @click="
          refresh();
          reloadTasks();
        "
        >重试</NButton
      >
    </p>
    <p v-else-if="pending || loading" role="status">正在读取映射…</p>
    <template v-else>
      <div class="controls">
        <div class="switch">
          <button
            type="button"
            :aria-pressed="scope === 'project'"
            @click="
              scope = 'project';
              search = '';
            "
          >
            项目默认 <span>{{ projectMap.size }}</span>
          </button>
          <button
            type="button"
            :aria-pressed="scope === 'thread'"
            @click="
              scope = 'thread';
              search = '';
            "
          >
            会话例外 <span>{{ threadMap.size }}</span>
          </button>
        </div>
        <label
          ><Search :size="15" /><input
            v-model="search"
            type="search"
            aria-label="搜索映射"
            placeholder="搜索项目、会话或任务"
        /></label>
      </div>
      <div v-if="rows.length" class="list">
        <div v-for="r in rows" :key="scope + r.id" class="row">
          <component :is="scope === 'project' ? Folder : MessagesSquare" :size="18" class="icon" />
          <div class="origin">
            <strong>{{ r.title }}</strong
            ><small>{{ r.detail }}</small>
          </div>
          <ArrowRight :size="15" class="icon" />
          <NSelect
            :aria-label="r.title + ' ' + r.detail + ' 对应任务'"
            filterable
            clearable
            :disabled="busy"
            :value="r.stale ? null : (r.task ?? null)"
            :options="options"
            :placeholder="
              r.stale ? '任务已失效，请重新选择' : r.fallback ? '沿用 ' + r.fallback : '自动判断'
            "
            @update:value="(v) => change(r.id, v, r.source)"
          />
          <NButton v-if="r.stale" size="small" text :disabled="busy" @click="change(r.id, null)"
            >清除</NButton
          >
        </div>
      </div>
      <p v-else class="empty">
        {{ search ? '没有找到匹配项' : '完成一次 AI 归因分析后，这里会显示识别到的项目和会话。' }}
      </p>
    </template>
  </section>
</template>
<style scoped>
.mapping {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 24px;
  margin: 0 0 16px;
  scroll-margin-top: 20px;
}
header,
h2,
.controls,
.switch,
.row,
label {
  display: flex;
  align-items: center;
  gap: 10px;
}
h2 {
  font-size: 18px;
  margin: 0;
}
.preview {
  font-size: 12px;
  font-weight: 500;
  border-radius: 6px;
  background: #e4f5ee;
  color: #166448;
  padding: 3px 7px;
}
p,
small,
.icon,
label {
  color: var(--muted);
}
p {
  line-height: 1.6;
  font-size: 14px;
  margin: 10px 0 16px;
}
.controls {
  justify-content: space-between;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.switch {
  gap: 2px;
  background: var(--surface-2);
  border-radius: 9px;
  padding: 3px;
}
button[aria-pressed] {
  border: 0;
  background: transparent;
  padding: 6px 12px;
  color: var(--muted);
  border-radius: 7px;
  cursor: pointer;
  font-size: 13px;
}
button[aria-pressed='true'] {
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 1px 4px #0001;
  font-weight: 600;
}
.switch span {
  font-size: 12px;
  margin-left: 3px;
}
label {
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 7px 10px;
}
input {
  background: none;
  border: none;
  min-width: 0;
  font: inherit;
  color: inherit;
  font-size: 13px;
}
.list {
  max-height: 370px;
  overflow: auto;
}
.row {
  border-bottom: 1px solid var(--line);
  padding: 13px 2px;
  gap: 14px;
}
.row:last-child {
  border: 0;
}
.origin {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 14px;
}
small {
  display: block;
  font-size: 12px;
  margin-top: 3px;
}
.n-select {
  width: min(46%, 360px);
}
.empty {
  text-align: center;
  padding: 20px 0;
}
@media (max-width: 650px) {
  .mapping {
    padding: 16px;
  }
  .row {
    flex-wrap: wrap;
  }
  .n-select {
    width: 100%;
  }
  .icon {
    display: none;
  }
  label {
    width: 100%;
  }
}
</style>

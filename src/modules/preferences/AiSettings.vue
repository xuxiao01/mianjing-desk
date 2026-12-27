<script setup lang="ts">
import { computed, nextTick, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  NButton,
  NDropdown,
  NPopover,
  NInput,
  NSelect,
  type SelectInst,
  NSwitch,
  NModal,
  NCheckbox,
  useMessage,
  useDialog,
} from 'naive-ui';
import {
  Sparkle,
  Info,
  LockKeyhole,
  Ellipsis,
  GripVertical,
  Plus,
  RefreshCw,
  PlugZap,
  CheckCircle2,
} from 'lucide-vue-next';
import AiProviderIcon from './AiProviderIcon.vue';
import { ApiError, request } from '@/shared/api/http';

type Config = {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  approved: boolean;
  enabled: boolean;
  last4: string;
};
const base = '/mianjing/ai/configs';
const configs = ref<Config[]>([]);
const busy = ref(false);
const failed = ref(false);
const loading = ref(true);
const message = useMessage(),
  dialog = useDialog();
const editing = ref<Config>();
const show = ref(false);
const dragged = ref('');
const dropTarget = ref('');
const testing = ref('');
const primary = computed(() => configs.value.find((c) => c.enabled && c.approved)?.id);
const empty = () => ({
  name: '',
  baseUrl: 'https://api.openai.com/v1',
  model: '',
  key: '',
  approved: false,
  enabled: true,
});
const form = ref(empty());
const options = ref<{ label: string; value: string }[]>([]);
const select = ref<SelectInst>();
const manual = ref(false);
const expanded = ref(false);
const probing = ref<'models' | 'test'>();
const notice = ref('');
const connected = ref(false);
const canReuse = computed(
  () =>
    !!editing.value?.enabled &&
    editing.value.approved &&
    editing.value.baseUrl === form.value.baseUrl.trim().replace(/\/+$/, ''),
);
const canProbe = computed(
  () => !!form.value.baseUrl.trim() && (!!form.value.key.trim() || canReuse.value),
);
let current: AbortController | undefined;

function cancelProbe() {
  current?.abort();
  current = undefined;
  probing.value = undefined;
  notice.value = '';
  connected.value = false;
}
function resetOptions() {
  cancelProbe();
  expanded.value = false;
  options.value = [];
}
watch([() => form.value.baseUrl, () => form.value.key, show], resetOptions, { flush: 'sync' });
watch(() => form.value.model, cancelProbe, { flush: 'sync' });
onBeforeUnmount(cancelProbe);

async function probe(kind: 'models' | 'test') {
  if (probing.value || busy.value || !canProbe.value) return;
  const { baseUrl, key, model } = form.value;
  cancelProbe();
  const controller = new AbortController();
  current = controller;
  probing.value = kind;
  const params = {
    method: 'POST',
    signal: controller.signal,
    body: JSON.stringify({
      baseUrl,
      ...(key.trim() ? { key: key.trim() } : { id: editing.value?.id }),
      ...(kind === 'test' ? { model: model.trim() } : {}),
    }),
  };
  try {
    if (kind === 'models') {
      options.value = [];
      const { models } = await request<{ models: string[] }>('/mianjing/ai/models', params);
      if (controller.signal.aborted) return;
      options.value = models.map((value) => ({ label: value, value }));
      if (!models.length) {
        notice.value = '服务商未返回可选模型，可手动填写模型 ID。';
        manual.value = true;
        return;
      }
      manual.value = false;
      expanded.value = true;
      await nextTick();
      if (!controller.signal.aborted) select.value?.focusInput();
    } else {
      const { ms } = await request<{ ms: number }>('/mianjing/ai/test', params);
      if (controller.signal.aborted) return;
      connected.value = true;
      notice.value = '连接成功 · ' + ms + ' ms';
    }
  } catch (e) {
    if (controller.signal.aborted) return;
    notice.value =
      e instanceof ApiError && e.status === 404
        ? '当前后端尚未支持此操作，请使用已保存配置旁的「测试连接」。'
        : e instanceof Error
          ? e.message
          : '请求失败，请稍后重试';
    if (kind === 'models') manual.value = true;
  } finally {
    if (current === controller) {
      probing.value = undefined;
      current = undefined;
    }
  }
}

async function load() {
  loading.value = true;
  try {
    configs.value = await request<Config[]>(base);
    failed.value = false;
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
async function run(action: () => Promise<void>, reload = true) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
    if (reload) await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : '操作失败');
  } finally {
    busy.value = false;
  }
}
function edit(row?: Config) {
  manual.value = false;
  editing.value = row;
  form.value = row
    ? {
        name: row.name,
        model: row.model,
        baseUrl: row.baseUrl,
        approved: row.approved,
        enabled: row.enabled,
        key: '',
      }
    : empty();
  show.value = true;
}
function save() {
  if (probing.value || busy.value) return;
  if (!form.value.name.trim() || !form.value.model.trim()) {
    message.warning('请填写名称并选择模型');
    return;
  }
  const row = editing.value;
  if (!form.value.approved && form.value.enabled) {
    message.warning('请先确认接收方，或关闭启用开关');
    return;
  }
  if (!form.value.key && (!row || row.baseUrl !== form.value.baseUrl)) {
    message.warning('请为当前地址填写 API Key');
    return;
  }
  void run(async () => {
    await request(row ? base + '/' + row.id : base, {
      method: row ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...form.value, key: form.value.key || undefined }),
    });
    form.value = empty();
    show.value = false;
    message.success('已保存模型配置');
  });
}
function toggle(row: Config) {
  if (!row.approved) {
    edit(row);
    return;
  }
  const { name, baseUrl, model, approved, enabled } = row;
  void run(async () => {
    await request(base + '/' + row.id, {
      method: 'PATCH',
      body: JSON.stringify({ name, baseUrl, model, approved, enabled: !enabled }),
    });
  });
}
function remove(row: Config) {
  dialog.warning({
    title: '删除「' + row.name + '」？',
    content: '密钥将被移除，后续调用会跳过此配置。',
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () =>
      run(async () => {
        await request(base + '/' + row.id, { method: 'DELETE' });
        message.success('已删除密钥');
      }),
  });
}
function test(row: Config) {
  void run(async () => {
    testing.value = row.id;
    try {
      const r = await request<{ ms: number }>(base + '/' + row.id + '/test', { method: 'POST' });
      message.success(row.name + ' 连接成功 · ' + r.ms + ' ms');
    } finally {
      testing.value = '';
    }
  }, false);
}
function move(id: string, to: number) {
  const ids = configs.value.map((c) => c.id),
    from = ids.indexOf(id);
  if (from < 0 || to === from || to < 0 || to >= ids.length) return;
  ids.splice(from, 1);
  ids.splice(to, 0, id);
  void run(async () => {
    await request(base + '/order', { method: 'PUT', body: JSON.stringify({ ids }) });
  });
}
function menu(row: Config, index: number) {
  return [
    { key: 'edit', label: '编辑' },
    ...(row.enabled && row.approved && row.id !== primary.value
      ? [{ key: 'primary', label: '设为首选' }]
      : []),
    ...(index > 0 ? [{ key: 'up', label: '上移' }] : []),
    ...(index < configs.value.length - 1 ? [{ key: 'down', label: '下移' }] : []),
    { key: 'remove', label: '删除', props: { style: { color: 'var(--danger)' } } },
  ];
}
function choose(key: string, row: Config, index: number) {
  if (busy.value) return;
  if (key === 'edit') edit(row);
  if (key === 'remove') remove(row);
  if (key === 'primary') move(row.id, 0);
  if (key === 'up') move(row.id, index - 1);
  if (key === 'down') move(row.id, index + 1);
}
function startDrag(event: DragEvent, id: string) {
  dragged.value = id;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    const row = (event.currentTarget as HTMLElement).closest('.config');
    if (row) event.dataTransfer.setDragImage(row, 12, row.clientHeight / 2);
  }
}
function endDrag() {
  dragged.value = '';
  dropTarget.value = '';
}
function dropAt(index: number) {
  if (dragged.value) move(dragged.value, index);
  endDrag();
}
</script>
<template>
  <section id="ai-models" class="ai-card" aria-labelledby="ai-title">
    <header class="ai-header">
      <h2 id="ai-title">
        <Sparkle :size="20" aria-hidden="true" />AI 模型管理
        <NPopover
          trigger="click"
          placement="bottom-start"
          :style="{ maxWidth: 'min(320px, 85vw)' }"
        >
          <template #trigger
            ><button class="info" type="button" aria-label="查看模型调用说明">
              <Info :size="18" /></button
          ></template>
          按顺序调用已启用的模型，失败时尝试下一项。拖动左侧手柄或使用更多菜单调整优先级。密钥在服务端加密保存。
        </NPopover>
      </h2>
      <NButton type="primary" :disabled="busy || failed || loading" @click="edit()"
        ><Plus :size="16" /> 添加密钥</NButton
      >
    </header>
    <div v-if="loading && !configs.length" role="status">正在读取模型配置…</div>
    <div v-else-if="failed" role="alert">
      暂时无法读取模型配置，请确认后端已支持 AI 服务。 <NButton text @click="load">重试</NButton>
    </div>
    <p v-else-if="!configs.length" class="empty muted">还没有模型配置，可添加 OpenAI 兼容服务。</p>
    <div v-else class="model-list">
      <div
        v-for="(row, i) in configs"
        :key="row.id"
        class="config"
        :class="{
          dragging: dragged === row.id,
          target: dropTarget === row.id && dragged !== row.id,
        }"
        @dragover.prevent="dragged && (dropTarget = row.id)"
        @drop.prevent="dropAt(i)"
      >
        <span
          class="grip"
          :draggable="!busy && configs.length > 1"
          title="拖动调整优先级"
          aria-hidden="true"
          @dragstart="startDrag($event, row.id)"
          @dragend="endDrag"
        >
          <GripVertical :size="19" />
        </span>
        <AiProviderIcon :base-url="row.baseUrl" />
        <div class="desc">
          <div class="name-line">
            <strong :title="row.name">{{ row.name }}</strong>
            <span class="badge" :class="{ primary: row.id === primary }">{{
              row.id === primary
                ? '首选'
                : !row.approved
                  ? '待确认'
                  : row.enabled
                    ? '备用'
                    : '已停用'
            }}</span>
          </div>
          <div class="model" :title="row.model">{{ row.model }}</div>
        </div>
        <div class="key-tail" :aria-label="'密钥尾号 ' + row.last4">
          <LockKeyhole :size="16" aria-hidden="true" />•••• {{ row.last4 }}
        </div>
        <div class="model-actions">
          <NButton
            class="test"
            :loading="testing === row.id"
            :disabled="busy || !row.enabled || !row.approved"
            @click="test(row)"
            >测试连接</NButton
          >
          <NSwitch
            :value="row.enabled"
            :aria-label="'启用' + row.name"
            :disabled="busy"
            @update:value="toggle(row)"
          />
          <NDropdown
            placement="bottom-end"
            trigger="click"
            :options="menu(row, i)"
            @select="(key: string) => choose(key, row, i)"
          >
            <NButton quaternary circle :disabled="busy" :aria-label="row.name + ' 的更多操作'"
              ><Ellipsis :size="20" class="muted"
            /></NButton>
          </NDropdown>
        </div>
      </div>
    </div>
    <NModal
      v-model:show="show"
      preset="card"
      style="width: min(504px, 94vw)"
      :mask-closable="false"
      :title="editing ? '编辑模型' : '添加模型'"
      @after-leave="form = empty()"
    >
      <form class="ai-form" @submit.prevent="save">
        <label
          >名称<NInput v-model:value="form.name" placeholder="例如 工作主力" maxlength="60"
        /></label>
        <label
          >Base URL<NInput
            :value="form.baseUrl"
            @update:value="
              (v) => {
                form.baseUrl = v;
                form.model = '';
                form.approved = false;
                form.key = '';
              }
            "
        /></label>
        <div>
          <label for="ai-key">API Key</label>
          <div class="key-row">
            <NInput
              v-model:value="form.key"
              :input-props="{ id: 'ai-key' }"
              type="password"
              autocomplete="new-password"
              :placeholder="
                editing && !form.key && editing.baseUrl === form.baseUrl
                  ? '留空保留原密钥'
                  : '粘贴服务商密钥'
              "
            />
            <NButton
              attr-type="button"
              :disabled="!canProbe || busy || !!probing"
              :loading="probing === 'models'"
              @click="probe('models')"
            >
              <template #icon><RefreshCw :size="15" /></template>
              {{ options.length ? '刷新模型' : '获取模型' }}
            </NButton>
          </div>
        </div>
        <div>
          <header>
            <label
              >模型名称<span v-if="options.length && !manual" class="model-count">
                · {{ options.length }} 个</span
              ></label
            >
            <NButton text size="small" attr-type="button" @click="manual = !manual">{{
              manual ? '从列表选择' : '手动输入'
            }}</NButton>
          </header>
          <NInput
            v-if="manual"
            v-model:value="form.model"
            maxlength="128"
            placeholder="填写服务商提供的模型 ID"
            aria-label="模型名称"
          />
          <NSelect
            v-else
            ref="select"
            v-model:show="expanded"
            filterable
            clearable
            :value="form.model || null"
            :options="options"
            :loading="probing === 'models'"
            :placeholder="options.length ? '搜索或选择模型' : '请先获取模型列表'"
            aria-label="模型名称"
            @update:value="(v) => (form.model = v ?? '')"
          >
            <template #empty>{{
              options.length ? '没有匹配的模型，可改用手动输入' : '请先填写密钥，点击「获取模型」'
            }}</template>
          </NSelect>
          <p class="probe-hint muted">
            获取列表会向上述地址发送密钥。测试仅发送一条短消息，可能产生少量费用。
          </p>
          <p v-if="notice" role="status" class="probe-result" :class="{ connected }">
            <CheckCircle2 v-if="connected" :size="15" />{{ notice }}
          </p>
        </div>
        <NCheckbox v-model:checked="form.approved"
          >允许 X² 将过滤后的本轮 Codex 对话、会话名称及候选任务名称和归因说明发送至
          {{ form.baseUrl }}（含中转方），包括备用切换。过滤可能遗漏敏感信息。</NCheckbox
        >
        <header>
          <label>启用 <NSwitch v-model:value="form.enabled" /></label>
          <div class="actions">
            <NButton
              attr-type="button"
              :disabled="!canProbe || !form.model.trim() || !!probing || busy"
              :loading="probing === 'test'"
              @click="probe('test')"
            >
              <template #icon><PlugZap :size="16" /></template>测试连接
            </NButton>
            <NButton attr-type="submit" type="primary" :loading="busy" :disabled="!!probing"
              >保存配置</NButton
            >
          </div>
        </header>
      </form></NModal
    >
  </section>
</template>
<style scoped>
.ai-card {
  margin: 16px 0;
  padding: 22px 24px 12px;
  scroll-margin-top: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 12px;
  container-type: inline-size;
}
header,
h2,
.actions,
.name-line,
.key-tail,
.model-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
header {
  justify-content: space-between;
  flex-wrap: wrap;
}
.ai-header {
  margin-bottom: 12px;
}
h2 {
  font-size: 18px;
  color: var(--heading);
  margin: 0;
  gap: 8px;
}
.info,
.grip {
  display: grid;
  place-items: center;
  padding: 0;
  color: #898990;
}
.info {
  height: 28px;
  width: 26px;
  background: transparent;
  border: 0;
  border-radius: 6px;
}
.info:hover {
  background: var(--surface-2);
  color: var(--heading);
}
.grip {
  height: 44px;
  user-select: none;
}
.grip[draggable='true'] {
  cursor: grab;
}
.grip[draggable='false'] {
  opacity: 0.45;
}
.config {
  display: grid;
  grid-template-columns: 20px 44px minmax(0, 1.6fr) minmax(112px, 1fr) auto;
  align-items: center;
  column-gap: 16px;
  padding: 17px 0;
}
.config + .config {
  border-top: 1px solid var(--line);
}
.dragging {
  opacity: 0.5;
}
.target {
  background: var(--surface-2);
  border-radius: 8px;
}
.desc,
.name-line {
  min-width: 0;
}
.name-line strong,
.model {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.name-line strong {
  font-size: 16px;
  line-height: 1.5;
  color: var(--heading);
}
.badge {
  flex: none;
  padding: 2px 9px;
  line-height: 18px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 500;
  background: var(--surface-2);
  color: var(--muted);
}
.primary {
  background: #e4f7ef;
  color: #086856;
  font-weight: 600;
}
.model {
  margin-top: 4px;
  font-size: 14px;
  color: #575960;
  line-height: 1.45;
}
.key-tail {
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  gap: 9px;
}
.key-tail svg {
  color: var(--muted);
}
.model-actions {
  gap: clamp(12px, 2cqw, 26px);
}
.test {
  min-width: 90px;
}
@container (min-width: 840px) {
  .ai-header {
    margin: 3px 0 18px;
  }
  .config {
    grid-template-columns: 20px 50px minmax(0, 1.65fr) minmax(132px, 1fr) auto;
    padding: 21px 0;
  }
  .provider {
    width: 50px;
    height: 50px;
    border-radius: 13px;
  }
  .provider :deep(svg) {
    width: 31px;
    height: 31px;
  }
  .name-line strong {
    font-size: 17px;
  }
  .model,
  .key-tail {
    font-size: 15px;
  }
  .badge {
    font-size: 13px;
    padding: 3px 10px;
  }
  .test {
    min-width: 96px;
    font-size: 14px;
  }
  .model-actions {
    gap: clamp(18px, 2.6cqw, 34px);
  }
}
@container (max-width:720px) {
  .config {
    grid-template-columns: 16px 44px minmax(0, 1fr) auto;
    column-gap: 10px;
  }
  .grip,
  .provider,
  .model-actions {
    grid-row: 1/3;
  }
  .model-actions {
    grid-column: 4;
    gap: 8px;
  }
  .key-tail {
    grid-column: 3;
    font-size: 12px;
    color: var(--muted);
    gap: 5px;
    margin-top: 5px;
  }
  .key-tail svg {
    width: 13px;
  }
}
@container (max-width:525px) {
  .config {
    grid-template-columns: 16px 44px minmax(0, 1fr);
    row-gap: 12px;
  }
  .grip,
  .provider,
  .model-actions {
    grid-row: auto;
  }
  .key-tail {
    grid-column: 1/3;
    grid-row: 2;
    margin-top: 0;
    gap: 4px;
  }
  .model-actions {
    grid-column: 3;
    grid-row: 2;
    justify-self: end;
    gap: 6px;
  }
  .model-actions .test {
    min-width: 0;
    padding: 0 9px;
    font-size: 13px;
  }
  .name-line strong {
    font-size: 15px;
  }
  .name-line {
    gap: 6px;
  }
  .model {
    font-size: 13px;
  }
  .ai-header {
    margin-bottom: 4px;
  }
  h2 {
    gap: 5px;
    font-size: 16px;
  }
}
@container (max-width:285px) {
  .key-tail {
    grid-column: 1/-1;
  }
  .model-actions {
    grid-row: 3;
    grid-column: 1/-1;
    justify-self: stretch;
    justify-content: space-between;
  }
}
.empty {
  padding: 18px;
  text-align: center;
  background: var(--surface-2);
  border-radius: 8px;
}
.ai-form {
  display: grid;
  gap: 14px;
  overflow-wrap: anywhere;
}
.ai-form label {
  line-height: 2;
}
.ai-form > div,
.ai-form > label {
  min-width: 0;
}
.key-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
.probe-hint,
.probe-result,
.model-count {
  font-size: 12px;
  line-height: 1.6;
  margin: 6px 0 0;
}
.model-count {
  color: var(--muted);
}
.probe-result {
  color: var(--danger, #b42318);
  display: flex;
  align-items: center;
  gap: 5px;
}
.probe-result.connected {
  color: var(--success, #15803d);
}
.ai-form > header {
  border-top: 1px solid var(--line);
  padding-top: 16px;
}
.ai-form .actions {
  gap: 8px;
}
@media (max-width: 410px) {
  .ai-form .actions {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .ai-card {
    padding: 16px;
  }
}
</style>

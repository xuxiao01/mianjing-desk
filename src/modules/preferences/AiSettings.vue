<script setup lang="ts">
import { computed, nextTick, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  NButton,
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
  Sparkles,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Plus,
  RefreshCw,
  PlugZap,
  CheckCircle2,
} from 'lucide-vue-next';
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
        ? '当前后端尚未支持此操作，请使用已保存配置旁的「测试」。'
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
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
    await load();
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
    const r = await request<{ ms: number }>(base + '/' + row.id + '/test', { method: 'POST' });
    message.success('连接成功 · ' + r.ms + ' ms');
  });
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
</script>
<template>
  <section class="ai-card">
    <header>
      <h2><Sparkles :size="19" />AI 模型管理</h2>
      <NButton type="primary" :disabled="busy || failed || loading" @click="edit()"
        ><Plus :size="16" /> 添加密钥</NButton
      >
    </header>
    <p class="muted">按顺序调用已启用的模型，失败时尝试下一项。密钥在服务端加密保存。</p>
    <div v-if="loading" role="status">正在读取模型配置…</div>
    <div v-else-if="failed" role="alert">
      暂时无法读取模型配置，请确认后端已支持 AI 服务。 <NButton text @click="load">重试</NButton>
    </div>
    <p v-else-if="!configs.length" class="empty muted">还没有模型配置，可添加 OpenAI 兼容服务。</p>
    <div
      v-for="(row, i) in configs"
      :key="row.id"
      class="config"
      :draggable="!busy"
      @dragstart="dragged = row.id"
      @dragend="dragged = ''"
      @dragover.prevent
      @drop.prevent="move(dragged, i)"
    >
      <GripVertical class="muted" :size="16" />
      <div class="desc">
        <b>{{ row.name }}</b>
        <small>{{
          configs.find((c) => c.enabled)?.id === row.id ? '首选' : row.enabled ? '备用' : '已停用'
        }}</small>
        <div>{{ row.model }} · ••••{{ row.last4 }}</div>
        <div class="muted">{{ row.baseUrl }}</div>
      </div>
      <NSwitch
        :value="row.enabled"
        :aria-label="'启用' + row.name"
        :disabled="busy"
        @update:value="toggle(row)"
      />
      <div class="actions">
        <NButton
          quaternary
          size="small"
          aria-label="上移"
          :disabled="busy || !i"
          @click="move(row.id, i - 1)"
          ><ArrowUp :size="15"
        /></NButton>
        <NButton
          quaternary
          size="small"
          aria-label="下移"
          :disabled="busy || i === configs.length - 1"
          @click="move(row.id, i + 1)"
          ><ArrowDown :size="15"
        /></NButton>
        <NButton text :disabled="busy || !row.enabled" @click="test(row)">测试</NButton>
        <NButton text :disabled="busy" @click="edit(row)">编辑</NButton>
        <NButton text :disabled="busy" @click="remove(row)">删除</NButton>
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
  padding: 24px;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 10px;
}
header,
h2,
.config,
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
header {
  justify-content: space-between;
}
h2 {
  font-size: 18px;
  margin: 0;
}
.config {
  padding: 15px 0;
  border-top: 1px solid var(--line);
}
.desc {
  flex: 1;
  min-width: 165px;
  overflow-wrap: anywhere;
}
.desc div {
  font-size: 13px;
}
.actions {
  gap: 14px;
}
small {
  background: var(--surface-2);
  padding: 2px 7px;
  border-radius: 6px;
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

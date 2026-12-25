<script setup lang="ts">
import { computed, ref } from 'vue';
import { NButton, NDropdown, useMessage, useDialog } from 'naive-ui';
import { Ellipsis, FolderPlus, Laptop, LockKeyhole, Pause, Play, RefreshCw } from 'lucide-vue-next';
import { request } from '@/shared/api/http';
import type { FocusDevice } from '@/modules/time-records/focusAccount';

const props = defineProps<{ device: FocusDevice }>();
const emit = defineEmits<{ changed: []; revoke: []; revokeAttribution: [] }>();
const w = computed(() => props.device.workspace);
const busy = ref(false);
const message = useMessage();
const dialog = useDialog();
const names = {
  off: '未初始化',
  building: '正在建索引',
  ready: '已就绪',
  paused: '已暂停',
  error: '更新失败',
};
const date = (ms: number) =>
  new Date(ms).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const initialized = computed(() => !!w.value && w.value.state !== 'off');
const menu = computed(() => [
  ...(initialized.value
    ? [
        { key: 'rebuild', label: '重新构建索引' },
        { key: 'clear', label: '清除本机索引' },
      ]
    : []),
  ...(props.device.attribution ? [{ key: 'revokeAttribution', label: '撤销归因授权' }] : []),
  { key: 'revoke', label: '撤销设备授权' },
]);
async function send(action: string) {
  if (busy.value || w.value?.pending) return;
  busy.value = true;
  try {
    await request('/mianjing/focus-devices/' + encodeURIComponent(props.device.id) + '/workspace', {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
    emit('changed');
    if (['initialize', 'add', 'clear'].includes(action)) message.info('请在对应的 Mac 上确认操作');
  } catch (e) {
    message.error(e instanceof Error ? e.message : '暂时无法连接 Mac');
  } finally {
    busy.value = false;
  }
}
function choose(action: string) {
  if (action === 'revoke') return emit('revoke');
  if (action === 'revokeAttribution') return emit('revokeAttribution');
  if (action === 'clear' || action === 'rebuild') {
    const clear = action === 'clear';
    dialog.warning({
      title: clear ? '清除索引并停止更新？' : '重新构建本机索引？',
      content: clear
        ? '需在 Mac 上确认。保留原始聊天、项目文件和线上记录。'
        : 'Mac 将从最近 7 天的对话重新建立索引，更早的记录按需补建。',
      positiveText: clear ? '继续' : '重建',
      negativeText: '取消',
      onPositiveClick: () => send(action),
    });
  }
}
</script>

<template>
  <article class="workspace">
    <div class="row">
      <div class="machine">
        <Laptop :size="20" /><strong>Mac · {{ device.id.slice(0, 6) }}</strong>
        <span class="badge" :class="w?.state" role="status">{{
          w?.pending
            ? '等待 Mac 确认'
            : w
              ? names[w.state]
              : device.attribution
                ? '等待连接'
                : '待授权'
        }}</span>
      </div>
      <div class="actions">
        <template v-if="w">
          <NButton
            v-if="!initialized"
            type="primary"
            size="small"
            :disabled="busy || !!w.pending"
            @click="send('initialize')"
            >初始化工作空间</NButton
          >
          <template v-else>
            <NButton size="small" :disabled="busy || !!w.pending" @click="send('add')"
              ><template #icon><FolderPlus :size="15" /></template>添加文件夹</NButton
            >
            <NButton
              size="small"
              :disabled="busy || !!w.pending"
              @click="send(w.state === 'paused' ? 'resume' : 'pause')"
            >
              <template #icon
                ><Play v-if="w.state === 'paused'" :size="14" /><Pause v-else :size="14"
              /></template>
              {{ w.state === 'paused' ? '恢复索引' : '暂停索引' }}
            </NButton>
          </template>
        </template>
        <NDropdown trigger="click" :options="menu" @select="choose">
          <NButton quaternary size="small" :disabled="busy" aria-label="管理工作空间"
            ><Ellipsis :size="19"
          /></NButton>
        </NDropdown>
      </div>
    </div>
    <template v-if="w && initialized">
      <dl>
        <div>
          <dt>Codex 会话</dt>
          <dd>{{ w.threads.toLocaleString() }}</dd>
        </div>
        <div>
          <dt>已索引消息</dt>
          <dd>{{ w.messages.toLocaleString() }}</dd>
        </div>
        <div>
          <dt>项目仓库</dt>
          <dd>{{ w.projects.toLocaleString() }}</dd>
        </div>
        <div>
          <dt>本机占用</dt>
          <dd>
            {{ w.bytes < 1048576 ? Math.ceil(w.bytes / 1024) : (w.bytes / 1048576).toFixed(1) }}
            <small>{{ w.bytes < 1048576 ? 'KB' : 'MB' }}</small>
          </dd>
        </div>
      </dl>
      <p v-if="w.state === 'error'" role="alert">
        更新失败，请检查本机 Codex 会话和所选文件夹的访问权限，或从更多菜单重建索引。
      </p>
      <p v-else-if="w.state === 'building'" role="status">
        <RefreshCw :size="14" /> 正在建立索引，点击归因时将优先处理本轮。
      </p>
      <p v-else>
        <span>{{ w.roots }} 个项目文件夹 · 自 {{ date(w.since) }} 起</span>
        <span>{{ w.updated ? '最近更新 ' + date(w.updated) : '等待首次更新' }}</span>
      </p>
    </template>
    <p v-else-if="w">
      在 Mac 上选择项目文件夹，首次索引最近 7 天的对话，之后在客户端运行时持续更新。
    </p>
    <p v-else>
      {{
        device.attribution
          ? '请打开新版 X² 快捷入口，等待 Mac 连接。'
          : '请在 Mac 菜单栏单独授权 Codex 归因。'
      }}
    </p>
    <div class="foot">
      <span><LockKeyhole :size="13" /> 索引仅存本机，主动归因时才发送过滤后的本轮对话</span>
      <span>设备授权至 {{ new Date(device.expiresAt).toLocaleDateString('zh-CN') }}</span>
    </div>
  </article>
</template>

<style scoped>
.workspace {
  min-width: 0;
  display: grid;
  gap: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
}
.row,
.machine,
.actions,
.foot,
.foot span,
p {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.row,
.foot {
  justify-content: space-between;
  gap: 12px;
}
.machine {
  gap: 10px;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  background: #f3f4f6;
  color: #525866;
  padding: 4px 9px;
  border-radius: 16px;
}
.badge::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.ready {
  color: #146d5e;
  background: #e3f6ef;
}
.error,
.paused,
.building {
  color: #865008;
  background: #fff1d9;
}
dl {
  margin: 0;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px 0;
  padding: 18px 0;
  background: var(--surface-muted, #f8f9fa);
  border-radius: 10px;
}
dl div {
  padding: 0 22px;
  border-left: 1px solid var(--line);
}
dl div:first-child {
  border: none;
}
dt,
.foot,
p {
  color: var(--text-secondary, #666b75);
  font-size: 13px;
  margin: 0;
}
dd {
  margin: 5px 0 0;
  font-size: 24px;
  font-variant-numeric: tabular-nums;
  font-weight: 650;
}
small {
  font-size: 13px;
  font-weight: 500;
}
.foot {
  font-size: 12px;
}
@media (max-width: 660px) {
  dl {
    grid-template-columns: repeat(2, 1fr);
  }
  dl div {
    padding: 0 14px;
  }
  dl div:nth-child(3) {
    border: none;
  }
  .actions {
    gap: 4px;
  }
  .foot {
    gap: 6px;
  }
}
</style>

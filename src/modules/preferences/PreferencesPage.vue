<script setup lang="ts">
import FocusMappings from './FocusMappings.vue';
import MacWorkspace from './MacWorkspace.vue';
import { HardDrive } from 'lucide-vue-next';
import AiSettings from './AiSettings.vue';
import { request } from '@/shared/api/http';
import { productName } from '@/shared/brand';
import { NButton, useDialog, useMessage } from 'naive-ui';
import { useQuery } from '@tanstack/vue-query';
import { queryClient } from '@/app/query-client';
import { canEdit, identity } from '@/modules/auth/session';
import { computed, ref } from 'vue';
import { focusAccountApi } from '@/modules/time-records/focusAccount';
import PageHeading from '@/shared/components/PageHeading.vue';

const isMac = navigator.platform.startsWith('Mac') && navigator.maxTouchPoints < 2;

const message = useMessage();
const dialog = useDialog();
const revoking = ref(false);
const {
  data: devices,
  isError,
  isPending,
  refetch,
} = useQuery(
  {
    queryKey: computed(() => ['focus-devices', identity.value?.user?.id]),
    queryFn: ({ signal }) => focusAccountApi.devices(signal),
    enabled: canEdit,
    refetchInterval: 4000,
  },
  queryClient,
);

function revokeAI(id: string) {
  dialog.warning({
    title: '撤销归因授权？',
    content: 'Mac 下次连接时会停止索引并清除本机索引。保留原始聊天、项目文件和计时同步。',
    positiveText: '撤销归因授权',
    negativeText: '取消',
    onPositiveClick: () => removeGrant(id),
  });
}
async function removeGrant(id: string) {
  try {
    await request('/mianjing/focus-devices/' + id + '/attribution', { method: 'DELETE' });
    await refetch();
    message.success('归因权限已撤销，计时同步仍可用');
  } catch {
    message.error('撤销失败，请重试');
  }
}

function revoke(id: string) {
  dialog.warning({
    title: '撤销这台 Mac 的授权？',
    content: '这台 Mac 下次连接时会清除本机索引，重新登录后才能控制计时。',
    positiveText: '撤销授权',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (revoking.value) return false;
      revoking.value = true;
      try {
        await focusAccountApi.revoke(id);
        await refetch();
        return true;
      } catch {
        message.error('撤销授权失败，请重试。');
        return false;
      } finally {
        revoking.value = false;
      }
    },
  });
}
</script>

<template>
  <div>
    <PageHeading title="设置" />
    <FocusMappings
      v-if="canEdit && identity?.user?.id"
      :key="'mapping-' + identity.user.id"
      :owner="identity.user.id"
    />
    <AiSettings v-if="canEdit" :key="identity?.user?.id" />
    <section v-if="canEdit" class="menu-bar-card device-card" aria-labelledby="devices-title">
      <h2 id="devices-title"><HardDrive :size="19" />本机工作空间</h2>
      <p v-if="isError">暂时无法读取设备。 <NButton text @click="refetch()">重试</NButton></p>
      <p v-else-if="isPending" role="status">正在读取授权…</p>
      <p v-else-if="!devices?.length" class="muted">
        从 Mac 菜单栏打开 X² 快捷入口，登录并授权 Codex 归因后即可初始化。
      </p>
      <MacWorkspace
        v-for="device in devices"
        :key="device.id"
        :device="device"
        @changed="refetch()"
        @revoke="revoke(device.id)"
        @revoke-attribution="revokeAI(device.id)"
      />
    </section>
    <section class="menu-bar-card" aria-labelledby="menu-bar-title">
      <h2 id="menu-bar-title">Mac 菜单栏图标</h2>
      <template v-if="isMac">
        <p>控制这台 Mac 右上角的 {{ productName }} 图标。</p>
        <div class="menu-bar-actions">
          <NButton tag="a" type="primary" href="mianjing-launcher://show">显示图标</NButton>
          <NButton tag="a" href="mianjing-launcher://hide">隐藏图标</NButton>
        </div>
        <p class="muted">
          首次使用请先打开新版「{{ productName }} 快捷入口」。浏览器可能会询问是否打开小工具。
        </p>
      </template>
      <p v-else class="muted">请在 Mac 上使用这个设置。</p>
    </section>
  </div>
</template>

<style scoped>
.menu-bar-card {
  display: grid;
  gap: 12px;
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.device-card {
  margin-bottom: 16px;
}
.menu-bar-card h2 {
  margin: 0;
  font-size: 18px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.menu-bar-card p {
  margin: 0;
}
.menu-bar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 660px) {
  .menu-bar-card {
    padding: 16px;
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

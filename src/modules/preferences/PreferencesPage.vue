<script setup lang="ts">
import { NButton } from 'naive-ui';
import PageHeading from '@/shared/components/PageHeading.vue';

const isMac = navigator.platform.startsWith('Mac') && navigator.maxTouchPoints < 2;
</script>

<template>
  <div>
    <PageHeading title="设置" />
    <section class="menu-bar-card" aria-labelledby="menu-bar-title">
      <h2 id="menu-bar-title">Mac 菜单栏图标</h2>
      <template v-if="isMac">
        <p>控制这台 Mac 右上角的面经台图标。</p>
        <div class="menu-bar-actions">
          <NButton tag="a" type="primary" href="mianjing-launcher://show">显示图标</NButton>
          <NButton tag="a" href="mianjing-launcher://hide">隐藏图标</NButton>
        </div>
        <p class="muted">
          首次使用请先打开新版「面经台快捷入口」。浏览器可能会询问是否打开小工具。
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
.menu-bar-card h2 {
  margin: 0;
  font-size: 18px;
}
.menu-bar-card p {
  margin: 0;
}
.menu-bar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>

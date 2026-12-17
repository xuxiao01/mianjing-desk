<script setup lang="ts">
import { NTooltip } from 'naive-ui';
import { ref, watch } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ label: string; enabled: boolean }>();
const focused = ref(false);
const hovered = ref(false);
function hide() {
  hovered.value = false;
  focused.value = false;
}
watch(() => props.enabled, hide);
</script>

<template>
  <NTooltip
    :disabled="!enabled"
    :show="enabled && (focused || hovered)"
    :animated="false"
    placement="right"
    :show-arrow="false"
    :delay="65"
    :duration="0"
    :keep-alive-on-hover="false"
    :style="{
      background: 'var(--surface)',
      color: 'var(--heading)',
      border: '1px solid var(--line)',
      borderRadius: '9px',
      boxShadow: '0 4px 16px rgb(0 0 0 / 8%)',
      padding: '6px 11px',
      fontSize: '13px',
    }"
    @update:show="hovered = enabled && $event"
  >
    <template #trigger>
      <div
        v-bind="$attrs"
        @focusin="focused = ($event.target as HTMLElement).matches(':focus-visible')"
        @focusout="focused = false"
        @keydown.esc="hide"
        @click="hide"
      >
        <slot />
      </div>
    </template>
    {{ label }}
  </NTooltip>
</template>

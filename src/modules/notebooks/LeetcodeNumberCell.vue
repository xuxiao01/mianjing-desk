<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { parseLeetcodeNumber } from './problemLink';

const props = defineProps<{
  title: string;
  value: number | null;
  save: (value: number | null) => Promise<void>;
}>();
const editing = ref(false);
const saving = ref(false);
const input = ref<HTMLInputElement>();
const trigger = ref<HTMLButtonElement>();
const message = useMessage();

async function edit() {
  editing.value = true;
  await nextTick();
  input.value?.focus();
  input.value?.select();
}
function cancel() {
  editing.value = false;
  void nextTick(() => trigger.value?.focus({ preventScroll: true }));
}
async function commit() {
  if (!editing.value || !input.value) return;
  editing.value = false;
  try {
    const number = parseLeetcodeNumber(input.value.value);
    if (number === props.value) return;
    saving.value = true;
    await props.save(number);
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <input
    v-if="editing"
    ref="input"
    class="number-input"
    inputmode="numeric"
    :value="value ?? ''"
    :aria-label="'修改「' + title + '」的力扣序号'"
    @blur="commit"
    @keydown.enter.prevent="!$event.isComposing && input?.blur()"
    @keydown.esc.stop.prevent="cancel"
  />
  <button
    v-else
    ref="trigger"
    class="cell-edit leetcode-number"
    type="button"
    :disabled="saving"
    :aria-label="'编辑「' + title + '」的力扣序号，当前' + (value ?? '未填写')"
    @click="edit"
  >
    {{ value ?? '—' }}
  </button>
</template>
<style scoped>
.number-input,
.leetcode-number {
  width: 100%;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}
.number-input {
  height: 36px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  padding: 0 5px;
  margin-left: -6px;
  font: inherit;
}
</style>

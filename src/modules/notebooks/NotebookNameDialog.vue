<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { NModal, NInput, NButton, NForm, NFormItem } from 'naive-ui';
import { X } from 'lucide-vue-next';
const props = defineProps<{
  kind?: 'problem-type';
  mode: 'create' | 'rename';
  initialName: string;
  maxNameLength: number;
  width: number;
  save: (name: string) => void | Promise<void>;
}>();
defineSlots<{ default?(props: { pending: boolean }): unknown }>();
const emit = defineEmits<{ close: [] }>();
const isProblemType = computed(() => props.kind === 'problem-type');
const title = computed(() => {
  if (isProblemType.value) return props.mode === 'create' ? '新增类型' : '改名类型';
  return props.mode === 'create' ? '新建做题本' : '编辑做题本';
});
const label = computed(() => (isProblemType.value ? '题目类型名称' : '做题本名称'));
const name = ref(props.initialName);
const input = ref<InstanceType<typeof NInput>>();
const pending = ref(false);
const error = ref('');
async function entered() {
  await nextTick();
  input.value?.focus();
  if (props.mode === 'rename') input.value?.select();
}
onMounted(entered);
function close() {
  if (!pending.value) emit('close');
}
async function submit() {
  if (pending.value) return;
  error.value = '';
  try {
    pending.value = true;
    await props.save(name.value);
  } catch (failure) {
    error.value = (failure as Error).message;
  } finally {
    pending.value = false;
  }
}
</script>
<template>
  <NModal
    :show="true"
    :auto-focus="false"
    :mask-closable="!pending"
    :close-on-esc="false"
    @after-enter="entered"
    @update:show="!$event && close()"
  >
    <div
      class="notebook-dialog"
      :style="{ '--notebook-dialog-width': width + 'px' }"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      @keydown.esc="
        (event: KeyboardEvent) => {
          if (!event.isComposing) {
            event.stopPropagation();
            event.preventDefault();
            close();
          }
        }
      "
    >
      <header>
        <h2>{{ title }}</h2>
        <button
          type="button"
          class="icon-button"
          :aria-label="'关闭' + title"
          :disabled="pending"
          @click="close"
        >
          <X :size="20" />
        </button>
      </header>
      <NForm :disabled="pending" @submit.prevent="submit">
        <NFormItem
          :label="label"
          :validation-status="error ? 'error' : undefined"
          :feedback="error || undefined"
        >
          <NInput
            ref="input"
            v-model:value="name"
            :maxlength="maxNameLength"
            :placeholder="isProblemType ? '例如：动态规划' : '例如：面试高频算法'"
            :input-props="{ 'aria-label': label, 'aria-required': true }"
          />
        </NFormItem>
        <slot :pending="pending" />
        <footer>
          <NButton :disabled="pending" @click="close">取消</NButton
          ><NButton type="primary" attr-type="submit" :loading="pending">{{
            mode === 'create' && !isProblemType ? '创建' : '保存'
          }}</NButton>
        </footer>
      </NForm>
    </div>
  </NModal>
</template>
<style scoped src="./notebook-dialog.css"></style>

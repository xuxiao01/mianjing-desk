<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { NPopover, useMessage } from 'naive-ui';
import { ChevronDown, Plus, Search } from 'lucide-vue-next';
import {
  MAX_PROBLEM_TYPES,
  NOTEBOOK_TYPE_NAME_MAX_LENGTH,
  type NotebookProblemType,
} from './repository';

const props = defineProps<{
  types: NotebookProblemType[];
  value: string[];
  label: string;
  createType: (name: string) => Promise<string>;
  disabled?: boolean;
  form?: boolean;
}>();
const emit = defineEmits<{
  change: [ids: string[]];
  overlay: [open: boolean];
  creating: [pending: boolean];
}>();
const message = useMessage();
const open = ref(false);
const creating = ref(false);
const query = ref('');
const naming = ref(false);
const search = ref<HTMLInputElement>();
const trigger = ref<HTMLButtonElement>();
const term = computed(() => query.value.trim().toLowerCase());
const filtered = computed(() =>
  props.types.filter((t) => t.name.toLowerCase().includes(term.value)),
);
const exact = computed(() => filtered.value.find((t) => t.name.toLowerCase() === term.value));
const selected = computed(() =>
  props.value.flatMap((id) => props.types.filter((t) => t.id === id)),
);
const full = computed(() => props.value.length >= MAX_PROBLEM_TYPES);
const palette = [
  '#ffdfdf',
  '#ffebcc',
  '#fff3ba',
  '#dbf2da',
  '#cff2eb',
  '#dceaff',
  '#ebe3ff',
  '#fbe1ee',
];
function color(id: string) {
  let hash = 0;
  for (const c of id) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

function setOpen(show: boolean) {
  open.value = show;
  emit('overlay', show);
  naming.value = false;
  query.value = '';
  if (show) void nextTick(() => search.value?.focus({ preventScroll: true }));
}
function close() {
  setOpen(false);
  trigger.value?.focus({ preventScroll: true });
}
function toggle(id: string) {
  if (creating.value) return;
  if (props.value.includes(id))
    emit(
      'change',
      props.value.filter((item) => item !== id),
    );
  else if (!full.value) emit('change', [...props.value, id]);
}
async function create() {
  if (creating.value || full.value) return;
  const name = query.value.trim();
  if (!name) {
    naming.value = true;
    search.value?.focus();
    return;
  }
  if (exact.value) {
    if (!props.value.includes(exact.value.id)) toggle(exact.value.id);
    return;
  }
  creating.value = true;
  emit('creating', true);
  try {
    const id = await props.createType(name);
    if (!props.value.includes(id) && !full.value) emit('change', [...props.value, id]);
    query.value = '';
    naming.value = false;
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    creating.value = false;
    emit('creating', false);
  }
}
</script>

<template>
  <NPopover
    :show="open"
    trigger="click"
    :show-arrow="false"
    placement="bottom-start"
    :disabled="disabled"
    :style="{ padding: '10px' }"
    @update:show="setOpen"
  >
    <template #trigger>
      <button
        :id="form ? 'notebook-problem-type' : undefined"
        ref="trigger"
        type="button"
        class="type-trigger"
        :class="{ 'form-trigger': form }"
        :disabled="disabled"
        :aria-label="label"
        :aria-expanded="open"
        aria-haspopup="dialog"
        @keydown.esc="open && close()"
      >
        <span class="type-tags">
          <span
            v-for="type in selected"
            :key="type.id"
            class="notebook-problem-type"
            :style="{ backgroundColor: color(type.id) }"
            :title="type.name"
            >{{ type.name }}</span
          >
          <span v-if="!selected.length" class="unclassified-type">
            <template v-if="form">{{
              types.length ? '选择题目类型' : '暂无题目类型，点击新建'
            }}</template>
            <template v-else><Plus :size="13" aria-hidden="true" />未分类</template>
          </span>
        </span>
        <ChevronDown v-if="form" :size="15" aria-hidden="true" />
      </button>
    </template>
    <div
      class="type-panel"
      role="dialog"
      aria-label="选择题目类型"
      @keydown.esc.stop.prevent="!$event.isComposing && close()"
    >
      <label class="type-search">
        <Search :size="15" aria-hidden="true" />
        <input
          ref="search"
          v-model="query"
          :placeholder="naming ? '输入新类型名称' : '搜索或新建题目类型'"
          aria-label="搜索或新建题目类型"
          :maxlength="NOTEBOOK_TYPE_NAME_MAX_LENGTH"
          :readonly="creating"
          @keydown.enter.prevent="!$event.isComposing && create()"
        />
      </label>
      <div v-if="!naming || exact" class="type-choices">
        <label v-for="type in filtered" :key="type.id" class="type-choice">
          <input
            type="checkbox"
            :checked="value.includes(type.id)"
            :aria-label="type.name"
            :disabled="creating || (full && !value.includes(type.id))"
            @change="toggle(type.id)"
          />
          <span
            class="notebook-problem-type"
            :title="type.name"
            :style="{ backgroundColor: color(type.id) }"
            >{{ type.name }}</span
          >
        </label>
      </div>
      <button
        v-if="!exact"
        type="button"
        class="create-type"
        :disabled="full || creating || (naming && !term)"
        @click="create"
      >
        <Plus :size="15" aria-hidden="true" />
        <span>{{
          creating
            ? '新建中…'
            : term
              ? '新建「' + query.trim() + '」'
              : naming
                ? '输入名称后创建'
                : '新建类型'
        }}</span>
      </button>
      <div class="type-summary">
        <span aria-live="polite">已选 {{ value.length }}/{{ MAX_PROBLEM_TYPES }}</span>
        <button type="button" :disabled="!value.length || creating" @click="emit('change', [])">
          清空
        </button>
        <button type="button" @click="close">完成</button>
      </div>
    </div>
  </NPopover>
</template>

<style scoped>
.type-trigger,
.type-tags,
.unclassified-type,
.type-choice,
.type-summary,
.create-type,
.type-search {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.type-trigger,
.create-type,
.type-summary button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}
.type-trigger {
  width: 100%;
  min-height: 36px;
  padding: 4px 0;
  border-radius: 6px;
}
.type-trigger:hover,
.type-choice:hover,
.create-type:hover:not(:disabled) {
  background: var(--surface-2);
}
.type-tags {
  flex-wrap: wrap;
  flex: 1;
}
.form-trigger {
  border: 1px solid var(--line-strong);
  padding: 5px 11px;
  min-height: 38px;
}
.notebook-problem-type {
  display: inline-block;
  max-width: 100%;
  padding: 2px 8px;
  border-radius: 5px;
  color: #312e35;
  font-size: 13px;
  line-height: 21px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.unclassified-type,
.type-summary,
.type-search {
  color: var(--muted);
}
.type-panel {
  width: min(248px, calc(100vw - 54px));
  font-size: 14px;
}
.type-search {
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--surface-2);
}
.type-search:focus-within {
  box-shadow: inset 0 0 0 1px var(--line-strong);
}
.type-search input {
  min-width: 0;
  flex: 1;
  border: 0;
  background: none;
  color: var(--text);
  outline: none;
  font: inherit;
}
.type-choices {
  max-height: min(216px, 33dvh);
  overflow-y: auto;
  margin: 6px 0;
  overscroll-behavior: contain;
}
.type-choice,
.create-type {
  width: 100%;
  padding: 5px 7px;
  min-height: 36px;
  border-radius: 6px;
  cursor: pointer;
  gap: 10px;
}
.type-choice input {
  width: 15px;
  height: 15px;
  flex: none;
  margin: 0;
  accent-color: #242426;
}
.type-choice:has(input:disabled),
button:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.create-type span {
  overflow-wrap: anywhere;
}
.create-type svg {
  flex: none;
}
.type-summary {
  border-top: 1px solid var(--line);
  padding: 7px 3px 0;
  font-size: 13px;
}
.type-summary span {
  margin-right: auto;
}
.type-summary button {
  padding: 5px 7px;
  color: var(--text);
}
.type-summary button:last-child {
  font-weight: 600;
}
@media (max-width: 760px) {
  .type-choices {
    max-height: min(210px, 32dvh);
  }
  .type-choice,
  .create-type {
    min-height: 42px;
  }
}
</style>

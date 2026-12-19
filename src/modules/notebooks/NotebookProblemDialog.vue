<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { NButton, NForm, NFormItem, NInput, NModal } from 'naive-ui';
import { X } from 'lucide-vue-next';
import ProblemTypePicker from './ProblemTypePicker.vue';
import {
  inferLeetcodeNumber,
  parseLeetcodeNumber,
  parseLeetCodeProblemUrl,
  readPastedProblemLink,
} from './problemLink';
import {
  NOTEBOOK_PROBLEM_TITLE_MAX_LENGTH,
  type NotebookProblemInput,
  type NotebookProblemType,
} from './repository';

const props = defineProps<{
  types: NotebookProblemType[];
  width: number;
  createType: (name: string) => Promise<string>;
  save: (problem: NotebookProblemInput) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const draft = reactive({ title: '', url: '', typeIds: [] as string[] });
const manualNumber = ref<string>();
const creatingType = ref(false);
const titleInput = ref<InstanceType<typeof NInput>>();
const urlInput = ref<InstanceType<typeof NInput>>();
const linkAnchor = ref<HTMLAnchorElement>();
const pastedLink = ref<ReturnType<typeof readPastedProblemLink>>(null);
const editingLink = ref(true);
const pending = ref(false);
const error = ref('');
const numberText = computed({
  get: () =>
    manualNumber.value ??
    String(
      inferLeetcodeNumber(
        draft.title,
        pastedLink.value?.url === draft.url.trim() ? pastedLink.value.text : '',
      ) ?? '',
    ),
  set: (value: string) => {
    manualNumber.value = value;
  },
});

const previewLink = computed(() => {
  if (editingLink.value) return null;
  const url = parseLeetCodeProblemUrl(draft.url);
  if (!url) return null;
  return pastedLink.value?.url === url ? pastedLink.value : { text: url, url };
});

async function focusTitle() {
  await nextTick();
  titleInput.value?.focus();
}
onMounted(focusTitle);

function close() {
  if (!pending.value) emit('close');
}

function handleEscape(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.stopPropagation();
  event.preventDefault();
  close();
}

async function pasteLink(event: ClipboardEvent) {
  if (pending.value || !event.clipboardData) return;
  const link = readPastedProblemLink(event.clipboardData);
  if (!link) return;
  event.preventDefault();
  pastedLink.value = link;
  draft.url = link.url;
  editingLink.value = false;
  error.value = '';
  await nextTick();
  linkAnchor.value?.focus({ preventScroll: true });
}

async function editLink() {
  editingLink.value = true;
  await nextTick();
  urlInput.value?.focus();
  urlInput.value?.select();
}

async function submit() {
  if (pending.value || creatingType.value) return;
  pending.value = true;
  error.value = '';
  try {
    await props.save({
      ...draft,
      typeIds: [...draft.typeIds],
      leetcodeNumber: parseLeetcodeNumber(numberText.value),
    });
    emit('close');
  } catch (failure) {
    error.value = (failure as Error).message;
  } finally {
    await nextTick();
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
    @after-enter="focusTitle"
    @update:show="!$event && close()"
  >
    <div
      class="notebook-dialog notebook-problem-dialog"
      :style="{ '--notebook-dialog-width': width + 'px' }"
      role="dialog"
      aria-modal="true"
      aria-label="添加题目"
      @keydown.esc="handleEscape"
    >
      <header>
        <h2>添加题目</h2>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭添加题目"
          :disabled="pending"
          @click="close"
        >
          <X :size="20" aria-hidden="true" />
        </button>
      </header>
      <NForm :disabled="pending" @submit.prevent="submit">
        <NFormItem label="题目名" :label-props="{ for: 'notebook-problem-title' }">
          <NInput
            ref="titleInput"
            v-model:value="draft.title"
            :maxlength="NOTEBOOK_PROBLEM_TITLE_MAX_LENGTH"
            :input-props="{ id: 'notebook-problem-title', 'aria-required': true }"
            placeholder="例如：两数之和"
          />
        </NFormItem>
        <NFormItem label="力扣序号（选填）" :label-props="{ for: 'notebook-leetcode-number' }">
          <NInput
            v-model:value="numberText"
            clearable
            placeholder="例如 141，可从题目名自动识别"
            :input-props="{ id: 'notebook-leetcode-number', inputmode: 'numeric' }"
          />
        </NFormItem>
        <NFormItem
          label="力扣超链接"
          :label-props="previewLink ? undefined : { for: 'notebook-problem-url' }"
        >
          <div v-if="previewLink" class="notebook-link-preview">
            <a
              ref="linkAnchor"
              :href="previewLink.url"
              :title="previewLink.text"
              target="_blank"
              rel="noopener noreferrer"
              >{{ previewLink.text }}</a
            >
            <NButton text :disabled="pending" aria-label="修改力扣超链接" @click="editLink">
              修改
            </NButton>
          </div>
          <NInput
            v-else
            ref="urlInput"
            v-model:value="draft.url"
            :input-props="{
              id: 'notebook-problem-url',
              'aria-required': true,
              inputmode: 'url',
              spellcheck: false,
              autocapitalize: 'off',
            }"
            placeholder="粘贴力扣超链接"
            @focus="editingLink = true"
            @blur="editingLink = false"
            @paste="pasteLink"
          />
        </NFormItem>
        <NFormItem
          label="题目类型（选填，最多 3 个）"
          :label-props="{ for: 'notebook-problem-type' }"
        >
          <ProblemTypePicker
            form
            label="选择题目类型"
            :types="types"
            :value="draft.typeIds"
            :create-type="createType"
            :disabled="pending"
            @change="draft.typeIds = $event"
            @creating="creatingType = $event"
          />
        </NFormItem>
        <p v-if="error" class="notebook-form-error" role="alert">{{ error }}</p>
        <footer>
          <NButton :disabled="pending" @click="close">取消</NButton>
          <NButton
            type="primary"
            attr-type="submit"
            :disabled="pending || creatingType"
            :loading="pending"
            >添加</NButton
          >
        </footer>
      </NForm>
    </div>
  </NModal>
</template>

<style scoped src="./notebook-dialog.css"></style>

<style scoped>
.notebook-link-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-width: 0;
  min-height: 38px;
  padding: 0 11px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
}
.notebook-link-preview a {
  min-width: 0;
  overflow: hidden;
  color: #1d4ed8;
  text-decoration: underline;
  text-underline-offset: 3px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notebook-link-preview .n-button {
  flex-shrink: 0;
}
</style>

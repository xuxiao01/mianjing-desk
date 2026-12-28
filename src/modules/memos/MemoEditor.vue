<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { NModal } from 'naive-ui';
import { ChevronDown, ListTodo, ListChecks, Plus, Type, X } from 'lucide-vue-next';
import { useMemoSave, type MemoEditorProps } from './useMemoSave';
import type { Memo } from './memos';
import MemoTaskPicker from './MemoTaskPicker.vue';
import MemoColors from './MemoColors.vue';

const props = defineProps<MemoEditorProps>();
const emit = defineEmits<{ close: [] }>();
const draft = ref<Memo>({
  ...props.initial,
  lines: props.initial.lines.map((line) => ({ ...line })),
});
const created = computed(() => new Date(props.initial.createdAt));
const timestamp = computed(() =>
  created.value.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }),
);
const {
  error,
  conflict,
  latest,
  saving,
  saved,
  finishing,
  changed,
  flush,
  close,
  discard,
  submit,
} = useMemoSave(props, draft, () => emit('close'));
const editor = ref<HTMLElement>();
const picking = ref(false);
const trigger = ref<HTMLButtonElement>();
const pickedId = ref<string>();
const composing = ref(false);
function textChanged() {
  if (!composing.value) changed(false);
}
function dismissPicker(event: Event) {
  if (!(event.target as Element).closest('.memo-task-picker,.task-trigger')) picking.value = false;
}
function pickTask(task: { id: string; title: string }) {
  draft.value.title = task.title;
  changed();
  pickedId.value = task.id;
  picking.value = false;
  editor.value?.querySelector<HTMLInputElement>('.note-title')?.focus();
}
watch(editor, (root) => root?.querySelector<HTMLElement>('.line-text,textarea')?.focus(), {
  flush: 'post',
});
// Both modes share the same lines, so toggling back preserves checkmarks.
const body = computed({
  get: () => draft.value.lines.map((line) => line.text).join('\n'),
  set: (value: string) => {
    const previous = draft.value.lines;
    const lines = value.split('\n');
    let start = 0;
    while (start < previous.length && previous[start].text === lines[start]) start++;
    let end = 0;
    while (
      end < Math.min(lines.length, previous.length) - start &&
      previous[previous.length - 1 - end].text === lines[lines.length - 1 - end]
    )
      end++;
    draft.value.lines = lines.map((text, i) => {
      const old = i >= lines.length - end ? i + previous.length - lines.length : i;
      return {
        text,
        done:
          (i < start || i >= lines.length - end || lines.length === previous.length) &&
          !!previous[old]?.done,
      };
    });
  },
});
async function focusLine(index: number) {
  await nextTick();
  editor.value?.querySelectorAll<HTMLInputElement>('.line-text')[index]?.focus();
}
function addLine(index: number) {
  draft.value.lines.splice(index, 0, { text: '', done: false });
  void focusLine(index);
}
function removeLine(index: number) {
  if (draft.value.lines.length === 1) {
    draft.value.lines = [{ text: '', done: false }];
  } else draft.value.lines.splice(index, 1);
  changed();
  void focusLine(Math.max(0, index - 1));
}
function changeMode(mode: Memo['mode']) {
  draft.value.mode = mode;
  changed();
  if (mode === 'list') void focusLine(0);
  else void nextTick(() => editor.value?.querySelector('textarea')?.focus());
}
function key(event: KeyboardEvent) {
  if (finishing.value || event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') {
    event.stopPropagation();
    if (picking.value) {
      picking.value = false;
      trigger.value?.focus();
    } else void close();
    return;
  }
  if (picking.value) return;
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    if (props.editing) void close();
    else void submit();
    return;
  }
  const input = event.target as HTMLElement;
  if (!input.matches('.line-text')) return;
  const index = Number(input.dataset.index);
  if (event.key === 'Enter') {
    event.preventDefault();
    addLine(index + 1);
  }
  if (event.key === 'Backspace' && !draft.value.lines[index].text && draft.value.lines.length > 1) {
    event.preventDefault();
    removeLine(index);
  }
}
</script>
<template>
  <NModal :show="true" :auto-focus="false" :close-on-esc="false" @update:show="!$event && close()">
    <!-- The modal focus trap looks for a div around the focusable controls. -->
    <div
      ref="editor"
      class="memo-editor"
      role="dialog"
      :aria-busy="saving"
      :inert="finishing || undefined"
      aria-modal="true"
      :aria-label="editing ? '编辑便签' : '写一张便签'"
      @pointerdown="dismissPicker"
      @focusin="dismissPicker"
      @keydown="key"
      @compositionstart="composing = true"
      @compositionend="
        composing = false;
        if (!picking) textChanged();
      "
    >
      <header>
        <input
          v-model="draft.title"
          class="note-title"
          aria-label="便签标题"
          placeholder="标题（可选）"
          @input="
            pickedId = undefined;
            textChanged();
          "
        />
        <button
          ref="trigger"
          class="task-trigger"
          type="button"
          :aria-expanded="picking"
          @click="picking = !picking"
        >
          <ListTodo :size="16" />选子任务<ChevronDown :size="14" />
        </button>
        <button type="button" aria-label="关闭便签" @click="close"><X :size="20" /></button>
      </header>
      <MemoTaskPicker v-if="picking" :selected-id="pickedId" @pick="pickTask" />
      <textarea
        v-if="draft.mode === 'text'"
        v-model="body"
        aria-label="便签正文"
        placeholder="写下你现在想到的事…"
        @input="textChanged"
      />
      <div v-else class="lines">
        <div v-for="(line, index) in draft.lines" :key="index" class="line">
          <input
            v-model="line.done"
            type="checkbox"
            :aria-label="'完成第 ' + (index + 1) + ' 项'"
            @change="changed()"
          />
          <input
            v-model="line.text"
            :data-index="index"
            class="line-text"
            :aria-label="'清单第 ' + (index + 1) + ' 项'"
            placeholder="写一项，回车继续"
            @input="textChanged"
          />
          <button
            type="button"
            :aria-label="'删除第 ' + (index + 1) + ' 项'"
            @click="removeLine(index)"
          >
            <X :size="16" />
          </button>
        </div>
        <button class="append" type="button" @click="addLine(draft.lines.length)">
          <Plus :size="16" />添加一项
        </button>
      </div>

      <div v-if="editing" class="memo-meta">
        <time :datetime="created.toISOString()">创建于 {{ timestamp }}</time>
        <span role="status">{{ saving ? '保存中…' : saved ? '已保存' : '' }}</span>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-if="editing && error && !saving" class="memo-recovery">
        <button v-if="!conflict" type="button" class="retry" @click="flush()">重试</button>
        <button type="button" @click="discard">放弃修改</button>
      </div>
      <section v-if="conflict" class="memo-conflict">
        <details v-if="latest" open>
          <summary>账号中的最新内容</summary>
          <strong>{{ latest.title }}</strong>
          <div v-for="(line, i) in latest.lines" :key="i">
            {{ latest.mode === 'list' ? (line.done ? '☑ ' : '☐ ') : '' }}{{ line.text }}
          </div>
        </details>
        <div class="memo-recovery">
          <button v-if="latest" type="button" @click="submit()">确认覆盖</button>
          <button type="button" @click="submit(true)">另存为新便签</button>
        </div>
      </section>
      <footer :class="{ editing }">
        <div class="modes">
          <button type="button" :aria-pressed="draft.mode === 'list'" @click="changeMode('list')">
            <ListChecks :size="17" />清单
          </button>
          <button type="button" :aria-pressed="draft.mode === 'text'" @click="changeMode('text')">
            <Type :size="16" />文字
          </button>
        </div>
        <MemoColors
          :color="draft.color"
          @pick="
            draft.color = $event;
            changed();
          "
        />
        <button
          v-if="!editing"
          class="save"
          type="button"
          :disabled="saving"
          title="⌘ / Ctrl + Enter"
          @click="submit()"
        >
          {{ saving ? '保存中…' : '贴上去' }}
        </button>
      </footer>
    </div>
  </NModal>
</template>
<style scoped>
.memo-conflict {
  font-size: 13px;
  overflow-wrap: anywhere;
  color: #574529;
}
.memo-conflict details {
  max-height: 125px;
  overflow: auto;
  padding: 8px 12px;
  background: #fff8e6;
  border-radius: 8px;
  white-space: pre-wrap;
}
.memo-recovery {
  display: flex;
  gap: 16px;
  color: #574529;
  font-size: 13px;
}
.memo-recovery button {
  text-decoration: underline;
  padding: 8px 0;
}

.memo-editor {
  position: relative;
  width: min(800px, calc(100vw - 28px));
  max-height: calc(100dvh - 50px);
  display: flex;
  flex-direction: column;
  padding: 22px 24px 20px;
  background: white;
  color: #302b26;
  border-radius: 16px;
  box-shadow: 0 16px 56px #28242222;
  transform: rotate(0deg);
}
header,
footer,
.line,
.modes,
button {
  display: flex;
  align-items: center;
  gap: 6px;
}
header {
  padding-bottom: 10px;
  border-bottom: 1px solid #31241226;
}
input,
textarea,
button {
  min-width: 0;
  color: inherit;
  background: none;
  border: none;
  padding: 0;
  font: inherit;
}
textarea,
input:not([type='checkbox']) {
  outline: none;
  flex: 1;
}
input::placeholder,
textarea::placeholder {
  color: #302b2699;
}
.note-title {
  font-size: 21px;
  font-weight: 650;
}
button {
  padding: 7px;
  justify-content: center;
  min-height: 34px;
  border-radius: 6px;
}
button:hover {
  background: #0000000b;
}
textarea,
.lines {
  margin: 14px 0 18px;
  min-height: 44px;
  flex: 0 1 min(52dvh, 576px);
  overflow: auto;
  overscroll-behavior: contain;
  resize: none;
  line-height: 1.8;
  font-size: 16px;
  scrollbar-width: thin;
}
.line {
  gap: 10px;
}
.line-text {
  height: 36px;
}
.line-text:focus {
  box-shadow: inset 0 -1px #0003;
}
.line input[type='checkbox'] {
  width: 17px;
  height: 17px;
  accent-color: #32302a;
  cursor: pointer;
}
.line input:checked + input {
  text-decoration: line-through;
  color: #302b2699;
}
.append {
  font-size: 14px;
  color: #302b26c7;
  padding-left: 1px;
}
.memo-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  color: #787672;
  font-size: 12px;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
}
footer {
  justify-content: space-between;
  margin-top: 0;
  border-top: 1px solid #31241226;
  padding-top: 16px;
  font-size: 14px;
}
.modes {
  background: #0000000a;
  border-radius: 8px;
  padding: 3px;
  gap: 1px;
}
.modes [aria-pressed='true'] {
  background: #ffffffaf;
  box-shadow: 0 1px 2px #0001;
}
.save {
  color: white;
  background: #222320;
  padding: 0 18px;
  height: 40px;
  font-weight: 600;
}
.save:hover {
  background: #050605;
}
p {
  margin: 0 0 10px;
  color: #8c1d10;
  font-size: 13px;
}
.task-trigger {
  border: 1px solid #dedddb;
  font-size: 13px;
  padding: 7px 10px;
  border-radius: 8px;
  white-space: nowrap;
}
.task-trigger[aria-expanded='true'] {
  background: #f5f5f4;
}
@media (max-width: 520px) {
  .memo-editor {
    padding: 16px;
  }
  .note-title {
    font-size: 17px;
  }
  .task-trigger {
    gap: 4px;
    padding: 6px;
  }
  .task-trigger svg:first-child {
    display: none;
  }
  footer {
    flex-wrap: wrap;
    row-gap: 12px;
    padding-top: 12px;
  }
  footer:not(.editing) .swatches {
    order: -1;
    width: 100%;
  }
  header {
    gap: 2px;
  }

  footer.editing .swatches {
    margin-left: auto;
  }
  .save {
    padding: 0 12px;
  }
  .modes button {
    gap: 4px;
  }
}
@media (max-height: 440px) {
  .memo-editor {
    overflow: auto;
    max-height: 96dvh;
    padding-top: 14px;
  }

  textarea,
  .lines {
    min-height: 86px;
  }
}
</style>

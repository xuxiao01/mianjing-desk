<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NButton } from 'naive-ui';
import { ArrowLeft, Play, Square } from 'lucide-vue-next';
import DataState from '@/shared/components/DataState.vue';
import { useNotebooks } from '../useNotebooks';
import { acmLimits } from './acmProtocol';
import PlaygroundEditor from './PlaygroundEditor.vue';
import { useAcmRunner } from './useAcmRunner';

const exampleCode = [
  "const { readFileSync } = require('fs');",
  "const input = readFileSync(0, 'utf8');",
  'const [a, b] = input.trim().split(/\\s+/).map(Number);',
  '',
  'console.log(a + b);',
  '',
].join('\n');
const exampleInput = '2 3';
const statusLabels = {
  idle: '',
  starting: '正在加载运行环境',
  running: '运行中',
  success: '运行完成',
  error: '运行失败',
  timeout: '运行超时（' + acmLimits.executionMs / 1000 + ' 秒）',
  stopped: '已停止',
};

const route = useRoute();
const selectedId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''));
const {
  notebook,
  loading,
  error: notebookError,
  reload,
} = useNotebooks({ selectedId, includeTypes: false });
const ready = computed(() => Boolean(notebook.value && !notebookError.value));
const returnPath = computed(() =>
  ready.value ? '/notebooks/' + notebook.value!.id : '/notebooks',
);

const code = ref(exampleCode);
const stdin = ref(exampleInput);
const editor = ref<InstanceType<typeof PlaygroundEditor>>();
const editorKey = ref(0);
const { status, output, error, truncated, running, start, stop, reset } = useAcmRunner();

function run() {
  if (ready.value) start({ code: code.value, stdin: stdin.value });
}

function runShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    editor.value?.isComposing() ||
    event.key !== 'Enter' ||
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.shiftKey
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  run();
}

function resetWorkspace() {
  reset();
  code.value = exampleCode;
  stdin.value = exampleInput;
  // Drop the editor's undo history too, including when the browser cache restores this page.
  editorKey.value += 1;
}

watch(ready, (value) => {
  if (!value) resetWorkspace();
});
onMounted(() => window.addEventListener('pagehide', resetWorkspace));
onBeforeUnmount(() => window.removeEventListener('pagehide', resetWorkspace));
</script>

<template>
  <main class="playground-shell" @keydown.capture="runShortcut">
    <header class="playground-header">
      <RouterLink :to="returnPath" class="playground-back">
        <ArrowLeft :size="16" aria-hidden="true" />返回题本
      </RouterLink>
      <div class="playground-heading">
        <h1>JavaScript 练习台</h1>
        <span v-if="ready" class="playground-book" :title="notebook?.name">{{
          notebook?.name
        }}</span>
      </div>
      <NButton
        v-if="ready"
        type="primary"
        class="playground-run"
        :title="running ? '停止运行' : '运行（⌘Enter / Ctrl+Enter）'"
        :aria-keyshortcuts="running ? undefined : 'Control+Enter Meta+Enter'"
        @click="running ? stop() : run()"
      >
        <template #icon>
          <Square v-if="running" :size="15" aria-hidden="true" />
          <Play v-else :size="16" aria-hidden="true" />
        </template>
        {{ running ? '停止' : '运行' }}
      </NButton>
    </header>

    <DataState :loading="loading" :error="notebookError" @retry="reload">
      <div v-if="ready" class="playground-grid">
        <section class="playground-panel playground-code" aria-labelledby="playground-code">
          <div class="playground-panel-bar">
            <h2 id="playground-code" class="playground-file">main.js</h2>
          </div>
          <PlaygroundEditor :key="editorKey" ref="editor" v-model="code" />
        </section>

        <div class="playground-console">
          <section class="playground-panel" aria-labelledby="playground-stdin-label">
            <div class="playground-panel-bar">
              <label id="playground-stdin-label" for="playground-stdin">标准输入</label>
            </div>
            <textarea
              id="playground-stdin"
              v-model="stdin"
              class="playground-stdin"
              spellcheck="false"
              autocapitalize="off"
            ></textarea>
          </section>
          <section class="playground-panel" aria-labelledby="playground-output">
            <div class="playground-panel-bar">
              <h2 id="playground-output">运行结果</h2>
              <span
                class="playground-status"
                :class="{ 'playground-status--error': status === 'error' || status === 'timeout' }"
                role="status"
                >{{ statusLabels[status] }}</span
              >
            </div>
            <div class="playground-result">
              <pre v-if="output" class="playground-output" v-text="output"></pre>
              <p v-if="truncated" class="playground-note">
                输出超过 {{ acmLimits.outputBytes / 1024 }} KiB，已截断
              </p>
              <pre v-if="error" class="playground-error" v-text="error"></pre>
              <p v-else-if="!output && status === 'idle'" class="playground-note">
                运行后在这里查看输出
              </p>
              <p v-else-if="!output && status === 'success'" class="playground-note">暂无输出</p>
            </div>
          </section>
        </div>
      </div>
      <p v-else class="playground-missing" role="status">这个做题本不存在或已被删除</p>
    </DataState>
  </main>
</template>

<style scoped>
.playground-shell {
  --playground-font: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100dvh;
  min-height: 460px;
  padding: 20px 24px 24px;
}
.playground-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
}
.playground-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font-size: 13px;
  white-space: nowrap;
}
.playground-back:hover {
  background: var(--surface-2);
}
.playground-heading {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}
.playground-heading h1 {
  flex-shrink: 0;
  margin: 0;
  color: var(--heading);
  font-size: 21px;
  font-weight: 600;
}
.playground-book {
  overflow: hidden;
  color: var(--muted);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.playground-run {
  min-width: 84px;
  height: 36px;
}
.playground-grid,
.playground-console {
  display: grid;
  gap: 12px;
  min-height: 0;
}
.playground-grid {
  flex: 1;
  grid-template-columns: minmax(0, 1.75fr) minmax(240px, 1fr);
}
.playground-console {
  grid-template-rows: minmax(140px, 0.8fr) minmax(150px, 1.2fr);
  min-width: 0;
}
.playground-panel {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.playground-panel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  border-radius: 7px 7px 0 0;
  background: var(--surface-2);
  color: var(--text);
  font-size: 13px;
}
.playground-panel-bar h2 {
  margin: 0;
  font: inherit;
  font-weight: 600;
}
.playground-panel-bar .playground-file {
  padding-inline-start: 4px;
  font-family: var(--playground-font);
}
.playground-status {
  color: var(--muted);
  font-size: 12px;
  text-align: end;
}
.playground-status--error,
.playground-error {
  color: var(--danger);
}
.playground-stdin {
  width: 100%;
  min-width: 0;
  min-height: 0;
  resize: none;
  border: 0;
  border-radius: 0 0 7px 7px;
  background: transparent;
  color: var(--text);
}
.playground-stdin:focus {
  outline: 1px solid var(--primary-line);
  outline-offset: -1px;
}
.playground-stdin,
.playground-result {
  padding: 12px;
}
.playground-stdin,
.playground-result pre {
  font-family: var(--playground-font);
  font-size: 14px;
  line-height: 1.65;
}
.playground-result {
  min-width: 0;
  overflow: auto;
}
.playground-result pre {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.playground-result .playground-error:not(:first-child) {
  margin-top: 12px;
}
.playground-note,
.playground-missing {
  color: var(--muted);
  font-size: 13px;
}
.playground-note {
  margin: 0;
}
.playground-missing {
  margin: auto;
}
@media (max-width: 760px) {
  .playground-shell {
    height: auto;
    min-height: 100dvh;
    gap: 12px;
    padding: 12px 16px 16px;
  }
  .playground-header {
    gap: 8px;
  }
  .playground-heading {
    display: block;
  }
  .playground-heading h1 {
    font-size: 17px;
  }
  .playground-book {
    display: block;
  }
  .playground-run {
    min-width: 62px;
  }
  .playground-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .playground-code {
    height: clamp(300px, 47dvh, 430px);
  }
  .playground-console {
    grid-template-rows: 144px 188px;
  }
}
</style>

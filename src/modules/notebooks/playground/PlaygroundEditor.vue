<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { basicSetup, EditorView } from 'codemirror';
import { javascript, javascriptLanguage, scopeCompletionSource } from '@codemirror/lang-javascript';

const code = defineModel<string>({ required: true });
const editorHost = ref<HTMLDivElement>();
let editor: EditorView | undefined;

const acmCompletion = javascriptLanguage.data.of({
  autocomplete: scopeCompletionSource({
    __proto__: null,
    console: { __proto__: null, log: console.log, error: console.error },
    process: {
      __proto__: null,
      stdin: { __proto__: null },
      stdout: { __proto__: null, write: () => true },
    },
    require: () => undefined,
    Math,
    JSON,
    Number,
    BigInt,
  }),
});

onMounted(() => {
  editor = new EditorView({
    parent: editorHost.value,
    doc: code.value,
    extensions: [
      basicSetup,
      javascript(),
      acmCompletion,
      EditorView.contentAttributes.of({
        'aria-label': 'JavaScript 代码',
        autocapitalize: 'off',
        spellcheck: 'false',
      }),
      EditorView.updateListener.of(({ docChanged, state }) => {
        if (docChanged) code.value = state.doc.toString();
      }),
    ],
  });
});

onBeforeUnmount(() => editor?.destroy());
defineExpose({ isComposing: () => Boolean(editor?.composing) });
</script>

<template>
  <div ref="editorHost" class="playground-editor"></div>
</template>

<style scoped>
.playground-editor {
  min-width: 0;
  min-height: 0;
}
.playground-editor :deep(.cm-editor) {
  height: 100%;
  font-size: 14px;
}
.playground-editor :deep(.cm-editor.cm-focused) {
  outline: 1px solid var(--primary-line);
  outline-offset: -1px;
}
.playground-editor :deep(.cm-scroller) {
  overflow: auto;
  font-family: var(--playground-font);
  line-height: 1.65;
}
.playground-editor :deep(.cm-content) {
  padding-block: 12px;
}
.playground-editor :deep(.cm-gutters) {
  border-color: var(--line);
  background: var(--surface-2);
  color: var(--muted);
}
.playground-editor :deep(.cm-activeLine),
.playground-editor :deep(.cm-activeLineGutter) {
  background: var(--surface-3);
}
.playground-editor :deep(.cm-tooltip) {
  border-color: var(--line-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
}
.playground-editor :deep(.cm-tooltip-autocomplete ul li[aria-selected]) {
  background: var(--primary-soft);
  color: var(--heading);
}
</style>

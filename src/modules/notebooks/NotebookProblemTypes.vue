<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef } from 'vue';
import { NButton, useDialog, useMessage, type DialogReactive } from 'naive-ui';
import { Plus } from 'lucide-vue-next';
import DataState from '@/shared/components/DataState.vue';
import NotebookNameDialog from './NotebookNameDialog.vue';
import { useNotebooks } from './useNotebooks';
import { NOTEBOOK_TYPE_NAME_MAX_LENGTH, type NotebookProblemType } from './repository';

const {
  loading,
  error,
  reload,
  problemTypes,
  addProblemType,
  renameProblemType,
  removeProblemType,
} = useNotebooks({ typesOnly: true });
const dialog = useDialog();
const message = useMessage();
const layoutConfig = { nameDialogWidth: 400 };
const editor = ref<{ type?: NotebookProblemType } | null>(null);
const confirmation = shallowRef<DialogReactive>();
const createButton = ref<InstanceType<typeof NButton>>();
let returnFocus: HTMLElement | null = null;

function openEditor(event: MouseEvent, type?: NotebookProblemType) {
  returnFocus = event.currentTarget as HTMLElement;
  editor.value = { type };
}

function restoreFocus() {
  void nextTick(() => {
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    else createButton.value?.$el?.focus({ preventScroll: true });
  });
}

function closeEditor() {
  editor.value = null;
  restoreFocus();
}

async function saveName(name: string) {
  const type = editor.value?.type;
  if (type) await renameProblemType(type.id, name);
  else await addProblemType(name);
  closeEditor();
}

function remove(type: NotebookProblemType, event: MouseEvent) {
  if (confirmation.value) return;
  returnFocus = event.currentTarget as HTMLElement;
  confirmation.value = dialog.warning({
    title: '删除题目类型？',
    content: () => {
      const count = problemTypes.value.find((item) => item.id === type.id)?.problemCount ?? 0;
      return `删除“${type.name}”将从 ${count} 道题目中移除此标签，题目和其他标签会保留。`;
    },
    positiveText: '删除',
    negativeText: '取消',
    onAfterLeave: () => {
      confirmation.value = undefined;
      restoreFocus();
    },
    onPositiveClick: async () => {
      try {
        await removeProblemType(type.id);
        return true;
      } catch (failure) {
        message.error((failure as Error).message);
        return false;
      }
    },
  });
}

onBeforeUnmount(() => confirmation.value?.destroy());
</script>

<template>
  <section class="notebook-types" aria-labelledby="notebook-types-heading">
    <header>
      <div>
        <h2 id="notebook-types-heading">算法题类型</h2>
        <p class="storage-hint">保存在云端</p>
      </div>
      <NButton ref="createButton" :disabled="loading || !!error" @click="openEditor($event)">
        <template #icon><Plus :size="16" /></template>新增类型
      </NButton>
    </header>
    <DataState :loading="loading" :error="error" @retry="reload">
      <ul v-if="problemTypes.length" class="type-list">
        <li v-for="type in problemTypes" :key="type.id">
          <span class="type-name">{{ type.name }}</span>
          <div class="type-actions">
            <NButton
              quaternary
              size="small"
              :aria-label="'改名：' + type.name"
              @click="openEditor($event, type)"
            >
              改名
            </NButton>
            <NButton
              quaternary
              size="small"
              type="error"
              :aria-label="'删除：' + type.name"
              @click="remove(type, $event)"
            >
              删除
            </NButton>
          </div>
        </li>
      </ul>
      <p v-else class="empty-types">暂无题目类型</p>
    </DataState>
    <NotebookNameDialog
      v-if="editor"
      kind="problem-type"
      :mode="editor.type ? 'rename' : 'create'"
      :initial-name="editor.type?.name ?? ''"
      :max-name-length="NOTEBOOK_TYPE_NAME_MAX_LENGTH"
      :width="layoutConfig.nameDialogWidth"
      :save="saveName"
      @close="closeEditor"
    />
  </section>
</template>

<style scoped>
.notebook-types {
  margin-top: 20px;
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.notebook-types header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}
.notebook-types h2 {
  margin: 0;
  font-size: 18px;
  overflow-wrap: anywhere;
}
.storage-hint,
.empty-types {
  color: var(--muted);
  font-size: 14px;
}
.storage-hint {
  margin: 4px 0 0;
}
.empty-types {
  margin: 0;
}
.type-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.type-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 44px;
  padding: 6px 0;
  border-top: 1px solid var(--line);
}
.type-name {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 14px;
  line-height: 22px;
}
.type-actions {
  display: flex;
  flex-shrink: 0;
  gap: 4px;
}
</style>

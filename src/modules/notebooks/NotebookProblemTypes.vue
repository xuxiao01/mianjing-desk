<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { NButton, useDialog, useMessage, type DialogReactive } from 'naive-ui';
import { Layers, Plus } from 'lucide-vue-next';
import DataState from '@/shared/components/DataState.vue';
import ManagementPanel from '@/shared/components/ManagementPanel.vue';
import NotebookActions from './NotebookActions.vue';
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
// Keep each dot attached to its type while the list is edited.
const colors = ['#cbbcff', '#91ceff', '#96e3c5', '#ffe28a', '#ffcbd2'];
const typeColors = new Map<string, string>();
watch(
  problemTypes,
  (types) => {
    for (const type of types) {
      if (!typeColors.has(type.id))
        typeColors.set(type.id, colors[typeColors.size % colors.length]!);
    }
  },
  { immediate: true },
);
const dialog = useDialog();
const message = useMessage();
const layoutConfig = { nameDialogWidth: 400 };
const editor = ref<{ type?: NotebookProblemType } | null>(null);
const confirmation = shallowRef<DialogReactive>();
const createButton = ref<InstanceType<typeof NButton>>();
let returnFocus: HTMLElement | null = null;

function openEditor(trigger: HTMLElement, type?: NotebookProblemType) {
  returnFocus = trigger;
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

function remove(type: NotebookProblemType, trigger: HTMLElement) {
  if (confirmation.value) return;
  returnFocus = trigger;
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
  <ManagementPanel title="算法题类型" :count="loading || error ? undefined : problemTypes.length">
    <template #icon><Layers :size="22" aria-hidden="true" /></template>
    <template #action>
      <NButton
        ref="createButton"
        type="primary"
        :disabled="loading || !!error"
        @click="openEditor($event.currentTarget as HTMLElement)"
      >
        <template #icon><Plus :size="17" /></template>新增类型
      </NButton>
    </template>
    <DataState :loading="loading" :error="error" @retry="reload">
      <ul v-if="problemTypes.length" class="type-list">
        <li v-for="type in problemTypes" :key="type.id">
          <span
            class="type-dot"
            aria-hidden="true"
            :style="{ backgroundColor: typeColors.get(type.id) }"
          />
          <span class="type-name">{{ type.name }}</span>
          <NotebookActions
            :name="type.name"
            edit-label="改名"
            @edit="openEditor($event, type)"
            @remove="remove(type, $event)"
          />
        </li>
      </ul>
      <p v-else class="muted">暂无题目类型</p>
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
  </ManagementPanel>
</template>

<style scoped>
.type-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.type-list li {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: 57px;
  padding: 6px 0;
}
.type-list li + li {
  border-top: 1px solid var(--line);
}
.type-dot {
  flex: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
}
.type-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 16px;
  line-height: 1.5;
  font-weight: 500;
  color: var(--heading);
}
</style>

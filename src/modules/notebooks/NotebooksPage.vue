<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NButton, useDialog, useMessage } from 'naive-ui';
import { ArrowLeft, CodeXml, Plus } from 'lucide-vue-next';
import { pageTitle } from '@/shared/brand';
import PageHeading from '@/shared/components/PageHeading.vue';
import DataState from '@/shared/components/DataState.vue';
import NotebookActions from './NotebookActions.vue';
import NotebookNameDialog from './NotebookNameDialog.vue';
import NotebookProblemDialog from './NotebookProblemDialog.vue';
import NotebookProblems from './NotebookProblems.vue';
import { useNotebooks } from './useNotebooks';
import { DEFAULT_NOTEBOOK_COVER, NOTEBOOK_COVERS, type NotebookCover } from './notebookCovers';
import { NOTEBOOK_NAME_MAX_LENGTH, type NotebookProblemInput } from './repository';
import type { NotebookSummary } from '@/modules/personal/api';

const route = useRoute(),
  router = useRouter();
const dialog = useDialog(),
  message = useMessage();
const layoutConfig = reactive({
  cardMinWidth: 240,
  nameDialogWidth: 480,
  problemDialogWidth: 440,
  countDialogWidth: 360,
});
const formConfig = reactive({ maxNameLength: NOTEBOOK_NAME_MAX_LENGTH });
const selectedId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''));
const store = useNotebooks({ selectedId });
const { notebook } = store;
const problemNotebookId = ref('');
type EditorDraft = { initialName: string; cover: NotebookCover } & (
  { mode: 'create' } | { mode: 'rename'; id: string }
);
const editor = ref<EditorDraft | null>(null);
const confirming = ref(false);
const busy = ref(false);
const root = ref<HTMLDivElement>();
let returnFocus: HTMLElement | null = null;
let focusNotebookId = '';
function focusAfterDialog() {
  void nextTick(() => {
    const card = focusNotebookId
      ? root.value?.querySelector<HTMLElement>(`[data-notebook-id="${focusNotebookId}"] a`)
      : null;
    const fallback = root.value?.querySelector<HTMLElement>(
      '.notebook-create-button, .notebook-add-problem, .notebook-back',
    );
    (card || (returnFocus?.isConnected ? returnFocus : fallback))?.focus({ preventScroll: true });
    focusNotebookId = '';
  });
}
function create(event: MouseEvent) {
  returnFocus = event.currentTarget as HTMLElement;
  editor.value = { mode: 'create', initialName: '', cover: DEFAULT_NOTEBOOK_COVER };
}
function edit(item: NotebookSummary, trigger: HTMLElement) {
  returnFocus = trigger;
  editor.value = { mode: 'rename', id: item.id, initialName: item.name, cover: item.cover };
}
function closeEditor() {
  editor.value = null;
  focusAfterDialog();
}
async function saveNotebook(name: string) {
  const draft = editor.value;
  if (busy.value || !draft) return;
  busy.value = true;
  try {
    if (draft.mode === 'create') focusNotebookId = (await store.create(name, draft.cover)).id;
    else await store.update(draft.id, name, draft.cover);
    closeEditor();
    await nextTick();
  } finally {
    busy.value = false;
  }
}
function openProblemEditor(event: MouseEvent) {
  if (!notebook.value) return;
  returnFocus = event.currentTarget as HTMLElement;
  problemNotebookId.value = notebook.value.id;
}
function closeProblemEditor() {
  problemNotebookId.value = '';
  focusAfterDialog();
}
function saveProblem(input: NotebookProblemInput) {
  return store.addProblem(problemNotebookId.value, input);
}
function remove(item: NotebookSummary, trigger: HTMLElement) {
  if (confirming.value || busy.value) return;
  returnFocus = trigger;
  confirming.value = true;
  dialog.warning({
    title: '删除做题本？',
    content: item.problemCount
      ? `删除“${item.name}”及其中的 ${item.problemCount} 道题目后无法恢复。`
      : `删除“${item.name}”后无法恢复。`,
    positiveText: '删除',
    negativeText: '取消',
    onAfterLeave: () => {
      confirming.value = false;
      focusAfterDialog();
    },
    onPositiveClick: async () => {
      if (busy.value) return false;
      busy.value = true;
      try {
        await store.remove(item.id);
        if (selectedId.value === item.id) await router.replace('/notebooks');
        return true;
      } catch (failure) {
        message.error((failure as Error).message);
        return false;
      } finally {
        busy.value = false;
      }
    },
  });
}
watch(
  () => route.fullPath,
  () => {
    editor.value = null;
    problemNotebookId.value = '';
  },
);
watch(
  [selectedId, notebook],
  () => {
    document.title = pageTitle(
      selectedId.value && notebook.value ? notebook.value.name : '算法做题本',
    );
  },
  { immediate: true, flush: 'post' },
);
</script>
<template>
  <div
    ref="root"
    class="notebooks-page"
    :class="{ 'notebooks-page--detail': notebook && !store.error.value }"
    :style="{ '--notebook-card-min-width': layoutConfig.cardMinWidth + 'px' }"
  >
    <template v-if="!selectedId">
      <PageHeading title="算法做题本"
        ><NButton
          class="notebook-create-button"
          type="primary"
          :disabled="store.loading.value || !!store.error.value || busy"
          @click="create"
          ><template #icon><Plus :size="17" /></template>新建做题本</NButton
        ></PageHeading
      >
    </template>
    <template v-else>
      <RouterLink to="/notebooks" class="notebook-back"
        ><ArrowLeft :size="16" aria-hidden="true" />返回做题本</RouterLink
      >
      <PageHeading :title="notebook?.name || '算法做题本'">
        <div v-if="notebook && !store.error.value" class="notebook-detail-actions">
          <NButton
            tag="a"
            :href="
              router.resolve({ name: 'notebook-playground', params: { id: notebook.id } }).href
            "
            target="_blank"
            rel="noopener"
            aria-label="在新标签页打开 JS 练习台"
          >
            <template #icon><CodeXml :size="17" aria-hidden="true" /></template>JS 练习台
          </NButton>
          <NButton
            type="primary"
            class="notebook-add-problem"
            :disabled="busy || confirming"
            @click="openProblemEditor"
          >
            <template #icon><Plus :size="17" /></template>添加题目
          </NButton>
          <NotebookActions
            :name="notebook.name"
            :disabled="busy || confirming"
            @edit="edit(notebook!, $event)"
            @remove="remove(notebook!, $event)"
          />
        </div>
      </PageHeading>
    </template>
    <DataState :loading="store.loading.value" :error="store.error.value" @retry="store.reload">
      <template v-if="selectedId">
        <NotebookProblems
          v-if="notebook"
          :key="notebook.id"
          :notebook="notebook"
          :types="store.problemTypes.value"
          :count-dialog-width="layoutConfig.countDialogWidth"
          :search-blocked="Boolean(problemNotebookId || editor || confirming)"
          :create-type="store.addProblemType"
          :update-problem="store.updateProblem"
          :update-progress="store.updateProblemProgress"
        />
        <section v-else class="notebook-empty notebook-content-empty">
          <p>这个做题本不存在或已被删除</p>
          <RouterLink to="/notebooks" class="notebook-return-link">返回做题本</RouterLink>
        </section>
      </template>
      <div v-else-if="store.items.value.length" class="notebook-grid" aria-label="做题本列表">
        <article
          v-for="item in store.items.value"
          :key="item.id"
          class="notebook-card"
          :data-notebook-id="item.id"
        >
          <RouterLink
            :to="'/notebooks/' + item.id"
            class="notebook-card-link"
            :title="item.name"
            :aria-label="'打开做题本：' + item.name"
          >
            <img
              class="notebook-card-cover"
              :src="NOTEBOOK_COVERS[item.cover].src"
              alt=""
              loading="lazy"
              decoding="async"
            />
            <div class="notebook-card-caption">
              <span class="notebook-card-name">{{ item.name }}</span>
            </div>
          </RouterLink>
          <div class="notebook-card-actions">
            <NotebookActions
              :name="item.name"
              :disabled="busy || confirming"
              @edit="edit(item, $event)"
              @remove="remove(item, $event)"
            />
          </div>
        </article>
      </div>
      <section v-else class="notebook-empty" aria-label="暂无做题本">
        <p>暂无做题本</p>
        <NButton type="primary" @click="create"
          ><template #icon><Plus :size="17" /></template>新建做题本</NButton
        >
      </section>
    </DataState>
    <NotebookProblemDialog
      v-if="problemNotebookId"
      :types="store.problemTypes.value"
      :create-type="store.addProblemType"
      :width="layoutConfig.problemDialogWidth"
      :save="saveProblem"
      @close="closeProblemEditor"
    />
    <NotebookNameDialog
      v-if="editor"
      :key="editor.mode === 'rename' ? editor.id : 'new'"
      :mode="editor.mode"
      :initial-name="editor.initialName"
      :max-name-length="formConfig.maxNameLength"
      :width="layoutConfig.nameDialogWidth"
      :save="saveNotebook"
      @close="closeEditor"
    >
      <template #default="{ pending }">
        <fieldset class="notebook-cover-fields" :disabled="pending">
          <legend>封面</legend>
          <div class="notebook-cover-options">
            <label
              v-for="(cover, id) in NOTEBOOK_COVERS"
              :key="id"
              class="notebook-cover-option"
              :class="{ 'notebook-cover-option--selected': editor.cover === id }"
            >
              <img :src="cover.src" alt="" decoding="async" />
              <span class="notebook-cover-choice-label">
                <input v-model="editor.cover" type="radio" name="notebook-cover" :value="id" />
                {{ cover.label }}
              </span>
            </label>
          </div>
        </fieldset>
      </template>
    </NotebookNameDialog>
  </div>
</template>
<style scoped>
.notebooks-page--detail {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - 48px);
  min-height: 480px;
}
.notebooks-page--detail .notebook-back {
  flex-shrink: 0;
  align-self: flex-start;
  margin-bottom: 10px;
}
.notebooks-page :deep(.page-heading) {
  align-items: flex-start;
  margin-bottom: 24px;
}
.notebooks-page--detail :deep(.page-heading) {
  flex-shrink: 0;
  align-items: center;
  margin-bottom: 16px;
}
.notebooks-page :deep(.page-heading h1) {
  min-width: 0;
  font-size: 24px;
  line-height: 36px;
  font-weight: 600;
  letter-spacing: 0;
  overflow-wrap: anywhere;
}
.notebooks-page :deep(.heading-actions .n-button) {
  font-size: 14px;
  height: 36px;
}
.notebook-detail-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.notebook-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--notebook-card-min-width)), 1fr));
  gap: 20px;
}
.notebook-card {
  position: relative;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  transition: border-color 120ms;
}
.notebook-card:hover {
  border-color: var(--line-strong);
}
.notebook-card-link {
  display: block;
  overflow: hidden;
  border-radius: 7px;
}
.notebook-card-cover {
  display: block;
  width: 100%;
  aspect-ratio: 2.4;
  background: var(--surface-2);
  object-fit: cover;
}
.notebook-card-caption {
  display: flex;
  align-items: center;
  min-height: 56px;
  padding: 10px 54px 10px 16px;
}
.notebook-card-name {
  display: block;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 16px;
  font-weight: 500;
  line-height: 26px;
  color: var(--heading);
}
.notebook-card-actions {
  position: absolute;
  right: 10px;
  bottom: 10px;
}
.notebook-cover-fields {
  min-width: 0;
  margin: 0 0 16px;
  padding: 0;
  border: 0;
}
.notebook-cover-fields legend {
  margin-bottom: 8px;
  padding: 0;
  font-size: 14px;
}
.notebook-cover-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.notebook-cover-option {
  display: block;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface);
  cursor: pointer;
}
.notebook-cover-option:hover,
.notebook-cover-option--selected {
  border-color: var(--primary-line);
  background: var(--surface-2);
}
.notebook-cover-option:focus-within {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
.notebook-cover-option img {
  display: block;
  width: 100%;
  aspect-ratio: 2.4;
  background: var(--surface-2);
  object-fit: cover;
}
.notebook-cover-choice-label {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  color: var(--text);
  font-size: 13px;
  line-height: 20px;
}
.notebook-cover-choice-label input {
  flex-shrink: 0;
  margin: 0;
  accent-color: var(--primary);
}
.notebook-cover-fields:disabled .notebook-cover-option {
  cursor: not-allowed;
}
.notebook-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 20px;
  min-height: 320px;
  padding: 32px 20px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  text-align: center;
}
.notebook-empty p {
  margin: 0;
  font-size: 14px;
  line-height: 24px;
}
.notebook-content-empty {
  min-height: 360px;
}
.notebook-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 16px;
  color: var(--muted);
  font-size: 14px;
  line-height: 24px;
  border-radius: 4px;
}
.notebook-back:hover,
.notebook-return-link {
  color: var(--text);
}
.notebook-return-link {
  font-size: 14px;
  text-decoration: underline;
}
@media (max-width: 760px) {
  .notebooks-page--detail {
    height: auto;
    min-height: 0;
  }
  .notebook-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  .notebooks-page :deep(.page-heading) {
    gap: 12px;
  }
  .notebooks-page--detail :deep(.page-heading) {
    flex-wrap: wrap;
  }
  .notebooks-page--detail :deep(.heading-actions) {
    max-width: 100%;
  }
  .notebook-detail-actions {
    flex-wrap: wrap;
  }
  .notebooks-page :deep(.heading-actions .n-button) {
    padding: 0 12px;
  }
}
</style>

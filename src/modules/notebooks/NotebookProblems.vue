<script setup lang="ts">
import LeetcodeNumberCell from './LeetcodeNumberCell.vue';
import ProblemTypePicker from './ProblemTypePicker.vue';
import { computed, h, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import type { NotebookDetail } from '@/modules/personal/api';
import {
  NButton,
  NConfigProvider,
  NDataTable,
  NEmpty,
  NForm,
  NFormItem,
  NInput,
  NModal,
  useMessage,
} from 'naive-ui';
import type { DataTableColumns } from 'naive-ui';
import { ArrowDownWideNarrow, ChartNoAxesColumn, Hash, Tags, X } from 'lucide-vue-next';
import ListFilterControls from '@/shared/components/ListFilterControls.vue';
import type { ListFilterChip, ListFilterTool } from '@/shared/components/listFilterTypes';
import MasterySelect, { type MasteryOption } from '@/shared/components/MasterySelect.vue';
import MasteryPill from '@/shared/components/MasteryPill.vue';
import SearchHighlight from '@/shared/components/SearchHighlight.vue';
import { highlightTerms } from '@/shared/utils/searchHighlight';
import FrequencyBadge from '@/modules/questions/FrequencyBadge.vue';
import { compactTableTheme, questionTheme } from '@/modules/questions/theme';
import {
  NOTEBOOK_MASTERY_LABELS,
  NOTEBOOK_PRACTICE_COUNT_ERROR,
  type NotebookMastery,
  type NotebookProblem,
  type NotebookProblemType,
  type NotebookProblemPatch,
  type NotebookProgressChange,
} from './repository';

const props = defineProps<{
  notebook: NotebookDetail;
  types: NotebookProblemType[];
  countDialogWidth: number;
  searchBlocked: boolean;
  createType: (name: string) => Promise<string>;
  updateProblem: (
    notebookId: string,
    problemId: string,
    patch: NotebookProblemPatch,
  ) => Promise<void>;
  updateProgress: (
    notebookId: string,
    problemId: string,
    change: NotebookProgressChange,
  ) => Promise<void>;
}>();

interface NotebookRow {
  problem: NotebookProblem;
  number: number;
}

const message = useMessage();
const filters = reactive({ type: '', search: '', count: '', mastery: '', sort: 'entry' });
const controls = ref<InstanceType<typeof ListFilterControls>>();
const table = ref<InstanceType<typeof NDataTable>>();
const filterOpen = ref(false);
const masteryOpen = ref<string>();
const desktop = ref(false);
let desktopQuery: MediaQueryList | undefined;
const openPicker = ref<string>();
const pendingTypes = reactive(new Map<string, string[]>());
async function saveTypes(problem: NotebookProblem, ids: string[]) {
  pendingTypes.set(problem.id, ids);
  const current = pendingTypes.get(problem.id);
  try {
    await props.updateProblem(props.notebook.id, problem.id, { typeIds: ids });
  } catch (error) {
    message.error((error as Error).message);
  } finally {
    if (current === pendingTypes.get(problem.id)) pendingTypes.delete(problem.id);
  }
}
const usedTypes = computed(() => {
  const used = new Set(props.notebook.problems.flatMap((problem) => problem.typeIds));
  return props.types.filter((type) => used.has(type.id));
});
const typeOptions = computed(() => [
  { value: '', label: '全部题目类型' },
  ...usedTypes.value.map(({ id, name }) => ({ value: id, label: name })),
  { value: 'unclassified', label: '未分类' },
]);
const searchTerms = computed(() => highlightTerms(filters.search));
const countOptions = [
  { value: '', label: '全部刷题次数' },
  { value: '0', label: '0 次' },
  { value: '1', label: '1 次' },
  { value: '2', label: '2 次及以上' },
];
const masteryTones = { poor: 'weak', fair: 'uncertain', good: 'known' } as const;
const masteryOptions: MasteryOption[] = [
  { value: '', label: '未标记', tone: 'neutral' },
  ...Object.entries(NOTEBOOK_MASTERY_LABELS).map(([value, label]) => ({
    value,
    label,
    tone: masteryTones[value as NotebookMastery],
  })),
];
const masteryFilterOptions = [
  { value: '', label: '全部掌握程度', tone: 'neutral' as const },
  ...masteryOptions.map((option) => ({ ...option, value: option.value || 'unmarked' })),
];
const sortOptions = [
  { value: 'entry', label: '录入顺序' },
  { value: 'count-desc', label: '次数从多到少' },
  { value: 'count-asc', label: '次数从少到多' },
];
const activeCount = computed(
  () => filters.count && countOptions.find((item) => item.value === filters.count)?.label,
);
const activeMastery = computed(
  () =>
    filters.mastery && masteryFilterOptions.find((item) => item.value === filters.mastery)?.label,
);
const chips = computed<ListFilterChip[]>(() =>
  [
    { key: 'search', label: '关键词', value: filters.search.trim() },
    { key: 'mastery', label: '掌握程度', value: activeMastery.value || '' },
    { key: 'count', label: '刷题次数', value: activeCount.value || '' },
  ].filter((chip) => chip.value),
);
const tools = computed<ListFilterTool[]>(() => [
  {
    key: 'type',
    label: filters.type
      ? typeOptions.value.find((option) => option.value === filters.type)?.label || '题目类型'
      : '题目类型',
    name: '筛选题目类型',
    icon: Tags,
    value: filters.type,
    active: !!filters.type,
    width: 132,
    options: typeOptions.value,
  },
  {
    key: 'mastery',
    label: activeMastery.value || '掌握程度',
    name: '筛选掌握程度',
    icon: ChartNoAxesColumn,
    value: filters.mastery,
    active: !!filters.mastery,
    width: 140,
    options: masteryFilterOptions,
  },
  {
    key: 'count',
    label: activeCount.value || '刷题次数',
    name: '筛选刷题次数',
    icon: Hash,
    value: filters.count,
    active: !!filters.count,
    width: 140,
    options: countOptions,
  },
  {
    key: 'sort',
    label: sortOptions.find((option) => option.value === filters.sort)?.label || '录入顺序',
    name: '排序',
    icon: ArrowDownWideNarrow,
    value: filters.sort,
    active: filters.sort !== 'entry',
    direction:
      filters.sort === 'count-desc' ? 'down' : filters.sort === 'count-asc' ? 'up' : undefined,
    width: 152,
    options: sortOptions,
  },
]);

const rows = computed<NotebookRow[]>(() => {
  const terms = searchTerms.value;
  const results = props.notebook.problems
    .map((problem, index) => ({ problem, number: index + 1 }))
    .filter(({ problem }) => {
      const countGroup = String(Math.min(problem.practiceCount, 2));
      const searchable = problem.title.toLocaleLowerCase() + ' ' + (problem.leetcodeNumber ?? '');
      const matchesType =
        filters.type === 'unclassified'
          ? !problem.typeIds.length
          : problem.typeIds.includes(filters.type);
      return (
        (!filters.type || matchesType || openPicker.value === problem.id) &&
        (!filters.count || filters.count === countGroup) &&
        (!filters.mastery || filters.mastery === (problem.mastery ?? 'unmarked')) &&
        terms.every((term) => searchable.includes(term))
      );
    });
  if (filters.sort === 'entry') return results;
  const direction = filters.sort === 'count-asc' ? 1 : -1;
  return results.sort(
    (a, b) =>
      direction * (a.problem.practiceCount - b.problem.practiceCount) || a.number - b.number,
  );
});

watch(usedTypes, (options) => {
  if (
    filters.type &&
    filters.type !== 'unclassified' &&
    !options.some((type) => type.id === filters.type)
  )
    filters.type = '';
});
watch(
  () => [filters.type, filters.search, filters.count, filters.mastery, filters.sort],
  () => {
    if (desktop.value) table.value?.scrollTo({ top: 0 });
  },
  { flush: 'post' },
);

function selectFilter(key: string, value: string) {
  if (key === 'type' || key === 'count' || key === 'mastery' || key === 'sort')
    filters[key] = value;
}

function removeFilter(key: string) {
  if (key !== 'search' && key !== 'count' && key !== 'mastery') return;
  filters[key] = '';
  void nextTick(() => {
    if (key === 'search') controls.value?.focusSearch();
    else controls.value?.focusTool(key);
  });
}

function clearFilters() {
  Object.assign(filters, { search: '', count: '', mastery: '' });
  void nextTick(() => controls.value?.focusSearch());
}

function filterMasteryTone(value: string) {
  return masteryFilterOptions.find((option) => option.value === value)?.tone ?? 'neutral';
}

const savingRows = reactive(new Set<string>());
async function updateRow(
  problem: NotebookProblem,
  change: NotebookProgressChange,
  target: 'count' | 'mastery',
  restoreMissingFocus = true,
) {
  if (savingRows.has(problem.id)) return false;
  savingRows.add(problem.id);
  if (change.kind === 'increment') incrementPreview.set(problem.id, problem.practiceCount + 1);
  try {
    await props.updateProgress(props.notebook.id, problem.id, change);
  } catch (error) {
    message.error((error as Error).message);
    return false;
  } finally {
    incrementPreview.delete(problem.id);
    savingRows.delete(problem.id);
  }
  if (restoreMissingFocus) {
    void nextTick(() => {
      if (!rows.value.some((row) => row.problem.id === problem.id))
        controls.value?.focusTool(target);
    });
  }
  return true;
}

function increment(problem: NotebookProblem, event: MouseEvent) {
  updateRow(
    problem,
    { kind: 'increment' },
    'count',
    document.activeElement === event.currentTarget,
  );
}

function setMasteryOpen(id: string, open: boolean) {
  if (open) masteryOpen.value = id;
  else if (masteryOpen.value === id) masteryOpen.value = undefined;
}

function shortcut(event: KeyboardEvent) {
  if (
    event.key !== '/' ||
    event.defaultPrevented ||
    event.isComposing ||
    event.repeat ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    props.searchBlocked ||
    countEditor.value ||
    filterOpen.value ||
    masteryOpen.value ||
    openPicker.value
  )
    return;
  if (
    event.target instanceof HTMLElement &&
    (event.target.isContentEditable ||
      event.target.closest(
        'input, textarea, select, [role="textbox"], [role="combobox"], [role="menu"], [aria-modal="true"]',
      ))
  )
    return;
  event.preventDefault();
  controls.value?.focusSearch();
}

function syncDesktop() {
  desktop.value = desktopQuery?.matches ?? false;
}
onMounted(() => {
  if (typeof window.matchMedia === 'function') {
    desktopQuery = window.matchMedia('(min-width: 761px)');
    syncDesktop();
    desktopQuery.addEventListener('change', syncDesktop);
  }
  window.addEventListener('keydown', shortcut);
});
onUnmounted(() => {
  window.removeEventListener('keydown', shortcut);
  desktopQuery?.removeEventListener('change', syncDesktop);
});

// Keep transient button state local to this cell. Sorting and filtering only
// change after the server confirms the new value.
const incrementPreview = reactive(new Map<string, number>());
function CountCell({ problem }: { problem: NotebookProblem }) {
  const count = incrementPreview.get(problem.id) ?? problem.practiceCount;
  return h('div', { class: 'notebook-count-actions' }, [
    h(
      'button',
      {
        type: 'button',
        class: 'cell-edit notebook-count-value',
        title: String(count),
        'aria-label': `修改「${problem.title}」的刷题次数，当前 ${count} 次`,
        disabled: savingRows.has(problem.id),
        onClick: (event: MouseEvent) => editCount(problem, event),
      },
      h(FrequencyBadge, {
        count: count,
        label: `刷题 ${count} 次`,
      }),
    ),
    h(
      NButton,
      {
        size: 'small',
        quaternary: true,
        class: 'notebook-count-add',
        'aria-label': `「${problem.title}」的刷题次数加 1`,
        disabled: savingRows.has(problem.id) || count === Number.MAX_SAFE_INTEGER,
        onClick: (event: MouseEvent) => increment(problem, event),
      },
      { default: () => '+1' },
    ),
  ]);
}

const columns: DataTableColumns<NotebookRow> = [
  {
    title: '序号',
    key: 'number',
    width: 66,
    align: 'center',
    render: (row) => h('span', { class: 'problem-number' }, row.number),
  },
  {
    title: '题目',
    key: 'title',
    minWidth: 260,
    render: ({ problem }) =>
      h(
        'a',
        {
          class: 'notebook-problem-link',
          href: problem.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: problem.title,
        },
        h(SearchHighlight, { text: problem.title, query: searchTerms.value }),
      ),
  },
  {
    title: '题目类型',
    key: 'type',
    width: '26%',
    minWidth: 202,
    render: ({ problem }) =>
      h(ProblemTypePicker, {
        key: problem.id,
        label: '修改「' + problem.title + '」的题目类型',
        value: pendingTypes.get(problem.id) ?? problem.typeIds,
        types: props.types,
        createType: props.createType,
        onChange: (ids: string[]) => saveTypes(problem, ids),
        onOverlay: (open: boolean) => {
          if (open) openPicker.value = problem.id;
          else if (openPicker.value === problem.id) openPicker.value = undefined;
        },
      }),
  },
  {
    title: '刷题次数',
    key: 'count',
    width: 148,
    render: ({ problem }) => h(CountCell, { problem }),
  },
  {
    title: '掌握程度',
    key: 'mastery',
    width: 112,
    render: ({ problem }) =>
      h(MasterySelect, {
        title: problem.title,
        value: problem.mastery ?? '',
        options: masteryOptions,
        save: (value: string) =>
          updateRow(
            problem,
            { kind: 'mastery', mastery: value ? (value as NotebookMastery) : null },
            'mastery',
          ),
        onOverlay: (open: boolean) => setMasteryOpen(problem.id, open),
      }),
  },
  {
    title: '力扣序号',
    key: 'leetcodeNumber',
    width: 122,
    render: ({ problem }) =>
      h(LeetcodeNumberCell, {
        key: problem.id,
        title: problem.title,
        value: problem.leetcodeNumber,
        save: (leetcodeNumber: number | null) =>
          props.updateProblem(props.notebook.id, problem.id, { leetcodeNumber }),
      }),
  },
];

const countEditor = ref<{ problemId: string; trigger: HTMLElement } | null>(null);
const countSaving = computed(
  () => !!countEditor.value && savingRows.has(countEditor.value.problemId),
);
const countDraft = ref('');
const countError = ref('');
const countInput = ref<InstanceType<typeof NInput>>();

async function focusCountInput() {
  await nextTick();
  countInput.value?.focus();
  countInput.value?.select();
}

function editCount(problem: NotebookProblem, event: MouseEvent) {
  countEditor.value = { problemId: problem.id, trigger: event.currentTarget as HTMLElement };
  countDraft.value = String(problem.practiceCount);
  countError.value = '';
  void focusCountInput();
}

function closeCountEditor() {
  if (countSaving.value) return;
  const trigger = countEditor.value?.trigger;
  countEditor.value = null;
  void nextTick(() => {
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else controls.value?.focusTool('count');
  });
}

function cancelWithEscape(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  closeCountEditor();
}

async function saveCount() {
  if (!countEditor.value || countSaving.value) return;
  const { problemId } = countEditor.value;
  const input = countDraft.value.trim();
  if (!/^\d+$/.test(input)) {
    countError.value = NOTEBOOK_PRACTICE_COUNT_ERROR;
    return;
  }
  savingRows.add(problemId);
  try {
    await props.updateProgress(props.notebook.id, problemId, {
      kind: 'count',
      count: Number(input),
    });
  } catch (error) {
    countError.value = (error as Error).message;
    return;
  } finally {
    savingRows.delete(problemId);
  }
  closeCountEditor();
}
</script>

<template>
  <NConfigProvider abstract :theme-overrides="questionTheme">
    <section class="content-panel notebook-problem-panel" aria-label="题目列表">
      <ListFilterControls
        ref="controls"
        :search="filters.search"
        :chips="chips"
        :tools="tools"
        search-placeholder="搜索题目名称或力扣序号…"
        @search="filters.search = $event"
        @select="selectFilter"
        @remove="removeFilter"
        @clear="clearFilters"
        @overlay="filterOpen = $event"
      >
        <template #option="{ tool, option }">
          <MasteryPill
            v-if="tool.key === 'mastery' && option.value"
            :label="option.label"
            :tone="filterMasteryTone(option.value)"
          />
          <span v-else>{{ option.label }}</span>
        </template>
      </ListFilterControls>
      <NDataTable
        ref="table"
        class="notebook-problems"
        aria-label="刷题进度"
        :theme-overrides="compactTableTheme"
        :flex-height="desktop"
        :columns="columns"
        :data="rows"
        :row-key="(row: NotebookRow) => row.problem.id"
        :bordered="false"
        :scroll-x="920"
      >
        <template #empty>
          <NEmpty :description="notebook.problems.length ? '没有符合条件的题目' : '暂无题目'">
            <template v-if="notebook.problems.length && !chips.length" #extra>
              <NButton size="small" @click="filters.type = ''">查看全部题目</NButton>
            </template>
          </NEmpty>
        </template>
      </NDataTable>
      <NModal
        v-if="countEditor"
        :show="true"
        :auto-focus="false"
        :mask-closable="false"
        :close-on-esc="false"
        @after-enter="focusCountInput"
      >
        <div
          class="notebook-dialog"
          :style="{ '--notebook-dialog-width': countDialogWidth + 'px' }"
          role="dialog"
          aria-modal="true"
          aria-label="修改刷题次数"
          @keydown.esc="cancelWithEscape"
        >
          <header>
            <h2>修改刷题次数</h2>
            <button
              type="button"
              class="icon-button"
              aria-label="关闭"
              :disabled="countSaving"
              @click="closeCountEditor"
            >
              <X :size="20" aria-hidden="true" />
            </button>
          </header>
          <NForm :disabled="countSaving" @submit.prevent="saveCount">
            <NFormItem label="刷题次数" :label-props="{ for: 'notebook-practice-count' }">
              <NInput
                ref="countInput"
                v-model:value="countDraft"
                :input-props="{
                  id: 'notebook-practice-count',
                  inputmode: 'numeric',
                  'aria-required': true,
                  'aria-invalid': Boolean(countError),
                  'aria-describedby': countError ? 'notebook-count-error' : undefined,
                }"
              />
            </NFormItem>
            <p v-if="countError" id="notebook-count-error" class="notebook-form-error" role="alert">
              {{ countError }}
            </p>
            <footer>
              <NButton :disabled="countSaving" @click="closeCountEditor">取消</NButton>
              <NButton type="primary" attr-type="submit" :loading="countSaving">保存</NButton>
            </footer>
          </NForm>
        </div>
      </NModal>
    </section>
  </NConfigProvider>
</template>

<style scoped src="./notebook-dialog.css"></style>

<style scoped>
.notebook-problem-panel {
  container-type: inline-size;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  font-size: 14px;
}
.notebook-problems {
  flex: 1;
  min-height: 0;
}
.notebook-problems :deep(.problem-number) {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.notebook-problems :deep(.notebook-problem-link) {
  display: -webkit-box;
  overflow: hidden;
  border-radius: 4px;
  color: #1d4ed8;
  font-size: 16px;
  font-weight: 500;
  line-height: 24px;
  overflow-wrap: anywhere;
  text-underline-offset: 3px;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.notebook-problems :deep(.notebook-problem-link:hover) {
  text-decoration: underline;
}
.notebook-problems :deep(.notebook-problem-link:focus-visible) {
  outline-offset: 1px;
}
.notebook-problems :deep(.notebook-count-actions) {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.notebook-problems :deep(.cell-edit) {
  min-height: 36px;
  margin-left: -7px;
  padding: 4px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}
.notebook-problems :deep(.cell-edit:hover:not(:disabled)) {
  border-color: var(--line-strong);
  background: var(--surface-2);
}
.notebook-problems :deep(.notebook-count-value) {
  min-width: 0;
  overflow: hidden;
}
.notebook-problems :deep(.notebook-count-add) {
  flex-shrink: 0;
  min-width: 36px;
  min-height: 36px;
}
.notebook-problems :deep(.mastery-badge) {
  height: 28px;
  padding: 3px 10px;
  font-size: 16px;
  line-height: 22px;
}
@media (max-width: 760px) {
  .notebook-problems {
    flex: none;
  }
}
</style>

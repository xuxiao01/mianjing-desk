<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { NButton, NPagination, useDialog, useMessage } from 'naive-ui';
import {
  Archive,
  Cloud,
  ArrowDownWideNarrow,
  ChevronDown,
  Monitor,
  Plus,
  Search,
  X,
  Undo2,
} from 'lucide-vue-next';
import MemoArchive from './MemoArchive.vue';
import MemoCard from './MemoCard.vue';
import MemoEditor from './MemoEditor.vue';
import BoardMascot from './BoardMascot.vue';
import { createMemo, memoKey, memoStore, reorder, type Memo } from './memos';
import { matchesMemo, useMemoPages } from './useMemoPages';
import { memoApi } from './memoApi';
import { useMemoSort } from './useMemoSort';
import './board.css';

const props = defineProps<{ scope: 'local' | number }>();
const message = useMessage();
const dialog = useDialog();
const all = ref<Memo[]>([]);
const items = computed(() => all.value.filter((m) => m.archivedAt === undefined));
const localArchive = computed(() =>
  all.value
    .filter((m): m is Memo & { archivedAt: number } => m.archivedAt !== undefined)
    .sort((a, b) => b.archivedAt - a.archivedAt),
);
const showArchive = ref(false);
const key = memoKey('local');
const store = props.scope === 'local' ? memoStore(key) : null;
const localError = ref('');
const editor = ref<{ initial: Memo; editing: boolean }>();
const removed = ref<{ memo: Memo; index: number }>();
const mascot = ref<InstanceType<typeof BoardMascot>>();
const {
  sortMode,
  manual,
  query,
  term,
  canMove,
  total,
  cloud,
  params,
  page,
  pageSize,
  pageCount,
  offset,
  pageItems,
  locate,
} = useMemoPages(items, props.scope, showArchive);
const loading = computed(() => cloud?.board.isPending.value ?? false);
const busy = computed(() => cloud?.busy.value ?? false);
const problem = computed(() => cloud?.board.error.value?.message ?? localError.value);
const archived = computed(() =>
  cloud
    ? (cloud.archive.data.value?.items ?? []).filter(
        (memo): memo is typeof memo & { archivedAt: number } => memo.archivedAt !== undefined,
      )
    : localArchive.value,
);
const archivePage = cloud?.archivePage ?? ref(1);
const archiveSize = cloud?.archiveSize ?? 12;
const archiveTotal = computed(() => cloud?.archive.data.value?.total ?? 0);

const { grid, ordered, active, floating, start, track, drop, cancel } = useMemoSort(
  pageItems,
  move,
);
const heading = ref<HTMLElement>();
const searching = ref(false);
const input = ref<HTMLInputElement>();
watch([page, pageSize, term, sortMode, pageItems], cancel);

function toggleSearch() {
  if (searching.value || query.value) {
    query.value = '';
    searching.value = false;
  } else {
    searching.value = true;
    void nextTick(() => input.value?.focus());
  }
}
function clearSearch() {
  query.value = '';
  void nextTick(() => input.value?.focus());
}
function changePage(value: number) {
  page.value = value;
  void nextTick(() => heading.value?.scrollIntoView?.({ block: 'start' }));
}
let undoTimer: number;
let stale = false;

function load() {
  cancel();
  if (cloud) {
    void cloud.board.refetch();
    return;
  }
  if (!store) return;
  try {
    all.value = store.read();
    removed.value = undefined;
    localError.value = '';
    stale = false;
  } catch {
    localError.value = '无法读取本地便签，请检查浏览器存储设置。已有数据未被覆盖。';
  }
}
function onStorage(event: StorageEvent) {
  if (event.key !== key && event.key !== null) return;
  if (editor.value) stale = true;
  else load();
}
if (store) {
  load();
  window.addEventListener('storage', onStorage);
}
onBeforeUnmount(() => {
  window.removeEventListener('storage', onStorage);
  window.clearTimeout(undoTimer);
});

function close() {
  editor.value = undefined;
  if (stale) load();
}
function commit(visible: Memo[], history: Memo[] = archived.value) {
  if (!store) throw new Error('当前账号不使用本地存储');
  const next = [...visible, ...history];
  try {
    store.write(next);
  } catch (error) {
    if (error instanceof DOMException)
      throw new Error('保存失败，请检查浏览器存储权限和剩余空间。');
    throw error;
  }
  all.value = next;
}
function apply(next: Memo[], history?: Memo[]) {
  try {
    commit(next, history);
    return true;
  } catch (error) {
    message.error((error as Error).message);
    return false;
  }
}
function complete(memo: Memo) {
  return memo.mode === 'list' && memo.lines.every((line) => line.done);
}
function writeMemo() {
  editor.value = { initial: createMemo('', '', undefined, 'list'), editing: false };
}

const revealId = ref('');
watch(
  [revealId, pageItems, loading],
  () => {
    if (!revealId.value || loading.value) return;
    const index = pageItems.value.findIndex((m) => m.id === revealId.value);
    revealId.value = '';
    grid.value?.children[index]?.scrollIntoView?.({ block: 'nearest' });
  },
  { flush: 'post' },
);
function reveal(id: string, target?: number) {
  if (target !== undefined) page.value = target;
  else locate(id);
  revealId.value = id;
}

async function save(memo: Memo, original?: Memo) {
  let saved = memo;
  if (cloud) {
    saved = await cloud.write(() =>
      original ? memoApi.edit(original, memo) : memoApi.create(memo),
    );
  } else if (original) {
    commit(items.value.map((item) => (item.id === original.id ? memo : item)));
  } else {
    saved = { ...memo, createdAt: memo.updatedAt };
    commit([saved, ...items.value]);
  }
  if (!original) {
    query.value = '';
    searching.value = false;
    changePage(1);
  }
  if (complete(memo) && (!original || !complete(original))) mascot.value?.cheer();
  else if (!original) mascot.value?.jump();
  return saved;
}

async function remoteAction<T>(action: () => Promise<T>) {
  if (!cloud || busy.value) return;
  try {
    return await cloud.write(action);
  } catch (error) {
    message.error((error as Error).message);
    return undefined;
  }
}
async function change(memo: Memo, changes: Partial<Memo>) {
  const updated = { ...memo, ...changes, updatedAt: Date.now() };
  const saved = cloud
    ? await remoteAction(() => memoApi.edit(memo, updated))
    : apply(items.value.map((item) => (item.id === memo.id ? updated : item)));
  if (saved && !complete(memo) && complete(updated)) mascot.value?.cheer();
}
function toggle(memo: Memo, index: number) {
  return change(memo, {
    lines: memo.lines.map((line, i) => (i === index ? { ...line, done: !line.done } : line)),
  });
}
async function move(from: number, to: number) {
  if (!canMove.value || busy.value) return;
  const target = offset.value + to;
  const crossing = to < 0 || to >= pageItems.value.length;
  if (cloud) {
    const memo = pageItems.value[from];
    if (!memo || target < 0 || target >= total.value) return;
    const moved = await remoteAction(() => memoApi.move(memo, target));
    if (moved && crossing) reveal(moved.id, Math.floor(moved.position / pageSize.value) + 1);
    return;
  }
  const next = reorder(items.value, offset.value + from, target);
  if (next !== items.value && apply(next) && crossing) reveal(next[target].id);
}
async function peel(memo: Memo) {
  const index = items.value.findIndex((item) => item.id === memo.id);
  let torn: Memo;
  if (cloud) {
    const saved = await remoteAction(() => memoApi.archive(memo));
    if (!saved) return;
    torn = saved;
  } else {
    if (index < 0) return;
    torn = { ...memo, archivedAt: Date.now() };
    if (
      !apply(
        items.value.filter((item) => item.id !== memo.id),
        [torn, ...archived.value],
      )
    )
      return;
  }
  removed.value = { memo: torn, index };
  window.clearTimeout(undoTimer);
  undoTimer = window.setTimeout(() => {
    removed.value = undefined;
  }, 6000);
}
async function restore(id: string, undo = false) {
  const entry = removed.value;
  const memo = undo ? entry?.memo : archived.value.find((item) => item.id === id);
  if (!memo || memo.id !== id) return;
  if (cloud) {
    const restored = await remoteAction(() => memoApi.restore(memo, undo ? 'original' : 'first'));
    if (!restored) return;
    if (term.value && !matchesMemo(restored, term.value)) {
      query.value = '';
      await nextTick();
    }
    const search = params.value;
    try {
      const target = await cloud.findPage(restored, search);
      if (search === params.value) reveal(id, target);
    } catch {
      message.warning('便签已贴回，暂时无法定位，请刷新列表');
    }
  } else {
    const next = [...items.value];
    const restored = { ...memo };
    delete restored.archivedAt;
    next.splice(undo && entry ? entry.index : 0, 0, restored);
    if (
      !apply(
        next,
        archived.value.filter((item) => item.id !== id),
      )
    )
      return;
    reveal(id);
  }
  if (removed.value?.memo.id === id) removed.value = undefined;
  if (showArchive.value) {
    showArchive.value = false;
    message.success(manual.value ? '已贴回第一张' : '已按创建时间贴回');
  }
}
function confirmDelete(memo: Memo) {
  dialog.warning({
    title: '永久删除这张便签？',
    content: '删除后无法恢复。',
    positiveText: '永久删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      if (!archived.value.some((item) => item === memo)) return;
      if (cloud) {
        if ((await remoteAction(() => memoApi.remove(memo))) === undefined) return false;
      } else if (
        !apply(
          items.value,
          archived.value.filter((item) => item.id !== memo.id),
        )
      )
        return false;
      if (removed.value?.memo.id === memo.id) removed.value = undefined;
    },
  });
}
function freezeSlot(element: Element) {
  const slot = element as HTMLElement;
  Object.assign(slot.style, {
    width: slot.offsetWidth + 'px',
    left: slot.offsetLeft + 'px',
    top: slot.offsetTop + 'px',
  });
}
</script>

<template>
  <section class="memo-board" aria-label="备忘录">
    <header ref="heading" class="memo-heading">
      <h1>备忘录</h1>
      <span v-if="!problem && !loading" class="memo-count" aria-live="polite">{{ total }} 张</span>
      <label
        v-if="!problem"
        class="memo-sort"
        :title="manual ? '手动排序' : '按创建时间，最新优先'"
      >
        <ArrowDownWideNarrow :size="16" />
        <span>{{ manual ? '手动排序' : '最新优先' }}</span>
        <ChevronDown :size="13" />
        <select v-model="sortMode" aria-label="便签排序">
          <option value="newest">最新优先</option>
          <option value="manual">手动排序</option>
        </select>
      </label>
      <div v-if="!problem" class="memo-search" :class="{ expanded: searching || query }">
        <Search :size="16" aria-hidden="true" />
        <input
          ref="input"
          v-model="query"
          aria-label="搜索便签"
          maxlength="1000"
          placeholder="搜索便签"
          @keydown.esc="clearSearch"
        />
        <button v-if="query" type="button" aria-label="清空搜索框" @click="clearSearch">
          <X :size="15" />
        </button>
      </div>
      <div class="memo-actions">
        <button
          v-if="!problem"
          type="button"
          class="search-toggle"
          :aria-expanded="!!(searching || query)"
          :aria-label="searching || query ? '收起搜索' : '搜索便签'"
          @click="toggleSearch"
        >
          <X v-if="searching || query" :size="17" /><Search v-else :size="17" />
        </button>
        <button
          class="open-archive"
          aria-label="已撕下"
          title="已撕下"
          type="button"
          :disabled="!!problem || busy || loading"
          @click="showArchive = true"
        >
          <Archive :size="17" />已撕下
        </button>
        <NButton
          class="write-memo"
          type="primary"
          :disabled="!!problem || busy || loading"
          @click="writeMemo"
        >
          <template #icon><Plus :size="17" /></template>写一张
        </NButton>
      </div>
    </header>
    <div v-if="problem" class="board-empty" role="alert">
      {{ problem }}<button type="button" @click="load">重新读取</button>
    </div>
    <div v-else-if="loading" class="board-empty" role="status">正在读取便签…</div>
    <template v-else>
      <div
        ref="grid"
        :inert="busy"
        class="memo-grid"
        :class="{ sorting: active }"
        @pointermove="track"
        @pointerup="drop"
        @pointercancel="cancel"
        @lostpointercapture.self="cancel"
      >
        <TransitionGroup
          :key="[page, pageSize, sortMode, term].join(':')"
          name="paper"
          @before-leave="freezeSlot"
        >
          <div
            v-for="(memo, index) in ordered"
            :key="memo.id"
            class="memo-slot"
            :class="{ moving: active?.id === memo.id }"
          >
            <MemoCard
              :style="active?.id === memo.id ? floating : undefined"
              :memo="memo"
              :first="offset + index === 0"
              :last="offset + index === total - 1"
              :manual="canMove"
              @drag="start($event, index)"
              @edit="editor = { initial: memo, editing: true }"
              @toggle="toggle(memo, $event)"
              @move="move(index, index + $event)"
              @pick="change(memo, { color: $event })"
              @peel="peel(memo)"
            />
          </div>
        </TransitionGroup>
      </div>
      <div v-if="term && !total" class="board-empty" role="status">
        没有找到相关便签
        <button type="button" @click="clearSearch">清空搜索</button>
      </div>
      <div v-else-if="!total" class="board-empty">
        <button type="button" @click="writeMemo">
          <Plus :size="23" />贴下今天的第一张便利贴吧！
        </button>
      </div>
      <nav v-if="pageCount > 1" class="memo-pagination" aria-label="备忘录分页">
        <span>{{ term ? '匹配' : '共' }} {{ total }} 张</span>
        <NPagination
          :page="page"
          :page-size="pageSize"
          :item-count="total"
          :page-slot="5"
          @update:page="changePage"
        />
      </nav>
    </template>
    <footer class="memo-bottom">
      <span v-if="cloud"
        ><Cloud :size="14" />{{
          problem ? '账号便签加载失败' : busy ? '正在保存…' : '保存在当前账号'
        }}</span
      >
      <span v-else><Monitor :size="14" />仅保存在此浏览器</span><BoardMascot ref="mascot" />
    </footer>
  </section>
  <MemoArchive
    v-model:show="showArchive"
    v-model:page="archivePage"
    :memos="archived"
    :page-size="archiveSize"
    :total="archiveTotal"
    :busy="busy"
    :loading="cloud?.archive.isPending.value"
    :error="cloud?.archive.error.value?.message"
    @retry="cloud?.archive.refetch()"
    @restore="restore"
    @delete="confirmDelete"
  />
  <div v-if="removed && !showArchive" class="memo-undo" role="status">
    已撕下便签<button type="button" :disabled="busy" @click="restore(removed.memo.id, true)">
      <Undo2 :size="15" />撤销
    </button>
  </div>
  <MemoEditor
    v-if="editor"
    :initial="editor.initial"
    :editing="editor.editing"
    :save="save"
    @close="close"
  />
</template>

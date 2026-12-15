import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import type { Memo } from './memos';

import { useCloudMemos } from './useCloudMemos';
import type { MemoSearch } from './memoApi';

export function matchesMemo(memo: Memo, term: string) {
  return (
    memo.title.toLowerCase().includes(term) ||
    memo.lines.some((line) => line.text.toLowerCase().includes(term))
  );
}

export function useMemoPages(
  items: Ref<Memo[]>,
  scope: number | 'local',
  showArchive: Ref<boolean>,
) {
  const mobile = window.matchMedia?.('(max-width: 760px)');
  const pageSize = ref(mobile?.matches ? 6 : 12);
  const page = ref(1);
  const sortMode = ref<'newest' | 'manual'>('newest');
  const manual = computed(() => sortMode.value === 'manual');
  const query = ref('');
  const term = computed(() => query.value.trim().toLowerCase());
  const canMove = computed(() => manual.value && !term.value);

  const params = computed<MemoSearch>(() => ({
    page: page.value,
    pageSize: pageSize.value,
    sort: sortMode.value,
    keyword: term.value,
    archived: false,
  }));
  const cloud = scope === 'local' ? null : useCloudMemos(scope, params, showArchive);

  // Sort a copy so switching views never changes the persisted manual order.
  const sorted = computed(() =>
    manual.value ? items.value : [...items.value].sort((a, b) => b.createdAt - a.createdAt),
  );
  const matches = computed(() => {
    const needle = term.value;
    if (!needle) return sorted.value;
    return sorted.value.filter((memo) => matchesMemo(memo, needle));
  });
  const total = computed(() =>
    cloud ? (cloud.board.data.value?.total ?? 0) : matches.value.length,
  );
  const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)));
  const offset = computed(() => (page.value - 1) * pageSize.value);
  const pageItems = computed<Memo[]>(() =>
    cloud
      ? (cloud.board.data.value?.items ?? [])
      : matches.value.slice(offset.value, offset.value + pageSize.value),
  );
  watch(
    [term, sortMode],
    () => {
      page.value = 1;
    },
    { flush: 'sync' },
  );
  watch([pageCount, () => cloud?.board.data.value], ([count, data]) => {
    if (!cloud || data) page.value = Math.min(page.value, count);
  });

  function resize(event: MediaQueryListEvent) {
    const first = offset.value;
    pageSize.value = event.matches ? 6 : 12;
    page.value = Math.floor(first / pageSize.value) + 1;
  }
  mobile?.addEventListener('change', resize);
  onBeforeUnmount(() => mobile?.removeEventListener('change', resize));

  function locate(id: string) {
    let index = matches.value.findIndex((m) => m.id === id);
    if (index < 0 && term.value) {
      query.value = '';
      index = matches.value.findIndex((m) => m.id === id);
    }
    if (index < 0) return;
    page.value = Math.floor(index / pageSize.value) + 1;
  }

  return {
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
  };
}

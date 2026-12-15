import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { queryClient } from '@/app/query-client';
import { ApiError } from '@/shared/api/http';
import { memoApi, type CloudMemo, type MemoSearch } from './memoApi';

function usePage(scope: number, params: Ref<MemoSearch>, enabled: Ref<boolean>) {
  return useQuery(
    {
      queryKey: computed(() => ['mianjing', 'personal', scope, 'memos', params.value] as const),
      queryFn: ({ signal, queryKey }) => memoApi.list(queryKey[4], signal),
      enabled,
      staleTime: 0,
      networkMode: 'always',
      gcTime: 0,
      refetchOnWindowFocus: true,
    },
    queryClient,
  );
}

export function useCloudMemos(scope: number, params: Ref<MemoSearch>, showArchive: Ref<boolean>) {
  const archivePage = ref(1);
  const archiveSize = 12;
  const board = usePage(scope, params, ref(true));
  const archive = usePage(
    scope,
    computed(() => ({
      page: archivePage.value,
      pageSize: archiveSize,
      keyword: '',
      sort: 'newest',
      archived: true,
    })),
    showArchive,
  );
  const busy = ref(false);
  const lifetime = new AbortController();
  onBeforeUnmount(() => lifetime.abort());
  watch(showArchive, (open) => {
    if (!open) archivePage.value = 1;
  });
  watch(archive.data, (data) => {
    if (data)
      archivePage.value = Math.min(
        archivePage.value,
        Math.max(1, Math.ceil(data.total / archiveSize)),
      );
  });

  async function write<T>(action: () => Promise<T>) {
    if (busy.value || lifetime.signal.aborted) throw new Error('请稍后再试');
    busy.value = true;
    try {
      const result = await action();
      if (!lifetime.signal.aborted) await refresh();
      return result;
    } catch (error) {
      if (
        !lifetime.signal.aborted &&
        error instanceof ApiError &&
        [0, 404, 409].includes(error.status)
      )
        await refresh();
      throw error;
    } finally {
      busy.value = false;
    }
  }

  async function refresh() {
    // A reorder or removal can change the versions of every following row.
    await queryClient.invalidateQueries({ queryKey: ['mianjing', 'personal', scope, 'memos'] });
  }

  // Drawer restores preserve createdAt. Find the correct page without downloading the board.
  async function findPage(memo: CloudMemo, search: MemoSearch) {
    if (search.sort === 'manual' && !search.keyword)
      return Math.floor(memo.position / search.pageSize) + 1;
    const current = board.data.value ?? (await board.refetch()).data;
    if (!current) throw new Error('列表暂不可用');
    if (current.items.some((item) => item.id === memo.id)) return current.page;
    let low = 1;
    let high = Math.ceil(current.total / search.pageSize);
    while (low <= high && !lifetime.signal.aborted) {
      const page = Math.floor((low + high) / 2);
      const { items } = await memoApi.list({ ...search, page }, lifetime.signal);
      if (items.some((item) => item.id === memo.id)) return page;
      const first = items[0];
      if (!first) break;
      const earlier =
        search.sort === 'manual'
          ? memo.position < first.position
          : memo.createdAt > first.createdAt ||
            (memo.createdAt === first.createdAt && memo.id < first.id);
      if (earlier) high = page - 1;
      else low = page + 1;
    }
    throw new Error('便签位置已变化');
  }
  return { board, archive, archivePage, archiveSize, busy, write, findPage };
}

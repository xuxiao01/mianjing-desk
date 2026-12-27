import { useQuery } from '@tanstack/vue-query';
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  toValue,
  watch,
  type MaybeRefOrGetter,
} from 'vue';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import {
  personalApi,
  personalKeys,
  type NotebookDetail,
  type NotebookSummary,
} from '@/modules/personal/api';
import { personalScope, requirePersonalScope } from '@/modules/personal/access';
import { ApiError } from '@/shared/api/http';
import type { NotebookCover } from './notebookCovers';
import {
  createNotebookRepository,
  NOTEBOOK_STORAGE_KEY,
  type Notebook,
  type NotebookCollection,
  type NotebookProblem,
  type NotebookProblemInput,
  type NotebookProblemPatch,
  type NotebookProgressChange,
} from './repository';

interface NotebookQueryOptions {
  selectedId?: MaybeRefOrGetter<string>;
  typesOnly?: boolean;
  includeTypes?: boolean;
}

const empty: NotebookCollection = { version: 2, items: [], problemTypes: [] };
const notebookIdFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function summary(book: Notebook): NotebookSummary {
  return {
    id: book.id,
    name: book.name,
    cover: book.cover,
    createdAt: book.createdAt,
    problemCount: book.problems.length,
  };
}

export function useNotebooks(options: NotebookQueryOptions = {}) {
  const repository = createNotebookRepository();
  const local = shallowRef(empty);
  const localError = ref<Error | null>(null);
  const selectedId = computed(() => toValue(options.selectedId) ?? '');
  const cloud = computed(() => typeof personalScope.value === 'number');
  const wantsTypes = computed(
    () => options.typesOnly || (selectedId.value && options.includeTypes !== false),
  );

  const list = useQuery(
    {
      queryKey: computed(() => personalKeys.notebooks(personalScope.value)),
      queryFn: ({ signal }) => personalApi.notebooks(signal),
      enabled: computed(() => cloud.value && !options.typesOnly && !selectedId.value),
    },
    queryClient,
  );
  const detail = useQuery(
    {
      queryKey: computed(() => personalKeys.notebook(personalScope.value, selectedId.value)),
      queryFn: async ({ queryKey, signal }) => {
        const id = queryKey[4];
        if (!notebookIdFormat.test(id)) return null;
        try {
          return await personalApi.notebook(id, signal);
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 404) return null;
          throw failure;
        }
      },
      enabled: computed(() => cloud.value && !options.typesOnly && !!selectedId.value),
    },
    queryClient,
  );
  const types = useQuery(
    {
      queryKey: computed(() => personalKeys.types(personalScope.value)),
      queryFn: ({ signal }) => personalApi.types(signal),
      enabled: computed(() => cloud.value && !!wantsTypes.value),
    },
    queryClient,
  );

  const localItems = computed(() =>
    [...local.value.items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
  );
  const items = computed(() =>
    cloud.value ? (list.data.value ?? []) : localItems.value.map(summary),
  );
  const notebook = computed(() => {
    if (cloud.value) return detail.data.value;
    const book = local.value.items.find((item) => item.id === selectedId.value);
    return book && { ...summary(book), problems: book.problems };
  });
  const problemTypes = computed(() =>
    cloud.value
      ? (types.data.value ?? [])
      : local.value.problemTypes.map((type) => ({
          ...type,
          problemCount: local.value.items.reduce(
            (total, book) =>
              total + book.problems.filter((problem) => problem.typeIds.includes(type.id)).length,
            0,
          ),
        })),
  );
  const active = computed(() =>
    options.typesOnly
      ? [types]
      : selectedId.value
        ? wantsTypes.value
          ? [detail, types]
          : [detail]
        : [list],
  );
  const loading = computed(
    () =>
      cloud.value && active.value.some((query) => query.isPending.value && !query.isError.value),
  );
  const error = computed(() =>
    cloud.value
      ? (active.value.find((query) => query.isError.value)?.error.value ?? null)
      : localError.value,
  );

  function readLocal() {
    try {
      local.value = repository.read();
      localError.value = null;
    } catch (failure) {
      localError.value = failure as Error;
    }
  }

  function reload() {
    if (cloud.value) return Promise.all(active.value.map((query) => query.refetch()));
    if (personalScope.value === 'local') readLocal();
  }

  function sync(event: StorageEvent) {
    if (
      personalScope.value === 'local' &&
      (event.key === NOTEBOOK_STORAGE_KEY || event.key === null)
    )
      readLocal();
  }

  watch(
    personalScope,
    (scope) => {
      local.value = empty;
      localError.value = null;
      if (scope === 'local') readLocal();
    },
    { immediate: true, flush: 'sync' },
  );
  onMounted(() => window.addEventListener('storage', sync));
  onUnmounted(() => window.removeEventListener('storage', sync));

  async function change<T>(
    onLocal: () => T,
    onCloud: () => Promise<T>,
    changes: Array<(id: number) => readonly unknown[]>,
  ): Promise<T> {
    const scope = requirePersonalScope();
    if (scope === 'local') return onLocal();
    const account = identity.value;
    const result = await onCloud();
    if (account !== identity.value) throw new Error('登录状态已变化，请重试');
    await Promise.all(
      changes.map((queryKey) => queryClient.invalidateQueries({ queryKey: queryKey(scope) })),
    );
    if (account !== identity.value) throw new Error('登录状态已变化，请重试');
    return result;
  }

  const writes = new Map<string, Promise<void>>();
  // Keep tag edits and progress changes to the same question in write order.
  function saveProblem(
    id: string,
    problemId: string,
    localWrite: () => NotebookCollection,
    remoteWrite: () => Promise<NotebookProblem>,
    tagsChanged = false,
  ) {
    const account = identity.value;
    const save = async () => {
      if (account !== identity.value) throw new Error('登录状态已变化，请重试');
      const scope = requirePersonalScope();
      if (scope === 'local') {
        local.value = localWrite();
        return;
      }
      const key = personalKeys.notebook(scope, id);
      const updated = await remoteWrite();
      if (account !== identity.value) throw new Error('登录状态已变化，请重试');
      const state = queryClient.getQueryState<NotebookDetail | null>(key);
      const book = state?.data;
      // A concurrent refresh or structural edit can make our row snapshot stale.
      if (
        state?.fetchStatus !== 'idle' ||
        state.isInvalidated ||
        !book?.problems.some((row) => row.id === problemId)
      ) {
        await queryClient.invalidateQueries({ queryKey: key });
      } else {
        queryClient.setQueryData(key, {
          ...book,
          problems: book.problems.map((row) => (row.id === problemId ? updated : row)),
        });
      }
      if (tagsChanged) await queryClient.invalidateQueries({ queryKey: personalKeys.types(scope) });
    };
    const pending = (writes.get(problemId) ?? Promise.resolve()).then(save, save);
    writes.set(problemId, pending);
    return pending.finally(() => {
      if (writes.get(problemId) === pending) writes.delete(problemId);
    });
  }

  function updateProblem(id: string, problemId: string, patch: NotebookProblemPatch) {
    return saveProblem(
      id,
      problemId,
      () => repository.updateProblem(id, problemId, patch),
      () => personalApi.updateProblem(id, problemId, patch),
      patch.typeIds !== undefined,
    );
  }

  const notebookLists = [personalKeys.notebooks, personalKeys.details];

  return {
    items,
    notebook,
    problemTypes,
    loading,
    error,
    reload,
    create(name: string, cover: NotebookCover) {
      return change(
        () => {
          const saved = repository.create(name, cover);
          local.value = saved.collection;
          return summary(saved.notebook);
        },
        () => personalApi.createNotebook(name, cover),
        [personalKeys.notebooks],
      );
    },
    update(id: string, name: string, cover: NotebookCover) {
      return change(
        () => {
          local.value = repository.update(id, name, cover);
        },
        async () => {
          await personalApi.updateNotebook(id, name, cover);
        },
        notebookLists,
      );
    },
    remove(id: string) {
      return change(
        () => {
          local.value = repository.remove(id);
        },
        async () => {
          await personalApi.deleteNotebook(id);
        },
        [...notebookLists, personalKeys.types],
      );
    },
    addProblem(id: string, input: NotebookProblemInput) {
      return change(
        () => {
          local.value = repository.addProblem(id, input);
        },
        async () => {
          await personalApi.addProblem(id, input);
        },
        [...notebookLists, personalKeys.types],
      );
    },
    updateProblem,
    updateProblemProgress(id: string, problemId: string, progress: NotebookProgressChange) {
      return saveProblem(
        id,
        problemId,
        () => repository.updateProblemProgress(id, problemId, progress),
        () => personalApi.progress(id, problemId, progress),
      );
    },
    addProblemType(name: string) {
      return change(
        () => {
          local.value = repository.addProblemType(name);
          return local.value.problemTypes.at(-1)!.id;
        },
        async () => (await personalApi.createType(name)).id,
        [personalKeys.types],
      );
    },
    renameProblemType(id: string, name: string) {
      return change(
        () => {
          local.value = repository.renameProblemType(id, name);
        },
        async () => {
          await personalApi.renameType(id, name);
        },
        [personalKeys.types],
      );
    },
    removeProblemType(id: string) {
      return change(
        () => {
          local.value = repository.removeProblemType(id);
        },
        async () => {
          await personalApi.deleteType(id);
        },
        [personalKeys.types, personalKeys.details],
      );
    },
  };
}

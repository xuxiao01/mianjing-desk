import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { queryClient } from '@/app/query-client';
import { identity } from '@/modules/auth/session';
import { personalApi, personalKeys } from '@/modules/personal/api';
import { personalScope, requirePersonalScope } from '@/modules/personal/access';
import { ApiError } from '@/shared/api/http';
import { isFocusTaskSnapshot, type FocusTaskSnapshot } from './focusModel';

export const focusTaskPrefix = 'mianjing.focus-task.v1.';
export const focusTaskTitleLimit = 100;

export interface FocusTask extends FocusTaskSnapshot {
  attributionNote?: string;
  parentId?: string | null;
  createdAt: number;
  completedAt: number | null;
}

function isTask(value: unknown): value is FocusTask {
  if (!isFocusTaskSnapshot(value)) return false;
  const task = value as Partial<FocusTask>;
  return (
    Number.isFinite(task.createdAt) &&
    (task.parentId == null || (typeof task.parentId === 'string' && task.parentId !== task.id)) &&
    (task.completedAt === null || Number.isFinite(task.completedAt))
  );
}

function storedTasks() {
  const tasks: FocusTask[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(focusTaskPrefix)) continue;
    const task = readTask(key.slice(focusTaskPrefix.length));
    if (task) tasks.push(task);
  }
  return tasks;
}

export function groupFocusChildren(tasks: readonly FocusTask[]) {
  const roots = new Set(tasks.filter(({ parentId }) => !parentId).map(({ id }) => id));
  const groups = new Map<string, FocusTask[]>();
  for (const task of tasks) {
    if (!task.parentId || !roots.has(task.parentId)) continue;
    const children = groups.get(task.parentId) ?? [];
    children.push(task);
    groups.set(task.parentId, children);
  }
  for (const children of groups.values()) children.sort((a, b) => a.createdAt - b.createdAt);
  return groups;
}

export function readTask(id: string): FocusTask | null {
  const raw = localStorage.getItem(focusTaskPrefix + id);
  if (raw === null) return null;
  try {
    const task: unknown = JSON.parse(raw);
    return isTask(task) && task.id === id ? task : null;
  } catch {
    return null;
  }
}

function writeTask(task: FocusTask) {
  localStorage.setItem(focusTaskPrefix + task.id, JSON.stringify(task));
}

function taskTitle(name: string) {
  const title = name.trim();
  if (!title || title.length > focusTaskTitleLimit)
    throw new Error('任务名称不能为空或超过 100 字');
  return title;
}

export function useFocusTasks() {
  const localTasks = shallowRef<FocusTask[]>([]);
  const localReadFailed = ref(false);
  const cloud = computed(() => typeof personalScope.value === 'number');
  const remote = useQuery(
    {
      queryKey: computed(() => personalKeys.tasks(personalScope.value)),
      queryFn: ({ signal }) => personalApi.tasks(signal),
      enabled: cloud,
      refetchOnWindowFocus: true,
    },
    queryClient,
  );
  const tasks = computed(() => (cloud.value ? (remote.data.value ?? []) : localTasks.value));
  const loading = computed(() => cloud.value && remote.isPending.value);
  const readFailed = computed(() => (cloud.value ? remote.isError.value : localReadFailed.value));

  function reloadLocal() {
    try {
      localTasks.value = storedTasks().sort((a, b) => b.createdAt - a.createdAt);
      localReadFailed.value = false;
    } catch {
      localReadFailed.value = true;
    }
  }

  function reloadTasks() {
    if (cloud.value) return remote.refetch();
    if (personalScope.value === 'local') reloadLocal();
  }

  function syncTasks(event: StorageEvent) {
    if (
      personalScope.value === 'local' &&
      (event.key === null || event.key.startsWith(focusTaskPrefix))
    )
      reloadLocal();
  }

  async function change(onLocal: () => boolean | void, onCloud: () => Promise<unknown>) {
    const scope = requirePersonalScope();
    if (scope === 'local') return onLocal();
    const account = identity.value;
    try {
      await onCloud();
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 404)) throw failure;
      if (account !== identity.value) throw new Error('登录状态已变化，请重试');
      await queryClient.invalidateQueries({ queryKey: personalKeys.tasks(scope) });
      return false;
    }
    if (account !== identity.value) throw new Error('登录状态已变化，请重试');
    await queryClient.invalidateQueries({ queryKey: personalKeys.tasks(scope) });
    return true;
  }

  function addLocal(name: string, parentId?: string, attributionNote?: string) {
    if (parentId) {
      const parent = readTask(parentId);
      if (!parent || parent.parentId) throw new Error('父任务不可用');
      if (parent.completedAt !== null) throw new Error('请先恢复父任务');
    }
    const task: FocusTask = {
      id: crypto.randomUUID(),
      title: taskTitle(name),
      attributionNote,
      createdAt: Date.now(),
      completedAt: null,
      ...(parentId && { parentId }),
    };
    writeTask(task);
    localTasks.value = [task, ...localTasks.value];
  }

  function renameLocal(id: string, name: string, attributionNote?: string) {
    const stored = readTask(id);
    if (!stored) {
      reloadLocal();
      return false;
    }
    const title = taskTitle(name);
    if (attributionNote === undefined) attributionNote = stored.attributionNote;
    const updated =
      title === stored.title && attributionNote === stored.attributionNote
        ? stored
        : { ...stored, title, attributionNote: attributionNote || undefined };
    if (updated !== stored) writeTask(updated);
    localTasks.value = localTasks.value.map((task) => (task.id === id ? updated : task));
    return true;
  }

  function removeLocal(id: string) {
    if (!readTask(id)) {
      reloadLocal();
      return false;
    }
    if (storedTasks().some((task) => task.parentId === id)) throw new Error('请先删除子任务');
    localStorage.removeItem(focusTaskPrefix + id);
    localTasks.value = localTasks.value.filter((task) => task.id !== id);
    return true;
  }

  function completeLocal(id: string, completed: boolean) {
    const stored = readTask(id);
    if (!stored) {
      reloadLocal();
      return;
    }
    const alreadyCompleted = stored.completedAt !== null;
    if (
      completed &&
      !alreadyCompleted &&
      storedTasks().some((task) => task.parentId === id && task.completedAt === null)
    ) {
      throw new Error('请先完成全部子任务');
    }
    if (!completed && alreadyCompleted && stored.parentId) {
      const parent = readTask(stored.parentId);
      if (parent && parent.completedAt !== null) throw new Error('请先恢复父任务');
    }
    const updated =
      alreadyCompleted === completed
        ? stored
        : { ...stored, completedAt: completed ? Date.now() : null };
    if (updated !== stored) writeTask(updated);
    localTasks.value = localTasks.value.map((task) => (task.id === id ? updated : task));
  }

  watch(
    personalScope,
    (scope) => {
      localTasks.value = [];
      localReadFailed.value = false;
      if (scope === 'local') reloadLocal();
    },
    { immediate: true, flush: 'sync' },
  );
  onMounted(() => window.addEventListener('storage', syncTasks));
  onUnmounted(() => window.removeEventListener('storage', syncTasks));

  return {
    tasks,
    loading,
    readFailed,
    reloadTasks,
    addTask: (name: string, parentId?: string, attributionNote?: string) =>
      change(
        () => addLocal(name, parentId, attributionNote),
        () => personalApi.addTask(taskTitle(name), parentId, attributionNote),
      ),
    renameTask: (id: string, name: string, attributionNote?: string) =>
      change(
        () => renameLocal(id, name, attributionNote),
        () => personalApi.updateTask(id, { title: taskTitle(name), attributionNote }),
      ),
    removeTask: (id: string) =>
      change(
        () => removeLocal(id),
        () => personalApi.deleteTask(id),
      ),
    setTaskCompleted: (id: string, completed: boolean) =>
      change(
        () => completeLocal(id, completed),
        () => personalApi.updateTask(id, { completed }),
      ),
  };
}

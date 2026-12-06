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
  createdAt: number;
  completedAt: number | null;
}

function isTask(value: unknown): value is FocusTask {
  if (!isFocusTaskSnapshot(value)) return false;
  const task = value as Partial<FocusTask>;
  return (
    Number.isFinite(task.createdAt) &&
    (task.completedAt === null || Number.isFinite(task.completedAt))
  );
}

function readTask(id: string): FocusTask | null {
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
      const current: FocusTask[] = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith(focusTaskPrefix)) continue;
        const task = readTask(key.slice(focusTaskPrefix.length));
        if (task) current.push(task);
      }
      localTasks.value = current.sort((a, b) => b.createdAt - a.createdAt);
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

  function addLocal(name: string) {
    const task: FocusTask = {
      id: crypto.randomUUID(),
      title: taskTitle(name),
      createdAt: Date.now(),
      completedAt: null,
    };
    writeTask(task);
    localTasks.value = [task, ...localTasks.value];
  }

  function renameLocal(id: string, name: string) {
    const stored = readTask(id);
    if (!stored) {
      reloadLocal();
      return false;
    }
    const title = taskTitle(name);
    const updated = title === stored.title ? stored : { ...stored, title };
    if (updated !== stored) writeTask(updated);
    localTasks.value = localTasks.value.map((task) => (task.id === id ? updated : task));
    return true;
  }

  function removeLocal(id: string) {
    if (!readTask(id)) {
      reloadLocal();
      return false;
    }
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
    addTask: (name: string) =>
      change(
        () => addLocal(name),
        () => personalApi.addTask(taskTitle(name)),
      ),
    renameTask: (id: string, name: string) =>
      change(
        () => renameLocal(id, name),
        () => personalApi.updateTask(id, { title: taskTitle(name) }),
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

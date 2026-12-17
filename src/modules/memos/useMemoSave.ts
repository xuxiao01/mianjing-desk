import { computed, onBeforeUnmount, ref, type Ref } from 'vue';
import { ApiError } from '@/shared/api/http';
import { useUnsavedChanges } from '@/shared/composables/useUnsavedChanges';
import { memoApi } from './memoApi';
import { memoContent, prepareMemo, type Memo } from './memos';

export interface MemoEditorProps {
  initial: Memo;
  editing: boolean;
  save: (memo: Memo, original?: Memo) => Promise<Memo>;
}

export function useMemoSave(props: MemoEditorProps, draft: Ref<Memo>, dismiss: () => void) {
  const error = ref('');
  const conflict = ref(false);
  const latest = ref<Memo>();
  const saving = ref(false);
  const saved = ref(false);
  const finishing = ref(false);
  const fingerprint = (memo: Memo) => JSON.stringify(props.editing ? memoContent(memo) : memo);
  const baseline = ref(fingerprint(props.initial));
  const dirty = computed(() => fingerprint(draft.value) !== baseline.value);
  let version = props.initial;
  let debounce: number | undefined;
  let hideStatus: number | undefined;
  let disposed = false;
  let queued = false;
  let running: Promise<boolean> | undefined;

  const { allowLeave } = useUnsavedChanges(() => dirty.value || saving.value || conflict.value, {
    isPending: () => finishing.value,
    flushBeforeLeave: props.editing ? finishEdits : undefined,
  });
  onBeforeUnmount(() => {
    disposed = true;
    window.clearTimeout(debounce);
    window.clearTimeout(hideStatus);
  });

  async function write(original?: Memo) {
    error.value = '';
    saving.value = true;
    try {
      const snapshot = prepareMemo(draft.value);
      version = await props.save(snapshot, original);
      baseline.value = fingerprint(snapshot);
      conflict.value = false;
      return true;
    } catch (e) {
      error.value = (e as Error).message;
      if (original && !disposed && e instanceof ApiError && [404, 409].includes(e.status)) {
        conflict.value = true;
        latest.value = undefined;
        if (e.status === 409) {
          try {
            const current = await memoApi.get(original.id);
            if (current.archivedAt === undefined) latest.value = current;
          } catch {
            // Keep the local draft available for a separate save.
          }
        }
        error.value = latest.value
          ? '便签已在其他位置更新，请核对最新内容。'
          : '原便签已不可用，草稿仍可另存。';
      }
      return false;
    } finally {
      saving.value = false;
    }
  }

  // Only one request can use a given updatedAt. Re-read the draft after each acknowledgement.
  async function drain() {
    while (queued && !disposed) {
      queued = false;
      if (!dirty.value) {
        error.value = '';
        break;
      }
      if (!(await write(version))) {
        window.clearTimeout(debounce);
        queued = false;
        return false;
      }
      if (!disposed && !dirty.value) {
        saved.value = true;
        window.clearTimeout(hideStatus);
        hideStatus = window.setTimeout(() => (saved.value = false), 1800);
      }
    }
    return !disposed && !dirty.value;
  }

  function flush() {
    window.clearTimeout(debounce);
    if (disposed || conflict.value) return Promise.resolve(false);
    if (!running && !dirty.value) return Promise.resolve(true);
    queued = true;
    running ??= drain().finally(() => {
      running = undefined;
    });
    return running;
  }

  function changed(immediate = true) {
    if (conflict.value || finishing.value) return;
    saved.value = false;
    error.value = '';
    if (!props.editing) return;
    if (immediate) void flush();
    else {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(flush, 500);
    }
  }

  async function finishEdits() {
    if (finishing.value || conflict.value) return false;
    finishing.value = true;
    try {
      return await flush();
    } finally {
      finishing.value = false;
    }
  }

  async function close() {
    if (finishing.value) return;
    if (props.editing ? await finishEdits() : await allowLeave()) dismiss();
  }

  async function discard() {
    if (!saving.value && (await allowLeave(true))) dismiss();
  }

  // Only creation and explicit conflict resolution use a blocking submit.
  async function submit(copy = false) {
    if (saving.value || finishing.value || (props.editing && !copy && !latest.value)) return;
    finishing.value = true;
    try {
      if (await write(copy ? undefined : latest.value)) dismiss();
    } finally {
      finishing.value = false;
    }
  }

  return {
    error,
    conflict,
    latest,
    saving,
    saved,
    finishing,
    changed,
    flush,
    close,
    discard,
    submit,
  };
}

<script setup lang="ts">
import { ref, watch } from 'vue';
import { NButton, useMessage } from 'naive-ui';
import { ChevronDown } from 'lucide-vue-next';
import type { useFocusTimer } from './useFocusTimer';

const { timer } = defineProps<{ timer: ReturnType<typeof useFocusTimer> }>();
const { reviewRecord, reviewRange, reviewLocked, session } = timer;
const message = useMessage();
const editing = defineModel<boolean>('editing', { default: false });
const from = ref('');
const to = ref('');
watch(
  () => session.value.pending?.id,
  () => {
    editing.value = false;
  },
);

const fields = (t: number) => new Date(t + 8 * 3600000).toISOString().slice(0, 16);
const display = (t: number) => fields(t).slice(5).replace('T', ' ');
function edit() {
  const range = reviewRange.value;
  if (!range) return;
  from.value = fields(range.fromMs);
  to.value = fields(range.toMs);
  editing.value = true;
}
function commitTime() {
  if (!editing.value) return true;
  const start = Date.parse(from.value + '+08:00');
  const end = timer.durationDraft.value
    ? Date.parse(to.value + '+08:00')
    : start + (reviewRecord.value?.elapsedMs ?? 0);
  const pending = session.value.pending;
  if (
    !pending?.openedAt ||
    !Number.isFinite(end - start) ||
    end - start < 60000 ||
    start < pending.openedAt - 86400000 ||
    end > pending.endedAt + 86400000
  ) {
    message.warning('请检查起止时间，校正范围限原时段前后一天');
    return false;
  }
  const current = reviewRange.value;
  if (current && (fields(current.fromMs) !== from.value || fields(current.toMs) !== to.value))
    timer.setRange(start, end);
  editing.value = false;
  return true;
}

defineExpose({ commitTime });
</script>

<template>
  <div v-if="reviewRange" class="time-range">
    <div class="line">
      <button
        type="button"
        :disabled="reviewLocked"
        :aria-expanded="editing"
        @click="editing ? (editing = false) : edit()"
      >
        {{ display(reviewRange.fromMs) }} –
        {{
          fields(reviewRange.fromMs).slice(0, 10) === fields(reviewRange.toMs).slice(0, 10)
            ? fields(reviewRange.toMs).slice(11)
            : display(reviewRange.toMs)
        }}
        <ChevronDown :size="14" />
      </button>
      <slot />
    </div>
    <div v-if="editing" class="line">
      <label>开始 <input v-model="from" type="datetime-local" /></label>
      <label v-if="timer.durationDraft.value"
        >结束 <input v-model="to" type="datetime-local"
      /></label>
      <span>北京时间</span
      ><NButton size="small" :disabled="reviewLocked" @click="commitTime">应用时间</NButton>
    </div>
  </div>
</template>

<style scoped>
.time-range {
  color: var(--muted);
  font-size: 13px;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  padding: 5px 0;
}
button:not(.n-button) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-right: auto;
  padding: 0;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
button:not(.n-button):hover {
  color: var(--heading);
}
label {
  min-width: 0;
}
input {
  max-width: 100%;
  color: inherit;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 6px;
  padding: 5px;
}
</style>

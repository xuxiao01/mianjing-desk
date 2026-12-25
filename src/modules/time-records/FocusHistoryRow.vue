<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { NPopover } from 'naive-ui';
import { MoreHorizontal, Trash2 } from 'lucide-vue-next';
import { formatStudyTime, tomatoLabels, type FocusRecord } from './focusModel';
import TomatoGlyph from './TomatoGlyph.vue';

const props = defineProps<{
  record: FocusRecord;
  dateFormat: Intl.DateTimeFormat;
  timeFormat: Intl.DateTimeFormat;
}>();
const emit = defineEmits<{ remove: [timeLabel: string, trigger: HTMLElement] }>();
const open = ref(false);
const more = ref<HTMLButtonElement>();
const deleteButton = ref<HTMLButtonElement>();
watch(
  deleteButton,
  (button) => {
    if (open.value) button?.focus({ preventScroll: true });
  },
  { flush: 'post' },
);
const range = computed(() => {
  const {
    record: { openedAt, elapsedMs, endedAt },
    dateFormat,
    timeFormat,
  } = props;
  const date = dateFormat.format(openedAt ?? endedAt);
  if (openedAt === null) return { date, detail: '未记录开始时间' };
  // Pause gaps and delayed saves do not count toward focused time.
  const end = props.record.corrected ? endedAt : openedAt + elapsedMs;
  const endDate = dateFormat.format(end);
  const endTime = timeFormat.format(end);
  const endLabel = endDate === date ? endTime : endDate + ' ' + endTime;
  return { date, detail: timeFormat.format(openedAt) + ' – ' + endLabel };
});
const timeLabel = computed(() => range.value.date + ' ' + range.value.detail);
function closeMenu() {
  open.value = false;
  more.value?.focus({ preventScroll: true });
}
function remove() {
  closeMenu();
  if (more.value) emit('remove', timeLabel.value, more.value);
}
</script>

<template>
  <li class="history-row">
    <span class="record-detail" :class="{ muted: record.openedAt === null }">{{
      range.detail
    }}</span>
    <span class="history-duration">{{ formatStudyTime(record.elapsedMs) }}</span>
    <NPopover
      v-model:show="open"
      trigger="click"
      placement="bottom-end"
      :show-arrow="false"
      :style="{ padding: '6px' }"
    >
      <template #trigger>
        <button
          ref="more"
          type="button"
          class="history-more"
          :aria-label="timeLabel + ' 的更多操作'"
          :aria-expanded="open"
          @keydown.esc="closeMenu"
        >
          <MoreHorizontal :size="19" aria-hidden="true" />
        </button>
      </template>
      <div class="record-options" @keydown.esc="closeMenu">
        <div v-if="record.reward" class="record-reward">
          <TomatoGlyph :grade="record.reward.grade" :half="record.reward.count === 0.5" />
          {{ tomatoLabels[record.reward.grade] }} × {{ record.reward.count }}
        </div>
        <button
          ref="deleteButton"
          type="button"
          class="history-delete"
          @keydown.tab="closeMenu"
          @click="remove"
        >
          <Trash2 :size="15" aria-hidden="true" />删除记录
        </button>
      </div>
    </NPopover>
  </li>
</template>

<style scoped>
.history-row {
  display: grid;
  position: relative;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) auto 36px;
  gap: 16px;
  padding: 4px 6px 4px 38px;
  min-height: 46px;
}
.history-row::before,
.history-row::after {
  content: '';
  position: absolute;
}
.history-row::before {
  left: 19px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--line);
}
.history-row:first-child::before {
  top: 50%;
}
.history-row:last-child::before {
  bottom: 50%;
}
.history-row::after {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  left: 20px;
  top: 50%;
  transform: translate(-50%, -50%);
  background: #399c92;
  box-shadow: 0 0 0 3px var(--surface);
}
.record-detail {
  font-size: 16px;
  font-weight: 550;
  line-height: 1.5;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.record-detail.muted {
  font-size: 13px;
  font-weight: 400;
}
.history-duration {
  font-size: 14px;
  font-weight: 550;
  white-space: nowrap;
}
.history-more,
.history-delete {
  border: none;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  cursor: pointer;
  font: inherit;
  padding: 0;
  height: 36px;
  border-radius: 8px;
}
.history-more:hover,
.history-more[aria-expanded='true'] {
  background: var(--surface-2);
  color: var(--heading);
}
.history-delete,
.record-reward {
  width: 100%;
  padding: 0 10px;
  justify-content: flex-start;
  gap: 8px;
  font-size: 13px;
}
.history-delete {
  color: var(--danger);
}
.history-delete:hover {
  background: var(--surface-2);
}
.record-options {
  min-width: 122px;
}
.record-reward {
  display: flex;
  align-items: center;
  height: 36px;
  color: var(--muted);
  border-bottom: 1px solid var(--line);
}
.record-reward .tomato-glyph {
  font-size: 17px;
}
@container history (width < 480px) {
  .history-row {
    padding: 1px 0 1px 26px;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr) auto 40px;
  }
  .history-row::before {
    left: 12px;
  }
  .history-row::after {
    left: 13px;
  }
  .history-more {
    height: 44px;
  }
  .record-detail {
    font-size: 14px;
  }
  .history-duration {
    font-size: 13px;
  }
}
@container history (width < 260px) {
  .history-row {
    grid-template-columns: minmax(0, 1fr) 40px;
    gap: 0;
    padding-block: 6px;
  }
  .history-more {
    grid-area: 1/2/3/3;
  }
  .history-duration {
    color: var(--muted);
  }
}
@media (pointer: coarse) {
  .history-more,
  .history-delete {
    min-height: 44px;
  }
}
</style>

<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-vue-next';
import { NButton, NPopover } from 'naive-ui';
import { calendarFocusRange, shiftLocalDay } from './focusStats';

const props = defineProps<{ value: [number, number] | null; latest: number }>();
const emit = defineEmits<{ apply: [value: [number, number]] }>();

const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const monthFormat = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' });
const fullDateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long' });
const shortDateFormat = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' });
const dialogId = useId();
const trigger = useTemplateRef<HTMLButtonElement>('trigger');
const panel = useTemplateRef<HTMLElement>('panel');
const open = ref(false);
const draft = ref<[number, number?] | null>(null);
const activeDay = ref(props.latest);
const month = computed(() => calendarFocusRange(activeDay.value, 'month'));
const atLatestMonth = computed(() => month.value.end > props.latest);
const weeks = computed(() => {
  const first = calendarFocusRange(month.value.start, 'week').start;
  const rows: (number | null)[][] = [];
  for (let week = first; week < month.value.end; week = shiftLocalDay(week, 7)) {
    rows.push(
      weekdays.map((_, index) => {
        const day = shiftLocalDay(week, index);
        return day >= month.value.start && day < month.value.end ? day : null;
      }),
    );
  }
  return rows;
});
const label = computed(() => {
  if (!props.value) return '选日期';
  const [start, end] = props.value;
  const year = new Date(props.latest).getFullYear();
  const format = props.value.every((day) => new Date(day).getFullYear() === year)
    ? shortDateFormat
    : fullDateFormat;
  return start === end ? format.format(start) : `${format.format(start)} – ${format.format(end)}`;
});
const selection = computed<[number, number] | null>(() => {
  if (!draft.value) return null;
  const [first, second = first] = draft.value;
  return [Math.min(first, second), Math.max(first, second)];
});

async function focusDay() {
  await nextTick();
  panel.value?.querySelector<HTMLButtonElement>('[data-day][tabindex="0"]')?.focus();
}

function setOpen(value: boolean) {
  open.value = value;
  if (value) {
    draft.value = props.value ? [...props.value] : null;
    activeDay.value = props.value?.[0] ?? props.latest;
    void focusDay();
  }
}

async function closeAndFocus() {
  setOpen(false);
  await nextTick();
  trigger.value?.focus({ preventScroll: true });
}

function handleEscape(event: KeyboardEvent) {
  if (!open.value || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  void closeAndFocus();
}

function handleFocusOut(event: FocusEvent) {
  const target = event.relatedTarget;
  if (target instanceof Node && target !== trigger.value && !panel.value?.contains(target)) {
    setOpen(false);
  }
}

function selectDay(day: number) {
  if (day > props.latest) return;
  activeDay.value = day;
  draft.value = draft.value?.length === 1 ? [draft.value[0], day] : [day];
}

function applySelection() {
  if (!selection.value || selection.value[1] > props.latest) return;
  emit('apply', selection.value);
  void closeAndFocus();
}

function shiftMonth(offset: number) {
  const target = calendarFocusRange(activeDay.value, 'month', offset);
  if (target.start > props.latest) return;
  const correspondingDay = shiftLocalDay(target.start, new Date(activeDay.value).getDate() - 1);
  activeDay.value = Math.min(correspondingDay, shiftLocalDay(target.end, -1), props.latest);
}

function handleDayKey(event: KeyboardEvent, day: number) {
  const weekOffset = (new Date(day).getDay() + 6) % 7;
  const offsets: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekOffset,
    End: 6 - weekOffset,
  };
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    shiftMonth((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
  } else {
    const offset = offsets[event.key];
    if (typeof offset !== 'number') return;
    activeDay.value = Math.min(shiftLocalDay(day, offset), props.latest);
  }
  event.preventDefault();
  void focusDay();
}

function isSelected(day: number) {
  return selection.value !== null && day >= selection.value[0] && day <= selection.value[1];
}
</script>

<template>
  <NPopover
    raw
    trigger="click"
    placement="bottom-start"
    :show="open"
    :show-arrow="false"
    @update:show="setOpen"
  >
    <template #trigger>
      <button
        ref="trigger"
        class="period-date-trigger"
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="open"
        :aria-controls="open ? dialogId : undefined"
        :aria-label="value ? '选日期，当前 ' + label : label"
        @keydown.esc="handleEscape"
      >
        <CalendarDays :size="16" aria-hidden="true" />
        <span>{{ label }}</span>
        <ChevronDown :size="14" aria-hidden="true" />
      </button>
    </template>
    <section
      v-if="open"
      :id="dialogId"
      ref="panel"
      class="period-date-panel"
      role="dialog"
      aria-label="选择统计日期"
      @focusout="handleFocusOut"
      @keydown.esc.capture="handleEscape"
    >
      <header class="calendar-header">
        <button type="button" aria-label="上个月" @click="shiftMonth(-1)">
          <ChevronLeft :size="18" aria-hidden="true" />
        </button>
        <span :id="dialogId + '-month'" aria-live="polite">{{
          monthFormat.format(month.start)
        }}</span>
        <button
          type="button"
          aria-label="下个月"
          :aria-disabled="atLatestMonth"
          @click="shiftMonth(1)"
        >
          <ChevronRight :size="18" aria-hidden="true" />
        </button>
      </header>
      <table
        class="calendar"
        role="grid"
        :aria-labelledby="dialogId + '-month'"
        aria-multiselectable="true"
      >
        <thead>
          <tr>
            <th v-for="weekday in weekdays" :key="weekday" scope="col">{{ weekday }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(week, index) in weeks" :key="index">
            <td
              v-for="(day, column) in week"
              :key="column"
              :aria-selected="day === null ? undefined : isSelected(day)"
              :class="{ 'calendar-range': day !== null && isSelected(day) }"
            >
              <button
                v-if="day !== null"
                type="button"
                :data-day="day"
                :aria-label="fullDateFormat.format(day)"
                :aria-current="day === latest ? 'date' : undefined"
                :class="{ 'calendar-endpoint': day === selection?.[0] || day === selection?.[1] }"
                :disabled="day > latest"
                :tabindex="day === activeDay ? 0 : -1"
                @click="selectDay(day)"
                @focus="activeDay = day"
                @keydown="handleDayKey($event, day)"
              >
                {{ new Date(day).getDate() }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <footer class="calendar-actions">
        <NButton size="small" @click="closeAndFocus">取消</NButton>
        <NButton size="small" type="primary" :disabled="!selection" @click="applySelection">
          应用
        </NButton>
      </footer>
    </section>
  </NPopover>
</template>

<style scoped>
.period-date-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  min-height: 36px;
  padding: 4px 10px;
  border: 1px solid var(--line-strong);
  border-radius: 7px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  text-align: start;
  cursor: pointer;
}
.period-date-trigger:hover,
.period-date-trigger[aria-expanded='true'] {
  border-color: var(--primary);
}
.period-date-trigger svg {
  flex: none;
  color: var(--muted);
}
.period-date-panel {
  width: min(308px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 10px 12px 12px;
  overflow: auto;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 6px 20px rgb(0 0 0 / 10%);
}
.calendar-header,
.calendar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.calendar-header {
  justify-content: space-between;
  font-weight: 650;
}
.calendar button,
.calendar-header button {
  display: grid;
  place-items: center;
  width: 100%;
  min-height: 36px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.calendar-header button {
  width: 36px;
}
.calendar button:disabled,
.calendar-header button[aria-disabled='true'] {
  color: var(--disabled);
  cursor: default;
}
.calendar button:hover:not(:disabled),
.calendar-header button:hover:not([aria-disabled='true']) {
  background: var(--surface-2);
}
.calendar button:focus-visible,
.calendar-header button:focus-visible {
  outline-offset: -2px;
}
.calendar {
  width: 100%;
  margin-top: 4px;
  border-collapse: separate;
  border-spacing: 0 3px;
  table-layout: fixed;
  font-size: 13px;
}
.calendar th {
  color: var(--muted);
  font-weight: 500;
}
.calendar td {
  padding: 0;
}
.calendar-range {
  background: var(--primary-soft);
}
.calendar-range:first-child {
  border-radius: 6px 0 0 6px;
}
.calendar-range:last-child {
  border-radius: 0 6px 6px 0;
}
.calendar button[aria-current='date'] {
  font-weight: 700;
}
.calendar button.calendar-endpoint,
.calendar button.calendar-endpoint:hover {
  background: var(--primary);
  color: white;
}
.calendar-actions {
  justify-content: end;
  margin-top: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
@media (max-width: 760px) {
  .period-date-trigger {
    min-height: 44px;
  }
}
</style>

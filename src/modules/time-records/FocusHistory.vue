<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { NPagination } from 'naive-ui';
import { CalendarDays, ChevronDown } from 'lucide-vue-next';
import { formatStudyTime, tomatoGrades, tomatoLabels, type FocusRecord } from './focusModel';
import { groupFocusDays } from './focusStats';
import TomatoGlyph from './TomatoGlyph.vue';
import FocusHistoryRow from './FocusHistoryRow.vue';

const props = defineProps<{ records: FocusRecord[]; timeZone?: string }>();
const emit = defineEmits<{
  remove: [record: FocusRecord, timeLabel: string, trigger: HTMLElement];
}>();
const days = computed(() => groupFocusDays(props.records, props.timeZone));
const pageSize = 7;
const page = ref(1);
const pageCount = computed(() => Math.max(1, Math.ceil(days.value.length / pageSize)));
watch(pageCount, (count) => {
  page.value = Math.min(page.value, count);
});
const visibleDays = computed(() =>
  days.value.slice((page.value - 1) * pageSize, page.value * pageSize),
);

// Store choices by calendar day so polling and page changes don't reset them.
const choices = ref(new Map<number, boolean>());
function isOpen(start: number) {
  return choices.value.get(start) ?? start === days.value[0]?.start;
}

// Group keys already represent local midnight for the intended calendar date.
const month = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long' });
const date = computed(() => {
  const first = visibleDays.value[0];
  const last = visibleDays.value.at(-1);
  const spansYears =
    first && last && new Date(first.start).getFullYear() !== new Date(last.start).getFullYear();
  return new Intl.DateTimeFormat('zh-CN', {
    year: spansYears ? 'numeric' : undefined,
    month: 'long',
    day: 'numeric',
  });
});
const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' });
const monthLabel = computed(() => {
  const first = visibleDays.value[0];
  const last = visibleDays.value.at(-1);
  if (!first || !last) return '';
  const from = month.format(last.start);
  const to = month.format(first.start);
  return from === to ? to : from + ' – ' + to;
});
const time = computed(
  () =>
    new Intl.DateTimeFormat('zh-CN', {
      timeZone: props.timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }),
);
const fullDate = computed(
  () =>
    new Intl.DateTimeFormat('zh-CN', {
      timeZone: props.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }),
);
</script>

<template>
  <div class="focus-history">
    <div class="history-month"><CalendarDays :size="15" aria-hidden="true" />{{ monthLabel }}</div>
    <section v-for="day in visibleDays" :key="day.start" class="history-day">
      <h3>
        <button
          class="day-toggle"
          type="button"
          :aria-expanded="isOpen(day.start)"
          :aria-controls="'history-' + day.start"
          @click="choices.set(day.start, !isOpen(day.start))"
        >
          <span class="day-date">
            <ChevronDown :size="16" aria-hidden="true" />
            <span class="history-date">{{ date.format(day.start) }}</span>
            <span class="weekday">{{ weekday.format(day.start) }}</span>
          </span>
          <span class="day-total">
            <span>{{ formatStudyTime(day.elapsedMs) }}</span>
            <span v-if="day.count" class="tomatoes">
              <template v-for="grade in tomatoGrades" :key="grade">
                <span v-if="day.counts[grade]" class="record-tomato" :title="tomatoLabels[grade]">
                  <TomatoGlyph :grade="grade" :half="day.counts[grade] === 0.5" />
                  <span class="sr-grade">{{ tomatoLabels[grade] }}</span>
                  <span>{{ day.counts[grade] }}<span class="sr-grade"> 枚</span></span>
                </span>
              </template>
            </span>
            <span v-else>0 枚番茄</span>
          </span>
        </button>
      </h3>
      <div :id="'history-' + day.start" :hidden="!isOpen(day.start)">
        <ol v-if="isOpen(day.start)" class="day-records">
          <FocusHistoryRow
            v-for="record in day.records"
            :key="record.id"
            :record="record"
            :date-format="fullDate"
            :time-format="time"
            @remove="(label, trigger) => emit('remove', record, label, trigger)"
          />
        </ol>
      </div>
    </section>
    <div class="records-pagination">
      <span>共 {{ records.length }} 条</span>
      <nav v-if="pageCount > 1" aria-label="专注记录分页">
        <NPagination
          v-model:page="page"
          :page-size="pageSize"
          :item-count="days.length"
          :page-slot="5"
        />
      </nav>
    </div>
  </div>
</template>

<style scoped>
.focus-history {
  display: contents;
  font-variant-numeric: tabular-nums;
  color: var(--heading);
}
.history-month,
.day-toggle,
.day-date,
.day-total,
.tomatoes,
.record-tomato,
.records-pagination {
  display: flex;
  align-items: center;
}
.history-month {
  justify-content: flex-end;
  gap: 7px;
  font-size: 13px;
  color: var(--muted);
  min-height: 26px;
  text-align: right;
  text-wrap: balance;
}
.history-day,
.records-pagination {
  grid-column: 1 / -1;
}
.history-month + .history-day {
  margin-top: 16px;
}
.history-day + .history-day {
  margin-top: 10px;
}
.history-day h3,
.day-records {
  margin: 0;
  padding: 0;
}
.day-records {
  list-style: none;
  padding-block: 3px;
}
.day-toggle {
  width: 100%;
  border: none;
  border-radius: 10px;
  background: var(--surface-2);
  min-height: 46px;
  padding: 9px 16px 9px 12px;
  justify-content: space-between;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  color: inherit;
  cursor: pointer;
  flex-wrap: wrap;
  gap: 6px 12px;
}
.day-toggle:hover {
  background: color-mix(in srgb, var(--surface-2), var(--text) 4%);
}
.day-date {
  gap: 9px;
}
.day-date svg {
  color: var(--muted);
}
.day-toggle[aria-expanded='false'] svg {
  transform: rotate(-90deg);
}
.weekday,
.day-total {
  color: var(--muted);
  font-size: 13px;
  font-weight: 500;
}
.day-total {
  gap: 6px 16px;
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-left: auto;
}
.tomatoes {
  gap: 12px;
}
.record-tomato {
  gap: 4px;
  color: var(--text);
  white-space: nowrap;
}
.record-tomato .tomato-glyph {
  font-size: 18px;
}
.record-tomato > span:last-child::before {
  content: '×' / '';
  margin-right: 3px;
}
.sr-grade {
  position: absolute;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  overflow: hidden;
  white-space: nowrap;
}
.records-pagination {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  padding-top: 16px;
  color: var(--muted);
  font-size: 13px;
}
@container history (width < 480px) {
  .day-toggle {
    font-size: 14px;
    padding: 9px 10px 9px 5px;
    gap: 5px;
  }
  .day-date {
    gap: 5px;
  }
  .weekday,
  .day-total,
  .history-month {
    font-size: 12px;
  }
  .day-total,
  .tomatoes {
    gap: 5px 8px;
  }
  .record-tomato .tomato-glyph {
    font-size: 16px;
  }
}
@container history (width < 350px) {
  .history-month svg {
    display: none;
  }
  .records-pagination nav {
    width: 100%;
    display: flex;
    justify-content: center;
  }
}
</style>

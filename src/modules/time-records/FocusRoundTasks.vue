<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { ChevronDown, Layers } from 'lucide-vue-next';
import type { FocusItem, FocusTaskSnapshot } from './focusModel';

const props = defineProps<{ tasks: FocusItem[]; parent?: FocusTaskSnapshot }>();
const details = ref<HTMLDetailsElement>();

// Use the frozen round selection even when the task list changes during a session.
const groups = computed(() => {
  const grouped = new Map<string, { id: string; title: string; items: FocusItem[] }>();
  for (const task of props.tasks) {
    const parent = task.parentTask ?? props.parent ?? task;
    let group = grouped.get(parent.id);
    if (!group) {
      group = { id: parent.id, title: parent.title, items: [] };
      grouped.set(parent.id, group);
    }
    if (task.id !== parent.id) group.items.push(task);
  }
  return [...grouped.values()];
});
const names = computed(() => groups.value.map((group) => group.title).join(' · '));

function dismissOutside(event: Event) {
  if (details.value && !details.value.contains(event.target as Node)) details.value.open = false;
}
function close() {
  if (!details.value?.open) return;
  details.value.open = false;
  details.value.querySelector('summary')?.focus({ preventScroll: true });
}
function removeListeners() {
  document.removeEventListener('pointerdown', dismissOutside);
  document.removeEventListener('focusin', dismissOutside);
}
function onToggle() {
  if (!details.value?.open) return removeListeners();
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
}
onBeforeUnmount(removeListeners);
</script>

<template>
  <div class="round-tasks" :class="{ multiple: tasks.length > 1 }">
    <details v-if="tasks.length" ref="details" @toggle="onToggle" @keydown.esc="close">
      <summary class="task-trigger" :aria-label="`本轮任务，${names}，${tasks.length} 项任务`">
        <Layers :size="18" aria-hidden="true" />
        <span class="task-names">{{ names }}</span>
        <span v-if="tasks.length > 1" class="task-count">{{ tasks.length }} 项任务</span>
        <ChevronDown class="chevron" :size="15" aria-hidden="true" />
      </summary>
      <div class="focus-task-summary" role="region" aria-label="本轮任务" tabindex="0">
        <div v-for="group in groups" :key="group.id" class="focus-task-summary-heading">
          <strong>{{ group.title }}</strong>
          <ul v-if="group.items.length" class="focus-task-summary-items" aria-label="本轮参与任务">
            <li v-for="task in group.items" :key="task.id">{{ task.title }}</li>
          </ul>
          <span v-else>直接计时</span>
        </div>
      </div>
    </details>
    <div v-else class="focus-task-summary task-trigger" aria-label="本轮任务" role="group">
      <Layers :size="18" aria-hidden="true" />
      <span class="focus-task-summary-heading"><strong>自由专注</strong></span>
    </div>
  </div>
</template>

<style scoped>
.round-tasks {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}
details {
  min-width: 0;
}
.task-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 10px 0 14px;
  border-radius: 24px;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 600;
  color: var(--heading);
}
summary {
  cursor: pointer;
  list-style: none;
}
summary::-webkit-details-marker {
  display: none;
}
summary:hover,
details[open] summary {
  background: var(--surface-2);
}
.task-trigger svg {
  flex: none;
}
.task-names {
  max-width: 225px;
  text-overflow: ellipsis;
  overflow: hidden;
}
.task-count {
  padding: 4px 8px;
  border-radius: 16px;
  font-size: 12px;
  font-weight: 500;
  background: #f8f7f3;
}
.task-count,
.chevron {
  color: var(--muted);
}
details[open] .chevron {
  transform: rotate(180deg);
}
details .focus-task-summary {
  position: absolute;
  z-index: 5;
  bottom: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  width: min(330px, 100cqi - 18px);
  max-height: min(300px, 45dvh);
  overflow-y: auto;
  overflow-wrap: anywhere;
  padding: 16px 20px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: 0 8px 30px #2f27191a;
  font-size: 14px;
  line-height: 1.7;
}
.focus-task-summary-heading strong {
  color: var(--heading);
  font-weight: 600;
}
.focus-task-summary-heading + .focus-task-summary-heading {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
.focus-task-summary-heading span {
  margin-left: 10px;
  color: var(--muted);
}
.focus-task-summary-items {
  padding: 0;
  margin: 3px 0 0;
  list-style: none;
}
.focus-task-summary-items li {
  display: inline;
}
.focus-task-summary-items li + li::before {
  content: ' · ';
  color: var(--muted);
}
@container focus-timer (width < 515px) {
  .multiple .task-names {
    display: none;
  }
  .task-count {
    padding: 0;
    color: inherit;
    background: none;
    font: inherit;
  }
  .task-trigger {
    gap: 5px;
    padding: 0 4px 0 7px;
  }
}
@container focus-timer (width < 285px) {
  .task-trigger svg:first-child {
    display: none;
  }
  .task-trigger {
    font-size: 13px;
  }
}
</style>

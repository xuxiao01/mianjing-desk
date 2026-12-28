<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Check, ChevronRight, Search } from 'lucide-vue-next';
import {
  groupFocusChildren,
  useFocusTasks,
  type FocusTask,
} from '@/modules/time-records/focusTasks';

defineProps<{ selectedId?: string }>();
defineEmits<{ pick: [task: FocusTask] }>();
const { tasks, loading, readFailed, reloadTasks } = useFocusTasks();
const search = ref<HTMLInputElement>();
const query = ref('');
const expanded = ref(false);
const term = computed(() => query.value.trim().toLowerCase());
const grouped = computed(() => {
  const children = groupFocusChildren(tasks.value);
  return tasks.value
    .filter((t) => children.has(t.id))
    .map((parent) => ({
      parent,
      children: children
        .get(parent.id)!
        .filter(
          (task) =>
            parent.title.toLowerCase().includes(term.value) ||
            task.title.toLowerCase().includes(term.value),
        ),
    }));
});
function matches(completed: boolean) {
  return grouped.value
    .map(({ parent, children }) => ({
      parent,
      children: children.filter((task) => (task.completedAt !== null) === completed),
    }))
    .filter((group) => group.children.length);
}
const sections = computed(() =>
  [
    { completed: false, groups: matches(false) },
    { completed: true, groups: matches(true) },
  ].filter((section) => section.groups.length),
);
onMounted(() => search.value?.focus());
</script>
<template>
  <div class="memo-task-picker" role="group" aria-label="选择子任务作标题">
    <label
      ><Search :size="16" /><input
        ref="search"
        v-model="query"
        placeholder="搜索子任务"
        aria-label="搜索子任务"
    /></label>
    <div class="task-results">
      <p v-if="loading" role="status">正在读取任务…</p>
      <p v-else-if="readFailed" role="alert">
        任务读取失败，仍可手写标题。<button type="button" @click="reloadTasks()">重试</button>
      </p>
      <p v-else-if="!sections.length" role="status">
        {{ term ? '没有匹配的子任务' : '暂无子任务，可直接手写标题' }}
      </p>
      <template v-else>
        <div v-for="section in sections" :key="String(section.completed)">
          <button
            v-if="section.completed && !term"
            type="button"
            class="finished"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            <ChevronRight :size="15" />已完成的子任务
          </button>
          <h4 v-else-if="section.completed">已完成的子任务</h4>
          <template v-if="!section.completed || expanded || term">
            <section v-for="group in section.groups" :key="group.parent.id">
              <h4>{{ group.parent.title }}</h4>
              <button
                v-for="child in group.children"
                :key="child.id"
                type="button"
                class="task-choice"
                :class="{ chosen: selectedId === child.id }"
                @click="$emit('pick', child)"
              >
                {{ child.title }}<Check v-if="selectedId === child.id" :size="15" />
              </button>
            </section>
          </template>
        </div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.memo-task-picker {
  position: absolute;
  z-index: 3;
  top: 0;
  left: calc(100% + 12px);
  width: 270px;
  padding: 12px;
  background: white;
  border: 1px solid #e9e7e3;
  border-radius: 14px;
  box-shadow:
    0 12px 36px #241e151a,
    0 2px 5px #241e1508;
  font-size: 14px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
label {
  display: flex;
  gap: 8px;
  align-items: center;
  border-radius: 8px;
  background: #f6f6f5;
  padding: 8px 10px;
  color: #757575;
}
label:focus-within {
  box-shadow: inset 0 0 0 1px #d2d2d0;
}
input {
  min-width: 0;
  flex: 1;
  background: none;
  outline: none;
  border: none;
  color: #242321;
  padding: 0;
}
.task-results {
  overflow-y: auto;
  max-height: min(300px, calc(50dvh + 60px));
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
h4 {
  margin: 12px 9px 4px;
  color: #726f68;
  font-size: 12px;
  font-weight: 500;
}
button {
  background: none;
  border: none;
  display: flex;
  align-items: center;
  width: 100%;
  gap: 5px;
  padding: 8px 9px;
  border-radius: 7px;
  text-align: left;
  color: inherit;
}
button:hover {
  background: #f5f4f2;
}
button.chosen {
  background: #eef4ec;
  color: #33563a;
}
button svg {
  flex: none;
}
.task-choice {
  justify-content: space-between;
}
.finished {
  margin-top: 9px;
  font-size: 13px;
  color: #625f58;
}
.finished[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
p {
  color: #726f68;
  margin: 20px 6px 10px;
  text-align: center;
}
p button {
  margin-top: 8px;
  justify-content: center;
  color: #252421;
  text-decoration: underline;
}
/* Keep the side picker inside the viewport beside the centered 800px editor. */
@media (max-width: 1400px) {
  .memo-task-picker {
    top: 68px;
    left: auto;
    right: 20px;
    max-width: calc(100% - 40px);
  }
  .task-results {
    max-height: min(252px, calc(100dvh - 208px));
  }
}
@media (max-width: 560px) {
  input {
    font-size: 16px;
  }
  .memo-task-picker {
    top: 59px;
    right: 12px;
    max-width: calc(100% - 24px);
  }
}
@media (max-height: 440px) {
  .memo-task-picker {
    top: 0;
  }
  .task-results {
    max-height: calc(90dvh - 80px);
  }
}
</style>

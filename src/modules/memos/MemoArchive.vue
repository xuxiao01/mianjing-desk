<script setup lang="ts">
import { NDrawer, NDrawerContent, NPagination } from 'naive-ui';
import { Archive, CheckSquare, Square, Trash2, Undo2 } from 'lucide-vue-next';
import type { Memo } from './memos';

const show = defineModel<boolean>('show', { required: true });
const page = defineModel<number>('page', { default: 1 });
defineProps<{
  pageSize: number;
  total: number;
  busy: boolean;
  loading?: boolean;
  error?: string;
  memos: (Memo & { archivedAt: number })[];
}>();
defineEmits<{ retry: []; restore: [id: string]; delete: [memo: Memo] }>();
const stamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
</script>
<template>
  <NDrawer v-model:show="show" width="min(460px, 100vw)" placement="right" class="memo-drawer">
    <NDrawerContent title="已撕下" closable>
      <div v-if="loading" class="archive-empty">正在读取…</div>
      <div v-else-if="error" class="archive-empty" role="alert">
        {{ error }}<button @click="$emit('retry')">重新读取</button>
      </div>
      <div v-else-if="!memos.length" class="archive-empty">
        <Archive :size="30" :stroke-width="1.4" />还没有撕下的便签
      </div>
      <article
        v-for="memo in memos"
        :key="memo.id"
        :inert="busy || !!error"
        :style="{ '--paper': memo.color }"
      >
        <time :datetime="new Date(memo.archivedAt).toISOString()"
          >{{ stamp.format(memo.archivedAt) }} 撕下</time
        >
        <h3 v-if="memo.title">{{ memo.title }}</h3>
        <p v-if="memo.mode === 'text'">{{ memo.lines.map((line) => line.text).join('\n') }}</p>
        <ul v-else>
          <li v-for="(line, i) in memo.lines" :key="i" :class="{ done: line.done }">
            <component
              :is="line.done ? CheckSquare : Square"
              :size="16"
              :aria-label="line.done ? '已完成' : '未完成'"
            />{{ line.text }}
          </li>
        </ul>
        <footer>
          <button type="button" class="discard" @click="$emit('delete', memo)">
            <Trash2 :size="15" />永久删除
          </button>
          <button type="button" @click="$emit('restore', memo.id)">
            <Undo2 :size="15" />重新贴回
          </button>
        </footer>
      </article>
      <NPagination
        v-if="total > pageSize"
        v-model:page="page"
        :page-size="pageSize"
        :item-count="total"
        :page-slot="5"
        :disabled="busy"
      />
    </NDrawerContent>
  </NDrawer>
</template>
<style scoped>
.archive-empty {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: 25vh 0;
  color: var(--muted);
}
article {
  margin-bottom: 16px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--paper) 60%, white);
  padding: 18px;
  overflow-wrap: anywhere;
  color: #312f2c;
}
time {
  font-size: 12px;
  color: #635f58;
}
h3 {
  font-size: 17px;
  margin: 12px 0 0;
}
p,
ul {
  margin: 10px 0 16px;
  line-height: 1.75;
  font-size: 15px;
  padding: 0;
  white-space: pre-wrap;
}
li {
  list-style: none;
  display: flex;
  gap: 8px;
}
li svg {
  flex: none;
  margin-top: 5px;
}
.done {
  text-decoration: line-through;
  color: #706e68;
}
footer,
button {
  display: flex;
  align-items: center;
}
footer {
  justify-content: space-between;
  gap: 8px;
  border-top: 1px solid #302a2214;
  padding-top: 10px;
}
button {
  font-size: 13px;
  border: 0;
  border-radius: 7px;
  padding: 8px 12px;
  gap: 6px;
  background: #ffffffa6;
  color: inherit;
}
button:hover {
  background: white;
}
.discard {
  background: none;
  color: #864236;
}
@media (max-width: 600px) {
  :global(.memo-drawer.n-drawer) {
    width: 100vw !important;
  }
}
</style>

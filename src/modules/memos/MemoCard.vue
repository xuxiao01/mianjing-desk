<script setup lang="ts">
import { computed, ref } from 'vue';
import { NPopover } from 'naive-ui';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MoreHorizontal,
  Pencil,
  StickyNote,
  GripHorizontal,
} from 'lucide-vue-next';
import MemoColors from './MemoColors.vue';
import type { Color, Memo } from './memos';

const props = defineProps<{ memo: Memo; manual: boolean; first: boolean; last: boolean }>();
const emit = defineEmits<{
  edit: [];
  peel: [];
  move: [delta: number];
  toggle: [index: number];
  pick: [color: Color];
  drag: [event: PointerEvent];
}>();
const open = ref(false);
const more = ref<HTMLButtonElement>();
const done = computed(() => props.memo.lines.filter((l) => l.done).length);
const label = computed(
  () =>
    props.memo.title || props.memo.lines.find((l) => l.text.trim())?.text.slice(0, 28) || '便签',
);
function closeMenu() {
  open.value = false;
  more.value?.focus();
}
</script>
<template>
  <article class="memo-paper" :aria-label="label" :style="{ '--paper': memo.color }">
    <button
      class="memo-open"
      type="button"
      :aria-label="'编辑' + label"
      @click="emit('edit')"
    ></button>
    <span
      v-if="manual"
      class="memo-grip"
      title="拖动排序"
      aria-hidden="true"
      @pointerdown="emit('drag', $event)"
      ><GripHorizontal :size="18" :stroke-width="2.6"
    /></span>
    <header>
      <h3 v-if="memo.title">{{ memo.title }}</h3>
      <NPopover v-model:show="open" trigger="click" placement="bottom-end" :show-arrow="false">
        <template #trigger
          ><button
            ref="more"
            class="memo-more"
            type="button"
            :aria-label="label + '的更多操作'"
            :aria-expanded="open"
            @keydown.esc="closeMenu"
          >
            <MoreHorizontal :size="19" /></button
        ></template>
        <div class="memo-options" @keydown.esc="closeMenu">
          <MemoColors
            :color="memo.color"
            @pick="
              closeMenu();
              emit('pick', $event);
            "
          />
          <button
            type="button"
            @click="
              closeMenu();
              emit('edit');
            "
          >
            <Pencil :size="15" />编辑
          </button>
          <button
            v-if="manual"
            type="button"
            :disabled="first"
            @click="
              closeMenu();
              emit('move', -1);
            "
          >
            <ArrowLeft :size="15" />前移
          </button>
          <button
            v-if="manual"
            type="button"
            :disabled="last"
            @click="
              closeMenu();
              emit('move', 1);
            "
          >
            <ArrowRight :size="15" />后移
          </button>
        </div>
      </NPopover>
    </header>
    <div v-if="memo.mode === 'text'" class="memo-copy">
      {{ memo.lines.map((l) => l.text).join('\n') }}
    </div>
    <ul v-else>
      <li
        v-for="(line, index) in memo.lines.slice(0, 4)"
        :key="index"
        :class="{ checked: line.done }"
      >
        <button
          class="tick"
          type="button"
          role="checkbox"
          :aria-checked="line.done"
          :aria-label="line.text"
          @click="emit('toggle', index)"
        >
          <span><Check v-if="line.done" :size="14" :stroke-width="3" /></span>
        </button>
        <span>{{ line.text }}</span>
        <small v-if="index === 3 && memo.lines.length > 4"
          >还有 {{ memo.lines.length - 4 }} 项</small
        >
      </li>
    </ul>
    <div class="memo-foot">
      <span
        v-if="memo.mode === 'list'"
        class="memo-progress"
        :title="'已完成 ' + done + ' 项，共 ' + memo.lines.length + ' 项'"
        >{{ done }}/{{ memo.lines.length }}</span
      >
      <button class="memo-peel" type="button" @click="emit('peel')">
        <StickyNote :size="15" />撕下
      </button>
    </div>
  </article>
</template>
<style scoped>
.memo-paper {
  height: 100%;
  position: relative;
  --shade: color-mix(in srgb, var(--paper) 60%, white);
  background: linear-gradient(145deg, #ffffff1c, transparent 60%, #ffffff36), var(--shade);
  color: #292822;
  padding: 29px 22px 12px;
  display: flex;
  flex-direction: column;
  border-radius: 12px 12px 26px 12px;
  box-shadow:
    inset 0 0 0 1px #6e562008,
    0 2px 3px #4a332109,
    0 6px 12px -6px #4a332122;
  transition:
    transform 0.17s,
    box-shadow 0.17s;
}
.memo-paper::after {
  content: '';
  pointer-events: none;
  position: absolute;
  right: 0;
  bottom: 0;
  width: 25px;
  height: 25px;
  border-radius: 100% 0 100% 0;
  background: linear-gradient(
    135deg,
    #ffffffb0 35%,
    var(--shade) 56%,
    color-mix(in srgb, var(--paper) 80%, #5a4322) 85%
  );
  box-shadow: -2px -2px 5px #54331412;
  transform-origin: bottom right;
  transition: transform 0.2s;
}
.memo-grip {
  position: absolute;
  top: 0;
  left: 50%;
  transform: translateX(-50%);
  width: 56px;
  height: 28px;
  display: grid;
  place-items: center;
  cursor: grab;
  color: #38332866;
  user-select: none;
  touch-action: none;
  -webkit-user-select: none;
}
.memo-grip:hover {
  color: #383328be;
}
.memo-peel {
  position: relative;
  margin-left: auto;
  gap: 5px;
  min-height: 32px;
  padding: 0 7px;
  border-radius: 7px;
  color: #514d45;
  font-size: 13px;
}
.memo-peel svg {
  transform: scaleY(-1);
}
.memo-peel:hover {
  background: #281b0c0a;
  color: #1d1915;
}
@media (hover: hover) {
  .memo-paper:hover {
    transform: translateY(-2px);
    box-shadow:
      0 3px 4px #46250809,
      0 10px 18px -9px #54381935;
  }
  .memo-paper:has(.memo-peel:hover)::after {
    transform: scale(1.2);
  }
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: inherit;
  border: 0;
  background: transparent;
}
.memo-open {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.memo-open:focus-visible {
  outline: 2px solid #665942;
  outline-offset: 4px;
}
header {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: 28px;
  margin-bottom: 7px;
  gap: 8px;
}
h3,
li > span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
h3 {
  margin: 0 auto 0 0;
  font-size: 18px;
  line-height: 1.55;
  font-weight: 650;
  letter-spacing: 0.3px;
}
.memo-more {
  position: relative;
  width: 32px;
  height: 30px;
  flex: none;
  margin-right: -8px;
  border-radius: 6px;
  color: #302c26b0;
}
.memo-more:hover,
.memo-more[aria-expanded='true'] {
  background: #1111;
}
.memo-options {
  display: grid;
  gap: 2px;
}
.memo-options > button {
  justify-content: flex-start;
  gap: 9px;
  border-radius: 5px;
  padding: 7px;
  font-size: 14px;
}
.memo-options > button:hover:enabled {
  background: var(--surface-2);
}

.memo-options > div {
  border-bottom: 1px solid var(--line);
  padding: 3px 0 10px;
  margin: 0 0 5px;
}
.memo-copy {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 5;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.memo-copy,
ul {
  font-size: 15px;
  line-height: 1.6;
  letter-spacing: 0.18px;
}
ul {
  padding: 0;
  list-style: none;
  margin: 0;
}
li {
  display: flex;
  gap: 4px;
  align-items: center;
  height: 29px;
}
.tick {
  position: relative;
  flex: none;
  height: 30px;
  width: 28px;
  margin-left: -6px;
  border-radius: 5px;
}
.tick span {
  width: 16px;
  height: 16px;
  display: grid;
  place-items: center;
  border-radius: 4px;
  box-shadow: inset 0 0 0 1.5px #2f312ba6;
}
.checked .tick span {
  background: #4e704f;
  color: white;
}
.checked > span {
  pointer-events: none;
  text-decoration: line-through;
  opacity: 0.55;
}
li small {
  margin-left: auto;
  white-space: nowrap;
  color: #6f675e;
  font-size: 12px;
}
.memo-foot {
  display: flex;
  align-items: center;
  margin-top: auto;
  gap: 7px;
  color: #6f675e;
  font-size: 13px;
  line-height: 18px;
  padding-top: 3px;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 600px) {
  .memo-paper {
    padding: 26px 19px 9px;
  }
  li {
    height: 28px;
  }
  .memo-grip {
    height: 27px;
  }
  .memo-foot {
    font-size: 12px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .checked .tick span {
    animation: pop 0.25s ease-out;
  }
  @keyframes pop {
    50% {
      transform: scale(1.24);
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .memo-paper,
  .memo-paper::after {
    transition: none;
  }
}
</style>

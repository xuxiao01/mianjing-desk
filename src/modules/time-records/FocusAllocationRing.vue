<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { formatFocusPercent } from './focusModel';

type Row = {
  task: { id: string; title: string };
  percent: number;
  color: string;
  locked?: boolean;
};
const props = defineProps<{ rows: readonly Row[]; activeId?: string; maximum: number }>();
const emit = defineEmits<{
  select: [id: string];
  adjust: [id: string, value: number];
  finish: [id: string, cancel: boolean];
}>();

// One revolution represents 100 percentage points. Keep the leading edge of
// the dragged slice stationary as preceding slices change their shares.
const svg = ref<SVGSVGElement>();
const origin = ref(0);
const arcs = computed(() => {
  let offset = origin.value;
  return props.rows.map((row) => {
    const start = offset;
    offset += row.percent;
    const gap = Math.min(0.16, row.percent / 6);
    return {
      ...row,
      id: row.task.id,
      start,
      end: offset,
      length: row.percent === 100 ? 100 : row.percent - gap * 2,
      angle: (start + (row.percent === 100 ? 0 : gap)) * 3.6 - 90,
      draggable: !row.locked && props.maximum > 0,
    };
  });
});
const handle = computed(() => arcs.value.find((a) => a.id === props.activeId && a.draggable));
const drag = ref<{
  id: string;
  pointer: number;
  angle: number;
  initial: number;
  value: number;
  start: number;
  originalOrigin: number;
  moved: boolean;
}>();

function angle(e: PointerEvent) {
  const box = svg.value!.getBoundingClientRect();
  const dx = e.clientX - box.left - box.width / 2;
  const dy = e.clientY - box.top - box.height / 2;
  if (Math.hypot(dx, dy) < box.width * 0.18) return;
  return (Math.atan2(dy, dx) * 50) / Math.PI;
}
function begin(e: PointerEvent, arc: (typeof arcs.value)[number]) {
  if (drag.value || e.button !== 0 || !props.activeId) return;
  emit('select', arc.id);
  const start = angle(e);
  if (!arc.draggable || start === undefined) return;
  svg.value!.setPointerCapture(e.pointerId);
  drag.value = {
    id: arc.id,
    pointer: e.pointerId,
    angle: start,
    value: arc.percent,
    initial: arc.percent,
    start: arc.start,
    originalOrigin: origin.value,
    moved: false,
  };
}
// Accumulate each angular delta (including wrap-around), render the last value once per frame.
let frame: number | undefined;
function flushMove() {
  if (frame === undefined) return;
  cancelAnimationFrame(frame);
  frame = undefined;
  const d = drag.value;
  if (d) emit('adjust', d.id, Math.round(d.value));
}
onBeforeUnmount(() => {
  if (frame !== undefined) cancelAnimationFrame(frame);
});
function move(e: PointerEvent) {
  const d = drag.value;
  if (!d || d.pointer !== e.pointerId) return;
  const next = angle(e);
  if (next === undefined) return;
  const delta = ((next - d.angle + 150) % 100) - 50;
  if (!d.moved && Math.abs(delta) < 0.8) return;
  d.moved = true;
  d.angle = next;
  d.value = Math.min(props.maximum, Math.max(0, d.value + delta));
  frame ??= requestAnimationFrame(flushMove);
}
watch(
  () => props.rows,
  () => {
    const d = drag.value;
    if (!d) return;
    const arc = arcs.value.find((a) => a.id === d.id);
    if (!arc?.draggable || props.activeId !== d.id) {
      drag.value = undefined;
      return;
    }
    origin.value =
      arc.percent === d.initial ? d.originalOrigin : origin.value + d.start - arc.start;
  },
  { flush: 'post' },
);
function finish(e: PointerEvent, cancel: boolean) {
  const d = drag.value;
  if (!d || d.pointer !== e.pointerId) return;
  if (cancel && frame !== undefined) {
    cancelAnimationFrame(frame);
    frame = undefined;
  } else flushMove();
  drag.value = undefined;
  if (!d.moved) return;
  if (cancel || Math.round(d.value) === d.initial) origin.value = d.originalOrigin;
  emit('finish', d.id, cancel);
}
</script>

<template>
  <div class="allocation-ring" :class="{ dragging: drag }">
    <!-- The task list and range input are keyboard alternatives for every slice. -->
    <svg
      ref="svg"
      viewBox="0 0 260 260"
      aria-hidden="true"
      @pointermove="move"
      @pointerup="finish($event, false)"
      @pointercancel="finish($event, true)"
      @lostpointercapture="finish($event, true)"
    >
      <g
        v-for="arc in arcs.filter((a) => a.percent > 0)"
        :key="arc.id"
        class="slice"
        :class="{ active: activeId === arc.id, draggable: arc.draggable }"
        @pointerdown="begin($event, arc)"
        @click="activeId && !drag && $emit('select', arc.id)"
      >
        <title>{{ arc.task.title }} · {{ formatFocusPercent(arc.percent) }}</title>
        <circle
          cx="130"
          cy="130"
          r="103"
          fill="none"
          :stroke="arc.color"
          :stroke-width="activeId === arc.id ? 40 : 38"
          pathLength="100"
          :stroke-dasharray="arc.length + ' 100'"
          :transform="'rotate(' + arc.angle + ' 130 130)'"
        />
      </g>
      <g
        v-if="handle"
        class="grip"
        :transform="'rotate(' + handle.end * 3.6 + ' 130 130)'"
        @pointerdown="begin($event, handle)"
      >
        <circle cx="130" cy="27" r="15" fill="transparent" />
        <circle cx="130" cy="27" r="7" fill="white" :stroke="handle.color" stroke-width="2.5" />
      </g>
    </svg>
  </div>
</template>
<style scoped>
.allocation-ring {
  width: min(100%, 280px);
  aspect-ratio: 1;
  user-select: none;
}
svg {
  touch-action: none;
  display: block;
  width: 100%;
  overflow: visible;
}
.slice {
  cursor: pointer;
}
.slice.draggable,
.grip {
  cursor: grab;
}
.dragging .slice,
.dragging .grip {
  cursor: grabbing;
}
.slice:hover {
  filter: brightness(0.96);
}
.grip {
  filter: drop-shadow(0 1px 2px #152c3626);
}
@media (max-width: 639px) {
  .allocation-ring {
    width: min(100%, 200px);
  }
}
</style>

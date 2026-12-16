<script setup lang="ts">
import { computed, useId } from 'vue';
import { formatFocusPercent } from './focusModel';

const props = defineProps<{
  rows: readonly { task: { id: string; title: string }; percent: number; color: string }[];
  activeId?: string;
}>();
defineEmits<{ select: [id: string] }>();

const gradientId = useId();
const radians = Math.PI / 180;
function point(angle: number, radius: number) {
  return [130 + Math.sin(angle * radians) * radius, 130 - Math.cos(angle * radians) * radius];
}

// Tangent corner arcs shrink on narrow slices so even a 1% allocation has a visible gap.
function sector(start: number, end: number, active: boolean) {
  const outer = active ? 124 : 119;
  const inner = 83;
  const corner = Math.min(10, ((end - start) * radians * inner) / 3);
  const a = Math.asin(corner / (outer - corner)) / radians;
  const b = Math.asin(corner / (inner + corner)) / radians;
  const top = Math.sqrt(outer * (outer - 2 * corner));
  const bottom = Math.sqrt(inner * (inner + 2 * corner));
  const round = 'A ' + corner + ' ' + corner + ' 0 0 1';
  return [
    'M',
    point(start + a, outer),
    'A',
    outer,
    outer,
    0,
    Number(end - start - 2 * a > 180),
    1,
    point(end - a, outer),
    round,
    point(end, top),
    'L',
    point(end, bottom),
    round,
    point(end - b, inner),
    'A',
    inner,
    inner,
    0,
    Number(end - start - 2 * b > 180),
    0,
    point(start + b, inner),
    round,
    point(start, bottom),
    'L',
    point(start, top),
    round,
    point(start + a, outer),
    'Z',
  ].join(' ');
}

const arcs = computed(() => {
  let offset = 0;
  return props.rows
    .filter((row) => row.percent > 0)
    .map(({ task, percent, color }, i) => {
      const start = offset;
      offset += percent * 3.6;
      const gap = Math.min(1.45, percent * 0.45);
      const active = task.id === props.activeId;
      const [x1, y1] = point(start, 105);
      const [x2, y2] = point(start + Math.min(180, percent * 3.6), 105);
      return {
        ...task,
        percent,
        color,
        active,
        x1,
        y1,
        x2,
        y2,
        gradient: gradientId + '-arc-' + i,
        path: percent === 100 ? '' : sector(start + gap, offset - gap, active),
      };
    });
});
</script>

<template>
  <div class="allocation-ring" :class="{ interactive: activeId !== undefined }">
    <svg viewBox="0 0 260 260" aria-hidden="true">
      <defs>
        <linearGradient
          v-for="arc in arcs"
          :id="arc.gradient"
          :key="arc.id"
          gradientUnits="userSpaceOnUse"
          :x1="arc.x1"
          :x2="arc.x2"
          :y1="arc.y1"
          :y2="arc.y2"
        >
          <stop :stop-color="'color-mix(in srgb, ' + arc.color + ' 68%, white)'" />
          <stop offset=".53" :stop-color="arc.color" />
          <stop offset="1" :stop-color="'color-mix(in srgb, ' + arc.color + ' 82%, black)'" />
        </linearGradient>
      </defs>
      <!-- Keyboard and zero-percent selections are provided by the task list. -->
      <g
        v-for="arc in arcs"
        :key="arc.id"
        class="slice"
        :class="{ active: arc.active }"
        :style="{ color: arc.color }"
        @click="activeId !== undefined && $emit('select', arc.id)"
      >
        <title>{{ arc.title }} · {{ formatFocusPercent(arc.percent) }}</title>
        <path v-if="arc.path" :d="arc.path" :fill="'url(#' + arc.gradient + ')'" />
        <circle
          v-else
          cx="130"
          cy="130"
          r="103"
          fill="none"
          :stroke="'url(#' + arc.gradient + ')'"
          :stroke-width="arc.active ? 41 : 36"
        />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.allocation-ring {
  display: grid;
  place-items: center;
  width: min(100%, 260px);
  aspect-ratio: 1;
}
svg {
  display: block;
  width: 100%;
  overflow: visible;
}
.interactive .slice {
  cursor: pointer;
}
.slice.active,
.slice:hover {
  filter: drop-shadow(0 3px 5px color-mix(in srgb, currentColor 25%, transparent));
}
@media (prefers-reduced-motion: no-preference) {
  .slice {
    transition: filter 0.15s ease;
  }
}
@media (max-width: 639px) {
  .allocation-ring {
    width: min(100%, 200px);
  }
}
</style>

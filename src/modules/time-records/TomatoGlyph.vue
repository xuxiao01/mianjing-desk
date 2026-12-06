<script setup lang="ts">
import type { TomatoGrade } from './focusModel';

defineProps<{ grade: TomatoGrade; half?: boolean }>();
</script>

<template>
  <span class="tomato-glyph" :data-grade="grade" :class="{ 'is-half': half }" aria-hidden="true" />
</template>

<style scoped>
.tomato-glyph {
  --tomato-position: 0%;
  position: relative;
  display: inline-block;
  flex: none;
  width: 1.125em;
  height: 1.125em;
  font-size: 24px;
}
.tomato-glyph[data-grade='silver'] {
  --tomato-position: 50%;
}
.tomato-glyph[data-grade='gold'] {
  --tomato-position: 100%;
}
.tomato-glyph::before,
.tomato-glyph.is-half::after {
  position: absolute;
  inset: 0;
  background: url('./tomato-rewards.png') var(--tomato-position) center / 300% 100% no-repeat;
  image-rendering: pixelated;
  content: '';
}
.tomato-glyph.is-half::before {
  opacity: 0.3;
}
.tomato-glyph.is-half::after {
  clip-path: inset(0 50% 0 0);
}
</style>

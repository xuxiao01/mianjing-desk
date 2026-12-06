<script setup lang="ts">
import type { TomatoGrade } from './focusModel';

defineProps<{ grade: TomatoGrade; half?: boolean }>();
</script>

<template>
  <span class="tomato-glyph" :data-grade="grade" :class="{ 'is-half': half }" aria-hidden="true" />
</template>

<style scoped>
.tomato-glyph {
  --tomato-ink: #c8493c;
  position: relative;
  display: inline-block;
  flex: none;
  width: 1.15em;
  height: 1.15em;
  font-size: 24px;
}
.tomato-glyph[data-grade='silver'] {
  --tomato-ink: #8d929c;
}
.tomato-glyph[data-grade='gold'] {
  --tomato-ink: #be8a1b;
}
.tomato-glyph::before {
  position: absolute;
  inset: 25% 7% 7%;
  border: 1px solid var(--tomato-ink);
  border-radius: 45% 45% 49% 49%;
  background: var(--tomato-ink);
  content: '';
}
.tomato-glyph.is-half::before {
  background: linear-gradient(90deg, var(--tomato-ink) 50%, transparent 50%);
}
.tomato-glyph::after {
  position: absolute;
  inset: 5% 29% auto;
  height: 31%;
  background: var(--tomato-ink);
  clip-path: polygon(0 26%, 39% 48%, 48% 0, 62% 48%, 100% 22%, 79% 100%, 22% 100%);
  content: '';
}
</style>

<script setup lang="ts">
import type { Mastery } from '@/shared/types/domain';
import MasteryPill, { type MasteryTone } from './MasteryPill.vue';

defineProps<{ mastery: Mastery }>();
const tones: Record<Mastery, MasteryTone> = {
  不会: 'weak',
  模糊: 'uncertain',
  基本掌握: 'known',
  熟练: 'fluent',
};
</script>
<template>
  <MasteryPill :label="mastery" :tone="tones[mastery]" />
</template>

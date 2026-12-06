<script setup lang="ts">
import {
  masteries,
  type Mastery,
  type Question,
  type QuestionMetaPatch,
} from '@/shared/types/domain';
import MasterySelect, { type MasteryOption } from '@/shared/components/MasterySelect.vue';

defineProps<{
  question: Pick<Question, 'title' | 'mastery'>;
  busy: boolean;
  save: (patch: QuestionMetaPatch) => Promise<boolean>;
}>();
const tones = { 不会: 'weak', 模糊: 'uncertain', 基本掌握: 'known', 熟练: 'fluent' } as const;
const options: MasteryOption[] = masteries.map((value) => ({
  value,
  label: value,
  tone: tones[value],
}));
</script>

<template>
  <MasterySelect
    :title="question.title"
    :value="question.mastery"
    :busy="busy"
    :options="options"
    :save="(value) => save({ mastery: value as Mastery })"
  />
</template>

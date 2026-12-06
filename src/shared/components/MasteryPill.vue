<script lang="ts">
export type MasteryTone = 'weak' | 'uncertain' | 'known' | 'fluent' | 'neutral';
</script>
<script setup lang="ts">
defineProps<{ label: string; tone: MasteryTone }>();
</script>
<template>
  <span class="mastery-badge" :class="tone">{{ label }}</span>
</template>
<style scoped>
.mastery-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 2px 7px;
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
.weak {
  background: #fee2e2;
  color: #b91c1c;
}
.uncertain {
  background: #ffedd5;
  color: #9a3412;
}
.known {
  background: #dcfce7;
  color: #166534;
}
.fluent {
  background: #15803d;
  color: #ffffff;
}

.neutral {
  background: var(--surface-2);
  color: var(--muted);
}
</style>

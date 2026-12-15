<script setup lang="ts">
import { Check } from 'lucide-vue-next';
import { colors, type Color } from './memos';
defineProps<{ color: Color }>();
defineEmits<{ pick: [color: Color] }>();
</script>
<template>
  <div class="swatches" role="group" aria-label="纸张颜色">
    <button
      v-for="[name, value] in colors"
      :key="value"
      type="button"
      :aria-label="name"
      :title="name"
      :aria-pressed="value === color"
      @click="$emit('pick', value)"
    >
      <span :style="{ background: value }"
        ><Check v-if="value === color" :size="14" :stroke-width="2.6"
      /></span>
    </button>
  </div>
</template>
<style scoped>
.swatches {
  display: flex;
  gap: 3px;
}
button {
  background: transparent;
  border: 0;
  padding: 4px;
  color: #27251f;
}
span {
  width: 21px;
  height: 21px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1px #39230b20;
}
[aria-pressed='true'] span {
  outline: 1.5px solid currentColor;
  outline-offset: 2px;
}
button:hover span {
  transform: scale(1.09);
}
</style>

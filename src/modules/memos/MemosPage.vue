<script setup lang="ts">
import { personalScope } from '@/modules/personal/access';
import MemoBoard from './MemoBoard.vue';
</script>
<template>
  <MemoBoard v-if="personalScope !== null" :key="personalScope" :scope="personalScope" />
</template>

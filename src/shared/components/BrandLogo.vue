<script setup lang="ts">
defineProps<{ size: number }>();
const src = `${import.meta.env.BASE_URL}brand/x2-penguins-256.png`;
</script>

<template>
  <img :src="src" :width="size" :height="size" alt="" />
</template>

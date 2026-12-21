<script setup lang="ts">
defineProps<{ size: number }>();
const src = `${import.meta.env.BASE_URL}brand/x2-penguins-256.png?v=2235b17a`;
</script>

<template>
  <img :src="src" :width="size" :height="size" alt="" />
</template>

<style scoped>
img {
  flex: none;
  border-radius: 22%;
}
</style>

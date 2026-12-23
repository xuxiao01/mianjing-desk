<script setup lang="ts">
import { computed } from 'vue';
import { NOTEBOOK_COVERS, type NotebookCover } from './notebookCovers';

const props = defineProps<{ cover: NotebookCover; name?: string }>();
// Split a Chinese subtitle such as “-基础题” for display only. Keep hyphenated words intact.
const heading = computed(() => {
  const parts = props.name?.match(/^(.+?)\s*[-－—]\s*(\p{Script=Han}[^-－—]*)$/u);
  return { title: parts?.[1] ?? props.name, subtitle: parts?.[2] };
});
</script>

<template>
  <span class="book" :data-cover="cover" aria-hidden="true">
    <span class="book-face">
      <img
        class="notebook-card-cover"
        :src="NOTEBOOK_COVERS[cover].src"
        alt=""
        loading="lazy"
        decoding="async"
      />
      <span v-if="name" class="book-heading">
        <span class="notebook-card-name">{{ heading.title }}</span>
        <span v-if="heading.subtitle" class="book-subtitle">{{ heading.subtitle }}</span>
      </span>
    </span>
  </span>
</template>

<style scoped>
.book {
  container-type: inline-size;
  position: relative;
  display: block;
  aspect-ratio: 3 / 4;
  border-radius: 3% 5% 5% 3%;
  background: var(--binding);
}
[data-cover='mars'] {
  --binding: #1d0e0b;
  --foil: #ffbf94;
  --planet: 34%;
}
[data-cover='saturn'] {
  --binding: #0e1620;
  --foil: #c6d5e8;
  --planet: 59%;
}
[data-cover='neptune'] {
  --binding: #061327;
  --foil: #a7d4ff;
  --planet: 46%;
}
[data-cover='nebula'] {
  --binding: #1d1024;
  --foil: #efc1f4;
  --planet: 44%;
}
/* Exposed paper edges below the front cover. */
.book::before {
  content: '';
  position: absolute;
  inset: auto 1% 0.7% 1.4%;
  height: 5%;
  border-radius: 0 0 5cqw 3cqw;
  background:
    linear-gradient(90deg, #6c6354, #efece6 5%, transparent 15%),
    repeating-linear-gradient(#fffcf7, #d8d4ce 1.5px);
}
.book-face {
  position: absolute;
  inset: 0 0 2.3%;
  overflow: hidden;
  border-radius: 3% 5% 4% 2%;
  background: var(--binding);
  box-shadow: 0 1px 3px #0005;
  padding: max(36px, 24%) 6% 0 11%;
  color: var(--foil);
}
.book-face::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(
    90deg,
    #0005,
    #ffffff18 1%,
    #ffffff08 2%,
    #0001 3.5%,
    #0005 4.5%,
    #fff1 5.3%,
    transparent 6.2%
  );
  box-shadow:
    inset 0 1px 0 #fff2,
    inset -1px 0 2px #fff2;
}
.notebook-card-cover {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 54%;
  object-fit: cover;
  object-position: var(--planet) center;
  mask-image: linear-gradient(transparent, black 18%);
}
[data-cover='saturn'] .notebook-card-cover {
  height: 51%;
}
.book-heading {
  position: relative;
  display: block;
}
.notebook-card-name,
.book-subtitle {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  line-height: 1.3;
}
.notebook-card-name {
  -webkit-line-clamp: 2;
  text-wrap: balance;
  color: white;
  font-size: max(14px, 8.7cqw);
  font-weight: 650;
  letter-spacing: -0.025em;
}
.book-subtitle {
  -webkit-line-clamp: 1;
  margin-top: 3cqw;
  font-size: max(12px, 6.3cqw);
  font-weight: 500;
  letter-spacing: 0.05em;
}
@container (max-width: 175px) {
  .book-subtitle {
    margin-top: 2cqw;
  }
}
</style>

<script setup lang="ts">
import { ref, onBeforeUnmount } from 'vue';
const lines = [
  '小 X 申请了一条小鱼！',
  '今天的灵感，先贴在这里。',
  '大 X 说，记得起来走走～',
  '别急，一次做一件事。',
  '嘘，今天的计划很酷。',
];
const speech = ref('');
const jumps = ref(0);
let timer: number;
function jump() {
  jumps.value++;
}
function say(text: string) {
  jump();
  speech.value = text;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    speech.value = '';
  }, 3200);
}
function chat() {
  const choices = lines.filter((line) => line !== speech.value);
  say(choices[Math.floor(Math.random() * choices.length)]);
}
onBeforeUnmount(() => window.clearTimeout(timer));
defineExpose({ jump, cheer: () => say('全打勾啦，今天也很厉害！') });
</script>
<template>
  <div class="board-corner">
    <div aria-live="polite">
      <span v-if="speech">{{ speech }}</span>
    </div>
    <button type="button" aria-label="和大 X、小 X 打个招呼" @click="chat">
      <svg
        aria-hidden="true"
        viewBox="0 0 200 135"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          d="M18 47Q26 43 25 31Q29 43 37 43Q28 46 30 58Q25 47 18 47ZM12 59L14 66M9 64L17 61M152 19L157 8M162 25L176 16M165 34L175 33"
        />
        <path d="M164 63C139 45 157 38 163 51C170 35 183 44 164 63Z" stroke="#ffbdc2" />
      </svg>
      <img
        :key="jumps"
        src="./board-mascot.png"
        width="100"
        height="100"
        alt=""
        :class="{ jump: jumps > 0 }"
      />
    </button>
  </div>
</template>
<style scoped>
.board-corner {
  display: flex;
  align-items: center;
  margin-right: -10px;
  position: relative;
}
button {
  background: none;
  border: none;
  padding: 0;
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 135px;
  color: #e9ac46;
  flex: none;
}
button:focus-visible {
  outline-color: #514f4a;
}
svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.9;
}
img {
  filter: drop-shadow(0 3px 1px #553a1d14);
  width: 72%;
  height: auto;
  transition: transform 0.2s;
}
span {
  display: block;
  background: #fff2ce;
  color: #302d26;
  padding: 10px 14px;
  border-radius: 16px 16px 2px 16px;
  transform: rotate(-3deg);
  font-weight: 500;
  font-size: 14px;
}
@media (hover: hover) {
  button:hover img {
    transform: rotate(-5deg) translateY(-4px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .jump {
    animation: hop 0.35s ease-in-out;
  }
  @keyframes hop {
    45% {
      transform: translateY(-12px) rotate(5deg);
    }
    80% {
      transform: scale(1.06, 0.94);
    }
  }
}
@media (max-width: 600px) {
  .board-corner:has(span) {
    margin-top: 36px;
  }
  button {
    width: 108px;
  }
  span {
    position: absolute;
    bottom: 88px;
    right: 12px;
    width: max-content;
    max-width: 210px;
    font-size: 12px;
    padding: 7px 9px;
  }
  .board-corner {
    margin-right: -8px;
  }
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { createPenguinScene, type PenguinState } from './penguinRun';

const props = defineProps<{ elapsedMs: number; state: PenguinState }>();
const scene = ref<SVGSVGElement>();
const pet = ref<HTMLButtonElement>();
let animator: ReturnType<typeof createPenguinScene> | undefined;

onMounted(() => {
  animator = createPenguinScene(scene.value!, pet.value!);
  animator.sync(props.elapsedMs, props.state);
});
watch(
  () => [props.elapsedMs, props.state] as const,
  ([elapsed, state]) => animator?.sync(elapsed, state),
);
onBeforeUnmount(() => animator?.dispose());
</script>

<template>
  <div class="penguin-run" :data-state="state">
    <svg ref="scene" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 158" aria-hidden="true">
      <defs>
        <linearGradient id="sx-ink" x2="0.3" y2="1">
          <stop stop-color="#1b1a21" />
          <stop offset=".7" stop-color="#121117" />
          <stop offset="1" stop-color="#100f14" />
        </linearGradient>
        <linearGradient id="sx-teal" x2=".3" y2="1">
          <stop stop-color="#246468" />
          <stop offset="1" stop-color="#0c4248" />
        </linearGradient>
        <linearGradient id="sx-milk" x2=".3" y2="1">
          <stop stop-color="#fffdf5" />
          <stop offset=".82" stop-color="#fff5e5" />
          <stop offset="1" stop-color="#f1dfc9" />
        </linearGradient>
        <linearGradient id="sx-orange" x2=".22" y2="1">
          <stop stop-color="#ffb932" />
          <stop offset="1" stop-color="#ef7417" />
        </linearGradient>
        <linearGradient id="sx-fade">
          <stop stop-color="#dbd8ce" stop-opacity="0" />
          <stop offset=".1" stop-color="#dbd8ce" />
          <stop offset=".9" stop-color="#dbd8ce" />
          <stop offset="1" stop-color="#dbd8ce" stop-opacity="0" />
        </linearGradient>
        <g id="sx-eye">
          <ellipse rx="5.75" ry="7.1" fill="#151219" />
          <path d="M0-5Q.65-.9 4.2 0Q.7.8 0 5Q-.7.8-4.2 0Q-.7-.8 0-5" fill="#fffdf4" />
        </g>
        <g id="sx-glow" fill="#ff9781">
          <path
            d="M-3.8 2.2l3.1-4.1m1.2 4 3-4"
            stroke="#ff8757"
            stroke-linecap="round"
            stroke-width="2.2"
          />
        </g>
        <path
          id="sx-boot"
          d="M-11 0C-10-6-5-10 0-9C5-9 13-5 13-1C13 2 9 2.5 1 2.5C-7 2.5-12 2-11 0Z"
          fill="url(#sx-orange)"
          stroke="#131218"
          stroke-width="1.7"
        />
        <path id="sx-heart" d="M0 9C-22-3-8-16 0-6C9-16 21-3 0 9" fill="#f48676" />
        <path id="sx-star" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9" fill="#ffb43c" />
        <path
          id="sx-print"
          d="M-3 0C-3-1-1-2 1-2Q4-4 3-1Q6 0 3 1Q4 4 1 2Q-2 2-3 0Z"
          fill="#aaa494"
        />
      </defs>
      <g data-part="ground">
        <path data-part="line" fill="none" stroke="url(#sx-fade)" stroke-width="1.5" />
        <g data-part="prints"><use v-for="n in 58" :key="n" href="#sx-print" /></g>
      </g>
      <g data-part="grown" fill="#131218">
        <ellipse rx="48" ry="5.6" cy="1.7" fill="#d9cdb7" opacity=".52" />
        <use href="#sx-boot" transform="translate(-17 -2) scale(-1.12 1.05)" />
        <use href="#sx-boot" transform="translate(16 -2) scale(1.12 1.05)" />
        <g data-part="lean">
          <ellipse
            cx="-35"
            cy="-72"
            rx="8"
            ry="13"
            fill="url(#sx-teal)"
            stroke="#111016"
            stroke-width="3.3"
          />
          <path d="M25-66C39-57 52-25 44-22C36-17 29-38 25-42Z" />
          <path
            d="M0-104C-27-104-36-81-38-57C-44-25-30-4-4-4C23-3 40-15 38-49C36-83 24-104 0-104Z"
            fill="url(#sx-ink)"
          />
          <path
            d="M-33-82C-23-114 27-117 37-78L32-77C22-110-20-108-33-82"
            fill="#206367"
            stroke="#131218"
            stroke-width="2.5"
            stroke-linejoin="round"
          />
          <path d="M-8-102C-17-108-13-117-6-119Q-10-111-4-108Q5-118 22-116Q8-110 4-102Z" />
          <path
            d="M-9-81C-25-102-46-62-22-55C-45-37-30-8-5-7C24-5 34-40 10-55C35-69 4-105-9-81Z"
            fill="url(#sx-milk)"
          />
          <g stroke="#121117" stroke-width="2.6">
            <rect x="21" y="-87" width="24" height="30" rx="11" fill="#1f676a" />
            <ellipse cx="35" cy="-72" rx="12.3" ry="15" fill="url(#sx-teal)" />
            <path
              d="M30-77L40-67M30-67L40-77"
              fill="none"
              stroke="#fff6e7"
              stroke-width="4.5"
              stroke-linecap="round"
            />
          </g>
          <g data-part="big-face">
            <g data-part="stare" fill="#211e1d" transform="rotate(6 -6 -68)">
              <path
                d="M-26-69H-13Q-13-59-18-60Q-23-61-20-68H-26Z M-4-69H10Q10-59 5-60Q0-61 3-68H-4Z"
              />
              <path
                d="M-26-69H-13M-4-69H10"
                fill="none"
                stroke="#211e1d"
                stroke-linecap="round"
                stroke-width="2"
              />
            </g>
            <path
              data-part="proud"
              d="M-23-66Q-19-72-15-66M0-66Q4-72 8-66"
              fill="none"
              stroke="#211e1d"
              stroke-width="2.7"
              stroke-linecap="round"
              opacity="0"
            />
            <path d="M-15-60Q-9-66-4-61C0-57-19-55-15-60Z" fill="url(#sx-orange)" />
          </g>
          <path
            data-part="pat"
            d="M-30-59C-40-57-52-42-45-36C-39-31-31-41-27-49Z"
            fill="url(#sx-ink)"
          />
        </g>
      </g>
      <g data-part="child">
        <ellipse data-part="shadow" cy="1" rx="34" ry="4.7" fill="#cabda5" opacity=".47" />
        <g data-part="hop">
          <g data-part="left"><use href="#sx-boot" transform="scale(.88 .94)" /></g>
          <g data-part="right"><use href="#sx-boot" transform="scale(.88 .94)" /></g>
          <g data-part="rock" fill="#131218">
            <g
              data-part="tails"
              fill="url(#sx-orange)"
              stroke="#121117"
              stroke-width="2.45"
              stroke-linejoin="round"
            >
              <path d="M-25-36Q-40-51-56-44L-47-37L-59-30Q-42-23-25-36Z" />
              <path d="M-27-35L-40-37" fill="none" stroke="#d4550b" stroke-width="1.8" />
            </g>
            <path data-part="wing-far" d="M26-37C34-52 49-55 46-43C44-34 35-27 28-26Z" />
            <path
              d="M-33-38C-35-62-19-76 1-76C23-77 35-62 34-41C40-18 25-4 3-4C-20-3-38-13-33-38Z"
              fill="url(#sx-ink)"
            />
            <g data-part="curl">
              <path d="M0-72C-13-85-3-99 9-95C23-91 15-77 6-84C2-87-4-85 0-72Z" />
              <path d="M-3-89C2-96 14-94 14-88C14-85 10-83 7-87Q4-91-3-89Z" fill="#ffb916" />
            </g>
            <path
              d="M8-58C-3-72-22-61-22-49C-23-42-20-37-13-34C-28-22-14-7 4-7C24-7 32-25 22-35C41-45 25-79 8-58Z"
              fill="url(#sx-milk)"
            />
            <g data-part="scarf" stroke="#141218" stroke-linejoin="round">
              <path
                d="M-30-39Q-6-27 30-37Q27-26 12-17Q-12-23-30-31Z"
                fill="#ff8b16"
                stroke-width="2.4"
              />
              <path d="M-1-29Q9-29 21-32Q12-24-1-29Z" fill="#c55413" stroke="none" />
            </g>
            <g data-part="face">
              <use href="#sx-glow" x="-12" y="-43" />
              <use href="#sx-glow" transform="translate(25 -43) scale(.72 .88)" />
              <g data-part="eyes">
                <use href="#sx-eye" transform="translate(-3 -51) rotate(-10)" />
                <use href="#sx-eye" transform="translate(19 -51) scale(.92 .96) rotate(-10)" />
              </g>
              <path
                data-part="smile"
                d="M-8-46Q-3-54 2-46M15-46Q19-53 23-46"
                fill="none"
                stroke="#231d1a"
                stroke-width="2.8"
                stroke-linecap="round"
              />
              <path
                data-part="sleep"
                d="M-9-47Q-4-42 1-47M15-47Q19-43 23-47"
                fill="none"
                stroke="#352a26"
                stroke-width="2.5"
                stroke-linecap="round"
              />
              <g data-part="beak">
                <path
                  d="M3-45C4-49 13-49 15-45C14-41 10-35 8-36C6-36 4-41 3-45Z"
                  fill="url(#sx-orange)"
                />
                <path d="M5-45Q9-44 13-45Q9-34 5-45Z" fill="#aa4418" />
              </g>
            </g>
            <g data-part="near">
              <path
                d="M-30-31C-23-40-10-43-9-35C-7-28-22-21-29-22Q-37-23-30-31Z"
                stroke="#0e0d12"
                stroke-width="1.6"
                fill="#1b191f"
              />
            </g>
          </g>
        </g>
        <g data-part="joy">
          <use href="#sx-star" transform="translate(-43 -72) scale(.8)" />
          <use href="#sx-star" transform="translate(40 -79) scale(.55)" />
          <use href="#sx-star" transform="translate(-50 -58) scale(.36)" />
        </g>
        <g data-part="z" fill="#777373" font-size="14" font-weight="700">
          <text x="29" y="-69">z</text>
          <text x="38" y="-81" font-size="17">Z</text>
        </g>
      </g>
      <path data-part="flipper" fill="#222127" opacity="0" />
      <use data-part="love" href="#sx-heart" opacity="0" />
    </svg>
    <button
      ref="pet"
      type="button"
      aria-label="摸摸小 X"
      :disabled="state === 'paused' || state === 'finished'"
      @click="animator?.jump()"
    />
  </div>
</template>

<style scoped>
.penguin-run {
  position: relative;
  width: min(94%, 635px);
  margin: 0 auto;
}
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
button {
  position: absolute;
  bottom: 12%;
  width: max(44px, 13%);
  height: 70%;
  transform: translateX(-50%);
  background: transparent;
  border: none;
  border-radius: 50%;
  padding: 0;
  touch-action: manipulation;
}
button:disabled {
  pointer-events: none;
}
</style>

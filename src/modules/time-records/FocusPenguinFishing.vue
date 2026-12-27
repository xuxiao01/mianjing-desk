<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{ state: 'idle' | 'running' | 'paused' | 'finished' }>();
const stage = ref<HTMLElement>();
const visible = ref(!document.hidden);
const inView = ref(true);
let observer: IntersectionObserver | undefined;
function checkVisibility() {
  visible.value = !document.hidden;
}
onMounted(() => {
  document.addEventListener('visibilitychange', checkVisibility);
  if (stage.value && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver((entries) => {
      inView.value = entries[entries.length - 1].isIntersecting;
    });
    observer.observe(stage.value);
  }
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', checkVisibility);
  observer?.disconnect();
});

const catching = ref(false);
const catchDuration = 2000;
let timeout: ReturnType<typeof setTimeout> | undefined;

function resetCatch() {
  clearTimeout(timeout);
  catching.value = false;
}
function catchFish() {
  if (catching.value || props.state === 'paused' || props.state === 'finished') return;
  catching.value = true;
  timeout = setTimeout(resetCatch, catchDuration);
}

watch(() => props.state, resetCatch);
onBeforeUnmount(resetCatch);
</script>

<template>
  <div
    ref="stage"
    class="penguins"
    :data-state="state"
    :class="{ catching, suspended: !visible || !inView }"
    :style="{ '--catch-duration': catchDuration + 'ms' }"
  >
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 736 160" aria-hidden="true">
      <defs>
        <linearGradient id="floe-ink" x2="0.3" y2="1">
          <stop stop-color="#1b1a21" />
          <stop offset=".7" stop-color="#121117" />
          <stop offset="1" stop-color="#100f14" />
        </linearGradient>
        <linearGradient id="floe-teal" x2=".3" y2="1">
          <stop stop-color="#246468" />
          <stop offset="1" stop-color="#0c4248" />
        </linearGradient>
        <linearGradient id="floe-milk" x2=".3" y2="1">
          <stop stop-color="#fffdf5" />
          <stop offset=".82" stop-color="#fff5e5" />
          <stop offset="1" stop-color="#f1dfc9" />
        </linearGradient>
        <linearGradient id="floe-orange" x2=".22" y2="1">
          <stop stop-color="#ffb932" />
          <stop offset="1" stop-color="#ef7417" />
        </linearGradient>
        <g id="floe-eye">
          <ellipse rx="5.75" ry="7.1" fill="#151219" />
          <path d="M0-5Q.65-.9 4.2 0Q.7.8 0 5Q-.7.8-4.2 0Q-.7-.8 0-5" fill="#fffdf4" />
        </g>
        <g id="floe-glow" fill="#ff9781">
          <path
            d="M-3.8 2.2l3.1-4.1m1.2 4 3-4"
            stroke="#ff8757"
            stroke-linecap="round"
            stroke-width="2.2"
          />
        </g>
        <path
          id="floe-boot"
          d="M-11 0C-10-6-5-10 0-9C5-9 13-5 13-1C13 2 9 2.5 1 2.5C-7 2.5-12 2-11 0Z"
          fill="url(#floe-orange)"
          stroke="#131218"
          stroke-width="1.7"
        />
        <path id="floe-star" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9" fill="#ffb43c" />
        <g id="floe-ice">
          <ellipse cy="21" rx="68" ry="6" fill="#badcde" opacity=".43" />
          <path fill="#d8ecef" d="M-69 3L-62 17 -36 24 37 22 65 14 70 3Z" />
          <path fill="#e8f5f6" d="M-33 9L-32 23 19 22 26 8Z" />
          <path fill="#bfdee4" d="M46 10L44 20 65 14 70 3Z" />
          <path
            fill="#ffffff"
            stroke="#d7ebf0"
            stroke-width="1.1"
            d="M-68 1L-42-8 -11-10 39-8 69 1Q73 4 61 7L32 13 -29 14 -65 8Q-75 5-68 1Z"
          />
          <path fill="#f4fbfc" d="M-65 7L-17 10 30 10 60 7 32 13 -29 14Z" />
        </g>
        <radialGradient id="floe-melt">
          <stop stop-color="#bfe4eb" />
          <stop offset=".55" stop-color="#dff3f6" />
          <stop offset="1" stop-color="#edf9fb" stop-opacity="0" />
        </radialGradient>
        <g id="floe-pool">
          <ellipse cx="11" cy="26" rx="153" ry="32" fill="url(#floe-melt)" />
          <g fill="none" stroke-linecap="round">
            <path
              stroke="#bcdee6"
              stroke-width="1.5"
              d="M-72 19Q-93 27 -36 32M-17 33Q46 35 70 26M-53 41H-27M68 14H89M-88 13H-81M5 46H24"
            />
            <path
              stroke="#fff"
              stroke-width="2.3"
              d="M-67 26Q-27 37 35 29M37 39H57M-18 39H-10M78 25H104"
            />
          </g>
        </g>
      </defs>
      <g class="adult-slot">
        <use class="pool" href="#floe-pool" transform="scale(-1 1)" />
        <use href="#floe-ice" transform="scale(-1.05 1)" />
        <g fill="#131218">
          <ellipse rx="48" ry="5.6" cy="1.7" fill="#d4cdc0" opacity=".52" />
          <use href="#floe-boot" transform="translate(-17 -2) scale(-1.12 1.05)" />
          <use href="#floe-boot" transform="translate(16 -2) scale(1.12 1.05)" />
          <g class="lean">
            <ellipse
              cx="-35"
              cy="-72"
              rx="8"
              ry="13"
              fill="url(#floe-teal)"
              stroke="#111016"
              stroke-width="3.3"
            />
            <path d="M25-66C39-57 52-25 44-22C36-17 29-38 25-42Z" />
            <path
              d="M0-104C-27-104-36-81-38-57C-44-25-30-4-4-4C23-3 40-15 38-49C36-83 24-104 0-104Z"
              fill="url(#floe-ink)"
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
              fill="url(#floe-milk)"
            />
            <g stroke="#121117" stroke-width="2.6">
              <rect x="21" y="-87" width="24" height="30" rx="11" fill="#1f676a" />
              <ellipse cx="35" cy="-72" rx="12.3" ry="15" fill="url(#floe-teal)" />
              <path
                d="M30-77L40-67M30-67L40-77"
                fill="none"
                stroke="#fff6e7"
                stroke-width="4.5"
                stroke-linecap="round"
              />
            </g>
            <g class="big-face">
              <g class="stare" fill="#211e1d" transform="rotate(6 -6 -68)">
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
                class="proud"
                d="M-23-66Q-19-72-15-66M0-66Q4-72 8-66"
                fill="none"
                stroke="#211e1d"
                stroke-width="2.7"
                stroke-linecap="round"
              />
              <path d="M-15-60Q-9-66-4-61C0-57-19-55-15-60Z" fill="url(#floe-orange)" />
            </g>
            <path d="M-30-59C-40-57-52-42-45-36C-39-31-31-41-27-49Z" fill="url(#floe-ink)" />
          </g>
        </g>
      </g>
      <g class="child-slot">
        <use class="pool" href="#floe-pool" />
        <use href="#floe-ice" transform="scale(.91 1)" />
        <g transform="translate(99 38)">
          <ellipse rx="20" ry="4" fill="#d5edf3" opacity=".65" />
          <ellipse class="wake" rx="22" ry="5" fill="none" stroke="#86c5ce" stroke-width="1.5" />
          <path stroke="#fff" stroke-width="1.5" stroke-linecap="round" d="M-11 1Q-2 4 9 1" />
          <ellipse class="splash" rx="19" ry="5" fill="none" stroke="#76becb" stroke-width="2" />
        </g>
        <g>
          <ellipse cy="1" rx="34" ry="4.7" fill="#d4cdc0" opacity=".47" />
          <g transform="translate(-13 -2)"><use href="#floe-boot" transform="scale(.88 .94)" /></g>
          <g transform="translate(13 -2)"><use href="#floe-boot" transform="scale(.88 .94)" /></g>
          <g fill="#131218">
            <g
              class="tails"
              fill="url(#floe-orange)"
              stroke="#121117"
              stroke-width="2.45"
              stroke-linejoin="round"
            >
              <path d="M-25-36Q-40-51-56-44L-47-37L-59-30Q-42-23-25-36Z" />
              <path d="M-27-35L-40-37" fill="none" stroke="#d4550b" stroke-width="1.8" />
            </g>
            <path d="M26-38C31-38 35-34 40-35C46-36 46-29 40-26C35-23 29-24 25-26Z" />
            <path
              d="M-33-38C-35-62-19-76 1-76C23-77 35-62 34-41C40-18 25-4 3-4C-20-3-38-13-33-38Z"
              fill="url(#floe-ink)"
            />
            <g class="curl">
              <path
                d="M-2-74C-10-86-1-98 11-90"
                fill="none"
                stroke="#14131a"
                stroke-width="4.1"
                stroke-linecap="round"
              />
              <path
                d="M-5-84C-5-94 5-98 13-93C19-89 14-81 8-85Q1-90-5-84Z"
                fill="#ffca24"
                stroke="#14131a"
                stroke-width="2.5"
                stroke-linejoin="round"
              />
            </g>
            <path
              d="M8-58C-3-72-22-61-22-49C-23-42-20-37-13-34C-28-22-14-7 4-7C24-7 32-25 22-35C41-45 25-79 8-58Z"
              fill="url(#floe-milk)"
            />
            <g stroke="#141218" stroke-linejoin="round">
              <path
                d="M-30-39Q-6-27 30-37Q27-26 12-17Q-12-23-30-31Z"
                fill="#ff8b16"
                stroke-width="2.4"
              />
              <path d="M-1-29Q9-29 21-32Q12-24-1-29Z" fill="#c55413" stroke="none" />
            </g>
            <g transform="rotate(5 8 -46)">
              <use href="#floe-glow" x="-12" y="-43" />
              <use href="#floe-glow" transform="translate(25 -43) scale(.72 .88)" />
              <g class="eyes">
                <use href="#floe-eye" transform="translate(-3 -51) rotate(-10)" />
                <use href="#floe-eye" transform="translate(19 -51) scale(.92 .96) rotate(-10)" />
              </g>
              <path
                class="smile"
                d="M-8-46Q-3-54 2-46M15-46Q19-53 23-46"
                fill="none"
                stroke="#231d1a"
                stroke-width="2.8"
                stroke-linecap="round"
              />
              <path
                class="sleep"
                d="M-9-47Q-4-42 1-47M15-47Q19-43 23-47"
                fill="none"
                stroke="#352a26"
                stroke-width="2.5"
                stroke-linecap="round"
              />
              <g>
                <path
                  d="M3-45C4-49 13-49 15-45C14-41 10-35 8-36C6-36 4-41 3-45Z"
                  fill="url(#floe-orange)"
                />
                <path d="M5-45Q9-44 13-45Q9-34 5-45Z" fill="#aa4418" />
              </g>
            </g>
            <!-- Keep the handle below the face. The rod pivots at the far flipper. -->
            <g fill="none" stroke-linecap="round">
              <path d="M-13-26Q12-32 34-32" stroke="#633d28" stroke-width="3.6" />
              <path d="M-13-26Q12-32 34-32" stroke="#dc9248" stroke-width="1.6" />
            </g>
            <circle cx="2" cy="-25" r="4.4" fill="#f3a825" stroke="#322521" stroke-width="2" />
            <g class="rod">
              <path
                d="M34-32Q71-32 99-13"
                stroke="#633d28"
                stroke-width="3.6"
                stroke-linecap="round"
                fill="none"
              />
              <path
                d="M34-32Q71-32 99-13"
                stroke="#dc9248"
                stroke-width="1.6"
                stroke-linecap="round"
                fill="none"
              />
              <g class="line">
                <path d="M99-13V34" stroke="#62818a" fill="none" stroke-width="1.25" />
                <g transform="translate(99 38)">
                  <g class="bobber">
                    <path d="M0 0V-11" stroke="#a34916" stroke-width="1.7" stroke-linecap="round" />
                    <circle r="4.8" cy="-2" fill="#ff8723" />
                    <path d="M-4.7-1H4.7Q3 4 0 3Q-3 4-4.7-1" fill="#fff8e9" />
                  </g>
                  <g class="fish">
                    <path
                      d="M0 20L-7 29Q-2 27 5 31L3 21"
                      fill="#fa9969"
                      stroke="#843e2e"
                      stroke-width="1.5"
                      stroke-linejoin="round"
                    />
                    <path
                      d="M0 2C-13 6-9 21 2 24C10 18 11 5 0 2Z"
                      fill="#ff9261"
                      stroke="#843e2e"
                      stroke-width="1.5"
                    />
                    <path d="M-6 12Q-5 18 2 22Q0 18 0 13" fill="#ffedbe" />
                    <circle cx="-3" cy="8.5" r="1.5" fill="#381e23" />
                  </g>
                </g>
              </g>
            </g>
            <path d="M30-30Q32-38 38-36C42-34 38-27 33-27Z" fill="#1b191f" />
            <g transform="translate(5 0) rotate(3 -28 -30)">
              <path
                d="M-30-31C-23-40-10-43-9-35C-7-28-22-21-29-22Q-37-23-30-31Z"
                stroke="#0e0d12"
                stroke-width="1.6"
                fill="#1b191f"
              />
            </g>
          </g>
          <g class="joy">
            <use href="#floe-star" transform="translate(-43 -72) scale(.8)" />
            <use href="#floe-star" transform="translate(40 -79) scale(.55)" />
            <use href="#floe-star" transform="translate(-50 -58) scale(.36)" />
          </g>
          <g class="z" fill="#777373" font-size="14" font-weight="700">
            <text x="29" y="-69">z</text>
            <text x="38" y="-81" font-size="17">Z</text>
          </g>
        </g>
      </g>
    </svg>
    <button
      type="button"
      aria-label="让小 X 钓一条鱼"
      :disabled="state === 'paused' || state === 'finished'"
      @click="catchFish"
    />
  </div>
</template>

<style scoped>
.penguins {
  --inset: 10%;
  --feet: 65%;
  --scale: 0.74;
  position: absolute;
  width: 100%;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
}
svg {
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
}
.child-slot {
  transform: translate(var(--inset), var(--feet)) scale(var(--scale));
}
.adult-slot {
  transform: translate(calc(100% - var(--inset)), var(--feet)) scale(var(--scale));
}
.pool {
  opacity: 0.85;
}
button {
  position: absolute;
  left: var(--inset);
  bottom: calc(100% - var(--feet));
  width: max(44px, calc(12% * var(--scale)));
  height: max(44px, calc(60% * var(--scale)));
  transform: translateX(-50%);
  background: transparent;
  border: none;
  border-radius: 50%;
  padding: 0;
  touch-action: manipulation;
  pointer-events: auto;
}
button:disabled {
  pointer-events: none;
}
@container focus-timer (width < 620px) {
  .penguins {
    --inset: 20%;
    --feet: 79%;
    --scale: 1.23;
    position: relative;
    top: auto;
    transform: none;
    margin-block: 4cqi 5cqi;
  }
}
.sleep,
.z,
.proud,
.joy,
.smile,
.fish,
.splash {
  opacity: 0;
}
[data-state='paused'] :is(.sleep, .z),
:is([data-state='paused'], [data-state='finished']) .proud,
[data-state='finished'] .smile {
  opacity: 1;
}
:is([data-state='paused'], [data-state='finished']) :is(.eyes, .stare) {
  display: none;
}
.rod {
  transform-origin: 34px -32px;
}
.line {
  transform-origin: 99px -13px;
}
.eyes {
  transform-origin: 8px -51px;
}
.lean {
  transform-origin: 0 -6px;
}
.curl {
  transform-origin: 0 -75px;
}
.tails {
  transform-origin: -27px -36px;
}

@media (prefers-reduced-motion: no-preference) {
  [data-state='running']:not(.catching) .eyes {
    animation: blink 6.7s infinite;
  }
  [data-state='running']:not(.catching) .lean {
    animation: nod 6.2s ease-in-out infinite;
  }
  [data-state='running'] .curl {
    animation: curl 3.6s ease-in-out infinite alternate;
  }
  [data-state='running'] .tails {
    animation: scarf 3s ease-in-out infinite alternate;
  }
  [data-state='running']:not(.catching) .wake {
    animation: ripple 5s ease-out infinite;
  }
  [data-state='running']:not(.catching) .bobber {
    animation: bob 2.8s ease-in-out infinite alternate;
  }

  .catching :is(.rod, .line, .eyes, .smile, .fish, .joy, .splash, .lean, .big-face) {
    animation-duration: var(--catch-duration);
    animation-timing-function: ease-in-out;
  }
  .catching .rod {
    animation-name: lift;
  }
  .catching .line {
    animation-name: swing;
  }
  .catching .splash {
    animation-name: splash;
  }
  .catching .fish {
    animation-name: fish;
  }
  .catching .eyes {
    animation-name: squint;
  }
  .catching :is(.smile, .joy) {
    animation-name: grin;
  }
  .catching .lean {
    animation-name: peek;
  }
  .catching .big-face {
    animation-name: glance;
  }
}
@media (prefers-reduced-motion: reduce) {
  .catching .rod {
    transform: rotate(-56deg);
  }
  .catching .line {
    transform: rotate(56deg);
  }
  .catching :is(.fish, .smile) {
    opacity: 1;
  }
  .catching .eyes {
    opacity: 0;
  }
}
.penguins.suspended * {
  animation-play-state: paused !important;
}
@keyframes blink {
  0%,
  91%,
  96%,
  100% {
    transform: scaleY(1);
  }
  94% {
    transform: scaleY(0.07);
  }
}
@keyframes nod {
  25% {
    transform: rotate(-2deg);
  }
  75% {
    transform: rotate(1deg);
  }
}
@keyframes curl {
  to {
    transform: rotate(-4deg);
  }
}
@keyframes scarf {
  from {
    transform: rotate(-4deg);
  }
  to {
    transform: rotate(3deg);
  }
}
@keyframes ripple {
  from {
    transform: scale(0.42);
    opacity: 1;
  }
  to {
    transform: scale(1.5);
    opacity: 0;
  }
}
@keyframes bob {
  to {
    transform: translateY(2px);
  }
}
@keyframes lift {
  13% {
    transform: rotate(3deg);
  }
  38% {
    transform: rotate(-60deg);
  }
  71% {
    transform: rotate(-55deg);
  }
  95% {
    transform: rotate(1deg);
  }
}
@keyframes swing {
  13% {
    transform: rotate(-3deg);
  }
  38% {
    transform: rotate(53deg);
  }
  52% {
    transform: rotate(63deg);
  }
  71% {
    transform: rotate(52deg);
  }
  95% {
    transform: rotate(-1deg);
  }
}
@keyframes fish {
  0%,
  22%,
  89%,
  100% {
    opacity: 0;
  }
  29%,
  79% {
    opacity: 1;
  }
  40% {
    transform: rotate(14deg);
  }
  52% {
    transform: rotate(-11deg);
  }
  66% {
    transform: rotate(8deg);
  }
}
@keyframes splash {
  0%,
  14%,
  82% {
    opacity: 0;
    transform: scale(0.4);
  }
  17%,
  85% {
    opacity: 1;
  }
  36%,
  100% {
    opacity: 0;
    transform: scale(1.6);
  }
}
@keyframes squint {
  34%,
  77% {
    opacity: 1;
  }
  39%,
  72% {
    opacity: 0;
  }
}
@keyframes grin {
  34%,
  77% {
    opacity: 0;
  }
  39%,
  72% {
    opacity: 1;
  }
}
@keyframes peek {
  18%,
  95% {
    transform: rotate(0);
  }
  41%,
  70% {
    transform: rotate(-7deg);
  }
}
@keyframes glance {
  17%,
  91% {
    transform: translateX(0);
  }
  34%,
  74% {
    transform: translateX(-4px);
  }
}
</style>

<script lang="ts">
export type SidebarSymbol =
  | 'library'
  | 'notebook'
  | 'timer'
  | 'memo'
  | 'data'
  | 'settings'
  | 'account'
  | 'expand'
  | 'collapse'
  | 'logout';
</script>

<script setup lang="ts">
defineProps<{ name: SidebarSymbol; active?: boolean }>();
</script>

<template>
  <svg
    class="sidebar-icon"
    :class="{ 'is-active': active }"
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="var(--ink)"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <g v-if="name === 'library'" class="library">
      <path d="M4 17V5.8A3 3 0 0 1 7 2.8h11.4q1.8 0 1.8 1.8v13.2H6Z" fill="var(--blue)" />
      <path d="M20.2 15.5H7a2.75 2.75 0 0 0 0 5.5h13.2q-1.25-2.75 0-5.5Z" fill="var(--paper)" />
      <path d="M8 2.8v7.6l2.55-1.8 2.55 1.8V2.8Z" fill="var(--yellow)" />
      <path d="M7.7 18.3h6.7" stroke="#ba9269" stroke-width="1.05" />
    </g>
    <g v-else-if="name === 'notebook'">
      <rect
        x="3.5"
        y="4.25"
        width="17"
        height="14.7"
        rx="3"
        fill="var(--purple)"
        stroke-width="1.6"
      />
      <path d="m9.5 8.6-2.6 2.7L9.5 14m5-5.4 2.6 2.7-2.6 2.7" stroke-width="1.9" />
      <path d="M1.6 17h20.8q-.4 3.7-4.2 3.7H5.8q-3.8 0-4.2-3.7Z" fill="var(--paper)" />
      <path d="M10.5 17.55h3" stroke-width="1.45" />
    </g>
    <g v-else-if="name === 'timer'">
      <path
        d="M12 5C5.4 3.7 2 8.8 2 14c0 5.3 4.2 7.4 10 7.4s10-2.1 10-7.4C22 8.8 18.6 3.7 12 5Z"
        fill="#ff7967"
      />
      <path
        d="M12 4Q9 1 6 2.8l2.6 2Q6.2 6 6 7.6q3.4.4 6-1.5 3 2.1 6 1.5-.6-1.9-2.7-2.8l2.3-2.2Q14.5 1.1 12 4Z"
        fill="var(--mint)"
        stroke-width="1.4"
      />
      <circle cx="12" cy="14" r="5.55" fill="var(--paper)" stroke-width="1.35" />
      <path d="M12 10.9v3.2l2.2 1" stroke-width="1.55" />
    </g>
    <g v-else-if="name === 'memo'" class="memo">
      <path
        d="M3.1 5.9a2 2 0 0 1 2-2h13.8a2 2 0 0 1 2 2v9.3L15.1 21h-10a2 2 0 0 1-2-2Z"
        fill="var(--yellow)"
      />
      <path d="M15.1 21v-4a1.8 1.8 0 0 1 1.8-1.8h4Z" fill="var(--paper)" stroke-width="1.4" />
      <rect x="8" y="1.85" width="8" height="4" rx="1.2" fill="var(--pink)" stroke-width="1.35" />
      <path d="M7.5 10h9m-9 3.8h4.2" stroke-width="1.55" />
    </g>
    <g v-else-if="name === 'data'">
      <rect
        x="2.8"
        y="3.6"
        width="18.4"
        height="8.4"
        rx="2.4"
        fill="var(--blue)"
        stroke-width="1.6"
      />
      <rect
        x="2.8"
        y="12"
        width="18.4"
        height="8.4"
        rx="2.4"
        fill="var(--mint)"
        stroke-width="1.6"
      />
      <path d="M9.7 7.7h4.6M9.7 16.1h4.6" stroke-width="1.9" />
    </g>
    <g v-else-if="name === 'settings'">
      <path
        d="M8.55 5.1c.5-4.5 6.4-4.5 6.9 0 4.25-1.75 7.05 3.5 3.45 6.9 3.6 3.4.8 8.65-3.45 6.9-.5 4.5-6.4 4.5-6.9 0-4.25 1.75-7.05-3.5-3.45-6.9C1.5 8.6 4.3 3.35 8.55 5.1Z"
        fill="var(--pink)"
      />
      <circle cx="12" cy="12" r="3.7" fill="var(--yellow)" stroke-width="1.6" />
    </g>
    <g v-else-if="name === 'account'">
      <path d="M9 2q2 .4 3 3 1.1-2.5 3.2-2.7" stroke-width="2.1" />
      <path
        d="M12 3.8C5 3.8 2 10.7 2 15.1 2 20.5 6 22 12 22s10-1.5 10-6.9C22 10.7 19 3.8 12 3.8Z"
        fill="var(--ink)"
        stroke="none"
      />
      <path
        d="M12 11c-3-4.8-7.8-.8-7.8 4.2 0 3.3 3 5 7.8 5s7.8-1.7 7.8-5C19.8 10.2 15 6.2 12 11Z"
        fill="var(--paper)"
        stroke="none"
      />
      <circle cx="8.4" cy="13.7" r="1.15" fill="var(--ink)" stroke="none" />
      <circle cx="15.6" cy="13.7" r="1.15" fill="var(--ink)" stroke="none" />
      <path d="M9.4 16q2.6-2.3 5.2 0-2.6 3.25-5.2 0" fill="#ff9b21" stroke="none" />
    </g>
    <g v-else-if="name === 'logout'">
      <rect x="3" y="3" width="11.5" height="18" rx="2.5" fill="#ffbb8c" stroke-width="1.6" />
      <path d="M10 12h11.5" stroke="var(--paper)" stroke-width="4.4" />
      <path d="M10 12h11.5m-3.8-3.8 3.8 3.8-3.8 3.8" stroke-width="1.95" />
    </g>
    <g v-else>
      <rect x="2" y="4" width="20" height="16" rx="4" fill="var(--paper)" stroke-width="1.6" />
      <path d="M8.5 4H6a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h2.5Z" fill="var(--blue)" />
      <path :d="name === 'expand' ? 'm14 9 3 3-3 3' : 'm16 9-3 3 3 3'" stroke-width="1.95" />
    </g>
  </svg>
</template>

<style scoped>
.sidebar-icon {
  --ink: #24212a;
  --paper: #fffaf0;
  --blue: #82c3ff;
  --pink: #ff989f;
  --mint: #93e2be;
  --yellow: #ffd259;
  --purple: #b7a3ff;
  flex: none;
}
.is-active {
  --blue: #51a9ff;
  --pink: #ff7b8a;
  --mint: #65dba6;
  --yellow: #ffc02e;
  --purple: #a888ff;
}
.library,
.memo {
  transform-origin: center;
  transition: transform 160ms ease-out;
}
.library {
  transform: rotate(-8deg);
}
.is-active .library {
  transform: rotate(3deg);
}
.memo {
  transform: rotate(7deg);
}
.is-active .memo {
  transform: rotate(-6deg);
}
</style>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { ChevronDown, ChevronRight } from 'lucide-vue-next';
import { NDropdown } from 'naive-ui';
import { formatStudyTime, focusDurationParts } from './focusModel';
import { formatTileShare, layoutFocusTiles, tileColors } from './focusStatsTiles';
import type { FocusTaskStatGroup } from './focusTaskStats';

const props = defineProps<{
  groups: readonly FocusTaskStatGroup[];
  preferredKey?: string;
}>();
const emit = defineEmits<{ select: [key?: string] }>();

const panel = ref<HTMLElement>();
const width = ref(800);
let observer: ResizeObserver | undefined;
onMounted(() => {
  if (!panel.value || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width) width.value = entry.contentRect.width;
  });
  observer.observe(panel.value);
});
onUnmounted(() => observer?.disconnect());

const parents = computed(() =>
  props.groups.filter((group) => group.children.some((child) => child.key !== 'direct')),
);
// A date change may hide the preferred parent, but only a user action saves a new view.
const active = computed(() => parents.value.find((group) => group.key === props.preferredKey));
const menuOpen = ref(false);
const tabs = computed(() => {
  const limit =
    width.value >= 920
      ? 4
      : width.value >= 680
        ? 3
        : width.value >= 360 || parents.value.length === 2
          ? 2
          : 1;
  const visible = parents.value.slice(0, limit);
  if (active.value && !visible.includes(active.value)) visible[limit - 1] = active.value;
  const more = parents.value
    .filter((group) => !visible.includes(group))
    .map(({ key, title }) => ({ key, label: title }));
  return { visible, more };
});

async function select(key?: string) {
  menuOpen.value = false;
  emit('select', key);
  await nextTick();
  panel.value?.querySelector<HTMLButtonElement>('.task-tabs [aria-pressed="true"]')?.focus();
}

const rows = computed(() =>
  active.value
    ? [...active.value.children].sort((a, b) => b.elapsedMs - a.elapsedMs)
    : props.groups,
);
const total = computed(() => {
  const ms = rows.value.reduce((sum, row) => sum + row.elapsedMs, 0);
  // Reuse the distributed minutes so the detail total matches the overview tile.
  const minutes = rows.value.reduce((sum, row) => sum + row.displayMinutes, 0);
  return { ms, label: formatStudyTime(ms, minutes), parts: focusDurationParts(ms, minutes) };
});
const entries = computed(() => {
  const drillable = new Set(parents.value.map((parent) => parent.key));
  return rows.value.map((row, index) => ({
    ...row,
    color: tileColors[index % tileColors.length],
    share: formatTileShare((100 * row.elapsedMs) / total.value.ms),
    time: formatStudyTime(row.elapsedMs, row.displayMinutes),
    parts: focusDurationParts(row.elapsedMs, row.displayMinutes),
    selectable: !active.value && drillable.has(row.key),
  }));
});
const layout = computed(() => layoutFocusTiles(entries.value, width.value));

function showClippedTitle(event: MouseEvent, title: string) {
  const label = event.currentTarget as HTMLElement;
  label.title = label.scrollHeight > label.clientHeight ? title : '';
}
</script>

<template>
  <section ref="panel" class="task-stats" aria-labelledby="task-stats-heading">
    <header>
      <div class="task-heading">
        <h2 id="task-stats-heading">专注分布</h2>
        <span v-if="groups.length" class="task-total">
          <span v-for="part in total.parts" :key="part.unit">
            <strong>{{ part.value }}</strong> {{ part.unit }}
          </span>
        </span>
      </div>
      <div
        v-if="parents.length || preferredKey"
        class="task-tabs"
        role="group"
        aria-label="查看任务"
      >
        <button type="button" :aria-pressed="!active" @click="select()">全部任务</button>
        <button
          v-for="parent in tabs.visible"
          :key="parent.key"
          type="button"
          :title="parent.title"
          :aria-pressed="active?.key === parent.key"
          @click="select(parent.key)"
        >
          {{ parent.title }}
        </button>
        <NDropdown
          v-if="tabs.more.length"
          v-model:show="menuOpen"
          trigger="click"
          placement="bottom-end"
          :options="tabs.more"
          :menu-props="() => ({ 'aria-label': '更多父任务', class: 'focus-stats-menu' })"
          @select="select"
        >
          <button
            class="task-more"
            type="button"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            @keydown.down.prevent="menuOpen = true"
          >
            更多 <ChevronDown :size="14" aria-hidden="true" />
          </button>
        </NDropdown>
      </div>
    </header>
    <p v-if="!groups.length" role="status">这段时间暂无任务专注记录</p>
    <div
      v-else
      class="task-distribution"
      role="group"
      aria-live="polite"
      :aria-label="(active?.title ?? '全部任务') + ' · ' + total.label"
    >
      <div
        v-if="layout.bands.length"
        :key="active?.key ?? 'all'"
        class="tile-chart"
        :style="{ '--gaps': layout.bands.length - 1 }"
      >
        <div
          v-for="band in layout.bands"
          :key="band.items[0].key"
          class="tile-band"
          :class="{ short: band.ms < total.ms * 0.32 && layout.bands.length > 1 }"
          :style="{
            '--share': band.ms / layout.chartMs,
            gridTemplateColumns: band.items
              .map((item) => 'minmax(96px, ' + item.elapsedMs + 'fr)')
              .join(' '),
          }"
        >
          <component
            :is="item.selectable ? 'button' : 'div'"
            v-for="item in band.items"
            :key="item.key"
            :type="item.selectable ? 'button' : undefined"
            class="time-tile"
            :style="{ backgroundColor: item.color }"
            :data-task-key="item.key"
            :aria-label="[item.title, item.share, item.time].join(' · ')"
            @click="item.selectable && select(item.key)"
          >
            <span class="task-stats-share">{{ item.share.slice(0, -1) }}<small>%</small></span>
            <span class="tile-content">
              <span class="tile-name" @mouseenter="showClippedTitle($event, item.title)"
                >{{ item.title }}<ChevronRight v-if="item.selectable" :size="16" aria-hidden="true"
              /></span>
              <span class="task-stats-time" :aria-label="item.time">
                <span v-for="part in item.parts" :key="part.unit">
                  <strong>{{ part.value }}</strong
                  >{{
                    part.unit === '小时' ? '时' : typeof part.value === 'string' ? '分钟' : '分'
                  }}
                </span>
              </span>
            </span>
          </component>
        </div>
      </div>
      <ul v-if="layout.compact.length" class="compact-tasks" aria-label="其他计时明细">
        <li v-for="item in layout.compact" :key="item.key">
          <component
            :is="item.selectable ? 'button' : 'div'"
            class="compact-row"
            :type="item.selectable ? 'button' : undefined"
            :data-task-key="item.key"
            @click="item.selectable && select(item.key)"
          >
            <span class="tile-name" @mouseenter="showClippedTitle($event, item.title)"
              >{{ item.title }}<ChevronRight v-if="item.selectable" :size="15" aria-hidden="true"
            /></span>
            <span class="task-stats-share">{{ item.share }}</span>
            <span class="task-stats-time" :aria-label="item.time">{{ item.time }}</span>
          </component>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.task-stats {
  container: distribution / inline-size;
  font-variant-numeric: tabular-nums;
  color: #2e3541;
}
header,
.task-heading,
.task-tabs,
.task-more,
.tile-content,
.task-stats-time,
.task-total {
  display: flex;
  align-items: center;
}
header {
  flex-wrap: wrap;
  gap: 14px;
  justify-content: space-between;
  margin-bottom: 18px;
}
.task-heading {
  gap: 15px;
}
h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
}
.task-total {
  gap: 6px;
  border-left: 1px solid var(--line);
  padding-left: 15px;
  line-height: 1.2;
  color: var(--muted);
  font-size: 14px;
}
.task-total strong {
  color: var(--heading);
  font-size: 16px;
  font-weight: 600;
}
.task-tabs {
  padding: 4px;
  gap: 2px;
  background: var(--surface-2);
  border-radius: 12px;
  max-width: 100%;
  margin-left: auto;
}
button {
  border: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
}
.task-tabs button {
  min-width: 0;
  max-width: 136px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 9px;
  background: transparent;
  color: var(--muted);
}
.task-tabs button:first-child,
.task-more {
  flex: none;
}
.task-more {
  gap: 4px;
}
.task-tabs button:hover {
  color: var(--heading);
}
.task-tabs button[aria-pressed='true'] {
  background: var(--surface);
  box-shadow: 0 1px 4px #25304314;
  color: var(--heading);
  font-weight: 600;
}
:global(.focus-stats-menu) {
  max-height: min(320px, 60vh);
  max-width: 80vw;
  overflow: auto;
}
p {
  text-align: center;
  color: var(--muted);
  margin: 0;
  padding: 28px 8px;
}
.tile-chart,
.tile-band {
  display: grid;
  gap: var(--tile-gap);
}
.tile-chart {
  --tile-gap: clamp(7px, 1.2cqi, 12px);
  --usable-height: calc(clamp(392px, 57cqi, 442px) - var(--gaps) * var(--tile-gap));
}
.tile-band {
  min-height: calc(var(--share) * var(--usable-height));
}
.time-tile {
  container: tile / inline-size;
  position: relative;
  display: grid;
  align-items: center;
  min-width: 0;
  min-height: 125px;
  padding: 0;
  border-radius: clamp(16px, 3cqi, 22px);
}
button.time-tile:hover {
  filter: saturate(1.24);
}
.tile-content {
  flex-direction: column;
  text-align: center;
  min-width: 0;
  padding: 45px 12px;
  gap: 16px;
}
.short .tile-content {
  padding-block: 38px 28px;
  gap: 7px;
}
.tile-name {
  font-weight: 650;
  font-size: clamp(17px, 10cqi, 26px);
  overflow-wrap: anywhere;
  line-height: 1.28;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.short .tile-name {
  font-size: clamp(17px, 10cqi, 23px);
}
.tile-name svg {
  display: inline-block;
  vertical-align: -2px;
  margin-left: 4px;
}
.task-stats-share {
  color: #333e4d;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.16;
}
.time-tile .task-stats-share {
  position: absolute;
  top: 18px;
  right: 21px;
  font-size: 18px;
  letter-spacing: -0.015em;
}
.task-stats-share small {
  font-size: 0.82em;
  margin-left: 1px;
}
.short .task-stats-share {
  top: 14px;
  right: 18px;
  font-size: 16px;
}
.task-stats-time {
  flex-wrap: wrap;
  justify-content: center;
  align-items: baseline;
  gap: 3px 8px;
  font-weight: 500;
  line-height: 1.1;
}
.time-tile .task-stats-time {
  font-size: clamp(12px, 5cqi, 16px);
  color: #454f5e;
}
.short .task-stats-time {
  font-size: 13px;
}
.task-stats-time span {
  white-space: nowrap;
}
.task-stats-time strong {
  color: #2e3541;
  font-size: clamp(20px, 12cqi, 35px);
  font-weight: 600;
  letter-spacing: -0.035em;
  margin-right: 4px;
}
.short .task-stats-time strong {
  font-size: clamp(20px, 12cqi, 27px);
}
.compact-tasks {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
}
.compact-tasks li + li {
  border-top: 1px solid var(--line);
}
.compact-row {
  background: transparent;
  display: grid;
  align-items: center;
  grid-template-columns: 1fr auto 9em;
  width: 100%;
  gap: 8px;
  text-align: left;
  padding: 10px;
  min-height: 44px;
  font-size: 14px;
}
.compact-row .tile-name {
  font-size: inherit;
  font-weight: 500;
}
.compact-row .task-stats-time {
  justify-self: end;
}
button.compact-row:hover {
  background: var(--surface-2);
}
@container distribution (width < 600px) {
  header {
    margin-bottom: 12px;
  }
  .task-heading {
    width: 100%;
    justify-content: space-between;
    gap: 6px;
  }
  h2 {
    font-size: 20px;
  }
  .task-total {
    font-size: 12px;
    padding-left: 0;
    border: 0;
  }
  .task-total strong {
    font-size: 14px;
  }
  .task-tabs {
    width: 100%;
  }
  .task-tabs button {
    flex: 1 1 0;
    max-width: none;
    padding-inline: 8px;
    justify-content: center;
    min-height: 36px;
  }
  .task-tabs button:first-child,
  .task-tabs .task-more {
    flex: 0 0 auto;
  }
  .task-tabs button:only-child {
    flex: 1;
  }
  .compact-row {
    padding-inline: 2px;
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .compact-row .tile-name {
    grid-row: span 2;
  }
  .compact-row {
    row-gap: 2px;
  }
  .compact-row .task-stats-share {
    grid-column: 2;
    grid-row: 2;
    text-align: right;
  }
}
@container distribution (width < 490px) {
  .time-tile {
    min-height: 132px;
  }
  .short .time-tile {
    min-height: 90px;
  }
  .tile-content,
  .short .tile-content {
    padding: 12px 56px;
    gap: 7px;
  }
  .tile-name {
    font-size: 22px;
  }
  .short .tile-name {
    font-size: 19px;
  }
  .time-tile .task-stats-share {
    top: 11px;
    right: 13px;
    font-size: 14px;
  }
  .time-tile .task-stats-time {
    font-size: 13px;
  }
  .task-stats-time strong {
    font-size: 28px;
  }
  .short .task-stats-time strong {
    font-size: 22px;
  }
}
@container tile (width < 252px) {
  .tile-content,
  .short .tile-content {
    padding: 32px 6px 15px;
    gap: 8px;
  }
  .time-tile .tile-name {
    font-size: clamp(17px, 11.5cqi, 21px);
  }
  .time-tile .task-stats-share {
    top: 11px;
    right: 14px;
    font-size: 14px;
  }
  .time-tile .task-stats-time {
    font-size: 12px;
    gap: 3px 5px;
  }
  .time-tile .task-stats-time strong {
    font-size: clamp(20px, 13.5cqi, 26px);
    margin-right: 2px;
  }
}
@container tile (width < 135px) {
  .time-tile .tile-name {
    font-size: 14px;
  }
  .time-tile .task-stats-time {
    font-size: 11px;
    gap: 2px;
  }
  .time-tile .task-stats-time strong {
    font-size: 18px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .tile-chart {
    animation: show-tiles 180ms ease-out;
  }
  button.time-tile {
    transition: filter 150ms;
  }
  @keyframes show-tiles {
    from {
      opacity: 0.35;
      transform: translateY(3px);
    }
  }
}
</style>

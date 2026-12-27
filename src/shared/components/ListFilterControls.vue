<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { NInput, NPopover, type InputProps } from 'naive-ui';
import { ArrowDown, ArrowUp, Check, ChevronDown, Search, X } from 'lucide-vue-next';
import ListCategoryTabs from './ListCategoryTabs.vue';
import ListFilterChips from './ListFilterChips.vue';
import type { ListFilterChip, ListFilterOption, ListFilterTool } from './listFilterTypes';

const props = defineProps<{
  category?: string;
  categories?: readonly ListFilterOption[];
  search: string;
  searchPlaceholder: string;
  chips: readonly ListFilterChip[];
  tools: readonly ListFilterTool[];
  panel?: boolean;
  // When set, clear chips in place and keep the reset action in this tool's menu.
  inlineClearMenu?: string;
}>();
const emit = defineEmits<{
  category: [value: string];
  search: [value: string];
  select: [key: string, value: string];
  remove: [key: string];
  clear: [];
  overlay: [open: boolean];
  opened: [key: string];
}>();

const input = ref<InstanceType<typeof NInput>>();
const open = ref<string | null>(null);
const panels = new Map<string, HTMLElement>();
const triggers = new Map<string, HTMLElement>();
let returnFocus: HTMLElement | null = null;
const searchTheme: InputProps['themeOverrides'] = {
  color: 'var(--surface-3)',
  colorFocus: 'var(--surface-3)',
  border: '1px solid transparent',
  borderHover: '1px solid transparent',
  borderFocus: '1px solid var(--muted)',
  boxShadowFocus: 'none',
  borderRadius: 'var(--radius)',
};
const layout = computed(() => ({
  '--filter-tool-columns': props.tools.map((tool) => tool.width + 'px').join(' '),
  '--filter-tool-count': props.tools.length,
}));

function setElement(elements: Map<string, HTMLElement>, key: string, element: unknown) {
  if (element instanceof HTMLElement) elements.set(key, element);
  else elements.delete(key);
}

function focusSearch(select = false) {
  input.value?.focus();
  if (select) input.value?.select();
}

function clearSearch() {
  emit('search', '');
  focusSearch();
}

function focusTool(key: string) {
  triggers.get(key)?.focus({ preventScroll: true });
}

async function closePopovers(restore = false) {
  const previous = open.value;
  open.value = null;
  emit('overlay', false);
  if (!restore) return;
  await nextTick();
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  else if (previous) focusTool(previous);
}

async function show(key: string, trigger?: HTMLElement) {
  if (open.value === key) return;
  returnFocus = trigger || (document.activeElement as HTMLElement | null);
  open.value = key;
  emit('opened', key);
  emit('overlay', true);
  await nextTick();
  const panel = panels.get(key);
  (
    panel?.querySelector<HTMLElement>('[data-filter-autofocus] input') ||
    panel?.querySelector<HTMLElement>('[aria-pressed="true"]') ||
    panel?.querySelector<HTMLElement>('button')
  )?.focus();
}

function updateOpen(key: string, value: boolean) {
  if (value) void show(key, triggers.get(key));
  else if (open.value === key) void closePopovers();
}

function choose(key: string, value: string) {
  emit('select', key, value);
  void closePopovers(true);
}

function handleEscape(event: KeyboardEvent) {
  if (event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  void closePopovers(true);
}

function popupKey(event: KeyboardEvent, key: string) {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    handleEscape(event);
    return;
  }
  if (
    !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) ||
    (event.target as HTMLElement).closest('input')
  )
    return;
  const items = [...(panels.get(key)?.querySelectorAll<HTMLButtonElement>('.filter-choice') || [])];
  if (!items.length) return;
  event.preventDefault();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[index]?.focus();
}

function editChip(key: string) {
  if (key === 'search') {
    void closePopovers();
    focusSearch(true);
  } else void show(key);
}

const inlineChips = computed(
  () => new Map((props.inlineClearMenu ? props.chips : []).map((chip) => [chip.key, chip])),
);

function removeInline(key: string) {
  void closePopovers();
  emit('remove', key);
  focusTool(key);
}

function clear() {
  void closePopovers();
  emit('clear');
}

onBeforeUnmount(() => {
  if (open.value) emit('overlay', false);
});
defineExpose({ focusSearch, focusTool, closePopovers });
</script>

<template>
  <div class="question-filters" :class="{ 'question-filters--panel': panel }" :style="layout">
    <ListCategoryTabs
      v-if="categories?.length"
      :value="category ?? ''"
      :options="categories"
      @change="emit('category', $event)"
    />
    <div class="filter-tools-row">
      <NInput
        ref="input"
        class="filter-search-input"
        :class="{ 'reading-panel-search': panel }"
        :value="search"
        :placeholder="searchPlaceholder"
        :input-props="{ 'aria-label': '搜索题目' }"
        :theme-overrides="searchTheme"
        @update:value="emit('search', $event)"
      >
        <template #prefix><Search :size="16" aria-hidden="true" /></template>
        <template v-if="search" #suffix>
          <button
            class="filter-search-clear"
            type="button"
            aria-label="清除搜索关键词"
            @mousedown.prevent
            @click="clearSearch"
          >
            <X :size="16" aria-hidden="true" />
          </button>
        </template>
      </NInput>
      <div
        v-for="tool in tools"
        :key="tool.key"
        class="filter-control"
        :class="{ 'filter-control-inline': inlineChips.has(tool.key) }"
      >
        <NPopover
          :show="open === tool.key"
          trigger="click"
          placement="bottom-start"
          :show-arrow="false"
          @update:show="updateOpen(tool.key, $event)"
        >
          <template #trigger>
            <button
              :ref="(element) => setElement(triggers, tool.key, element)"
              type="button"
              class="filter-tool"
              :class="{ 'filter-tool-active': tool.active }"
              :aria-label="tool.name"
              :title="inlineChips.get(tool.key)?.value ?? tool.label"
              aria-haspopup="dialog"
              :aria-expanded="open === tool.key"
              @keydown.down.prevent="show(tool.key, $event.currentTarget as HTMLElement)"
              @keydown.esc="open === tool.key && handleEscape($event)"
            >
              <component :is="tool.icon" :size="16" aria-hidden="true" />
              <span>{{ inlineChips.get(tool.key)?.value ?? tool.label }}</span>
              <span v-if="tool.badge" class="filter-count">{{ tool.badge }}</span>
              <ArrowDown v-if="tool.direction === 'down'" :size="13" aria-hidden="true" />
              <ArrowUp v-else-if="tool.direction === 'up'" :size="13" aria-hidden="true" />
              <ChevronDown v-else-if="!inlineChips.has(tool.key)" :size="13" aria-hidden="true" />
            </button>
          </template>
          <div
            :ref="(element) => setElement(panels, tool.key, element)"
            class="question-filter-popover"
            :class="{ 'filter-popover-scroll': (tool.options?.length ?? 0) > 7 }"
            :style="tool.popoverWidth ? { width: tool.popoverWidth + 'px' } : undefined"
            data-question-filter-popover
            role="dialog"
            aria-modal="false"
            :aria-label="tool.name"
            @keydown="popupKey($event, tool.key)"
          >
            <slot :name="'menu-' + tool.key" :select="(value: string) => choose(tool.key, value)">
              <div v-if="tool.heading" class="filter-popover-heading">{{ tool.heading }}</div>
              <button
                v-for="option in tool.options"
                :key="option.value"
                type="button"
                class="filter-choice filter-menu-choice"
                :aria-pressed="tool.value === option.value"
                @click="choose(tool.key, option.value)"
              >
                <slot name="option" :tool="tool" :option="option"
                  ><span>{{ option.label }}</span></slot
                >
                <Check v-if="tool.value === option.value" :size="14" aria-hidden="true" />
              </button>
            </slot>
            <button
              v-if="inlineClearMenu === tool.key && chips.length"
              class="filter-choice filter-menu-choice filter-reset"
              type="button"
              @click="clear"
            >
              清除筛选
            </button>
          </div>
        </NPopover>
        <button
          v-if="inlineChips.has(tool.key)"
          type="button"
          class="filter-inline-remove"
          :aria-label="'移除' + inlineChips.get(tool.key)?.label + '筛选'"
          @click="removeInline(tool.key)"
        >
          <X :size="14" aria-hidden="true" />
        </button>
      </div>
    </div>
    <ListFilterChips
      v-if="!inlineClearMenu"
      :chips="chips"
      @edit="editChip"
      @remove="emit('remove', $event)"
      @clear="clear"
    >
      <template #value="{ chip }">
        <slot name="chip-value" :chip="chip">
          <span class="filter-chip-value">{{ chip.value }}</span>
        </slot>
      </template>
    </ListFilterChips>
  </div>
</template>
<style scoped>
.question-filters {
  display: grid;
  flex-shrink: 0;
  gap: 14px;
  min-width: 0;
  padding: 16px 20px 14px;
  border-bottom: 1px solid var(--line);
  font-size: 14px;
}
.filter-tools-row {
  display: grid;
  grid-template-columns: minmax(260px, 420px) var(--filter-tool-columns);
  align-items: center;
  gap: 8px;
}
.filter-search-input {
  width: 100%;
  min-width: 0;
}
.filter-search-clear {
  display: grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--muted);
}
.filter-search-clear:hover {
  color: var(--heading);
}
.filter-search-clear:focus-visible {
  outline: 1px solid var(--muted);
  outline-offset: -1px;
}
.filter-control {
  display: contents;
}
.filter-control-inline {
  display: flex;
  align-items: center;
  min-width: 0;
  border-radius: 6px;
  background: var(--primary-soft);
}
.filter-control-inline .filter-tool {
  flex: 1;
  padding-right: 0;
  border-radius: 6px 0 0 6px;
}
.filter-control-inline .filter-tool:has(.filter-count) {
  gap: 3px;
  padding-left: 3px;
}
.filter-inline-remove {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 38px;
  padding: 0;
  border: 0;
  border-radius: 0 6px 6px 0;
  color: var(--muted);
  background: transparent;
}
.filter-inline-remove:hover {
  color: var(--heading);
  background: var(--surface-2);
}
.filter-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  max-width: 172px;
  height: 38px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
}
.filter-tool > span:first-of-type {
  overflow: hidden;
  text-overflow: ellipsis;
}
.filter-tool > svg {
  flex-shrink: 0;
}
.filter-tool:hover,
.filter-tool[aria-expanded='true'] {
  background: var(--surface-2);
}
.filter-tool-active {
  background: var(--primary-soft);
}
.filter-count {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 3px;
  border-radius: 4px;
  background: var(--primary-soft);
  color: var(--text);
  font-size: 12px;
}
.filter-inline-remove:focus-visible,
.filter-tool:focus-visible,
.filter-choice:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.question-filter-popover {
  width: 190px;
  max-width: calc(100vw - 56px);
  color: var(--text);
  font-size: 14px;
}
.filter-popover-scroll {
  max-height: min(300px, 50dvh);
  margin: -4px;
  padding: 4px;
  overflow-y: auto;
}
.filter-popover-heading {
  padding: 4px 9px 8px;
  color: var(--muted);
  font-size: 12px;
}
.filter-choice {
  font: inherit;
  font-size: 14px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
}
.filter-menu-choice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 38px;
  padding: 6px 9px;
  text-align: left;
}
.filter-reset {
  margin-top: 4px;
  color: var(--muted);
}
.filter-menu-choice :deep(.mastery-badge) {
  font-size: 14px;
  line-height: 22px;
}
.filter-menu-choice:hover,
.filter-menu-choice[aria-pressed='true'] {
  background: var(--surface-2);
}
@container (max-width: 900px) {
  .filter-tools-row {
    grid-template-columns: repeat(var(--filter-tool-count), minmax(0, 1fr));
  }
  .filter-search-input {
    grid-column: 1 / -1;
  }
  .filter-tool {
    width: 100%;
    max-width: none;
  }
}
@container (max-width: 620px) {
  .filter-tools-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.question-filters--panel {
  padding: 0;
  border: 0;
  gap: 14px;
}
.question-filters--panel .filter-tools-row {
  grid-template-columns: repeat(var(--filter-tool-count), minmax(0, 1fr));
}
.question-filters--panel .filter-search-input {
  grid-column: 1 / -1;
}
.question-filters--panel .filter-tool {
  width: 100%;
  max-width: none;
  padding: 0 5px;
}
@media (max-width: 760px) {
  .question-filters:not(.question-filters--panel) {
    padding: 12px 16px;
  }
  .question-filters--panel .filter-tools-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

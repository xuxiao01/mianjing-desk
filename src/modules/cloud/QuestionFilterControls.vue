<script setup lang="ts">
import { computed, ref } from 'vue';
import { NInput } from 'naive-ui';
import {
  Search,
  Building2,
  ChartNoAxesColumn,
  SlidersHorizontal,
  ArrowDownWideNarrow,
  Check,
} from 'lucide-vue-next';
import { masteries, type Mastery, type QuestionFilters } from '@/shared/types/domain';
import { useCompanyCatalog } from '@/shared/composables/useCompanyCatalog';
import { companyColorStyle } from '@/shared/utils/companyColors';
import ListFilterControls from '@/shared/components/ListFilterControls.vue';
import type { ListFilterTool } from '@/shared/components/listFilterTypes';
import MasteryBadge from '@/shared/components/MasteryBadge.vue';
import CompanyLabel from '@/shared/components/CompanyLabel.vue';
import {
  activeFilterChips,
  categoryOptions,
  filterCount,
  sortOptions,
  type FilterTool,
  type FilterCompany,
  type FilterChipKey,
} from './filterModel';

const props = defineProps<{
  filters: QuestionFilters;
  companies: FilterCompany[];
  panel?: boolean;
}>();
const emit = defineEmits<{
  filter: [key: keyof QuestionFilters, value: string | number | null];
  clear: [];
  overlay: [open: boolean];
}>();
const catalog = useCompanyCatalog();
const controls = ref<InstanceType<typeof ListFilterControls>>();
const companySearch = ref('');
const selectedCompany = computed(
  () =>
    props.companies.find((item) => item.value === props.filters.company)?.label ||
    catalog.value.items.find((item) => item.id === props.filters.company)?.name ||
    '未找到的公司',
);
const chips = computed(() => activeFilterChips(props.filters, selectedCompany.value));
const companyChoices = computed(() => {
  const query = companySearch.value.trim().toLocaleLowerCase();
  return props.companies.filter((item) =>
    [
      item.label,
      ...(catalog.value.items.find((company) => company.id === item.value)?.aliases || []),
    ].some((name) => name.toLocaleLowerCase().includes(query)),
  );
});
const masteryOptions = [
  { value: '', label: '全部掌握程度' },
  ...masteries.map((value) => ({ value, label: value })),
];
const organizedOptions = [
  { value: '', label: '全部整理状态' },
  { value: 'true', label: '已整理' },
  { value: 'false', label: '待整理' },
];
const tools = computed<ListFilterTool[]>(() => [
  {
    key: 'company',
    label: props.filters.company ? selectedCompany.value : '公司',
    name: '筛选公司',
    icon: Building2,
    value: props.filters.company,
    active: !!props.filters.company,
    width: 132,
    popoverWidth: 300,
  },
  {
    key: 'mastery',
    label: props.filters.mastery || '掌握程度',
    name: '筛选掌握程度',
    icon: ChartNoAxesColumn,
    value: props.filters.mastery,
    active: !!props.filters.mastery,
    width: 140,
    options: masteryOptions,
  },
  {
    key: 'organized',
    label: '筛选',
    name: '筛选整理状态',
    icon: SlidersHorizontal,
    value: props.filters.organized,
    active: !!props.filters.organized,
    badge: filterCount(props.filters),
    heading: '整理状态',
    width: 116,
    options: organizedOptions,
  },
  {
    key: 'sort',
    label: sortOptions.find((item) => item.value === props.filters.sort)?.label || '优先级',
    name: '排序',
    icon: ArrowDownWideNarrow,
    value: props.filters.sort,
    active: props.filters.sort !== 'priority',
    direction: 'down',
    width: 152,
    options: sortOptions,
  },
]);

defineExpose({
  focusSearch: (select = false) => controls.value?.focusSearch(select),
  closePopovers: (restore = false) => controls.value?.closePopovers(restore),
});
</script>

<template>
  <ListFilterControls
    ref="controls"
    :panel="panel"
    :inline-clear-menu="panel ? undefined : 'organized'"
    :category="filters.category"
    :categories="categoryOptions"
    :search="filters.search"
    :chips="chips"
    :tools="tools"
    search-placeholder="搜索题目、问法、知识点…"
    @category="emit('filter', 'category', $event)"
    @search="emit('filter', 'search', $event)"
    @select="(key, value) => emit('filter', key as FilterTool, value)"
    @remove="emit('filter', $event as FilterChipKey, '')"
    @clear="emit('clear')"
    @overlay="emit('overlay', $event)"
    @opened="companySearch = ''"
  >
    <template #menu-company="{ select }">
      <NInput
        v-model:value="companySearch"
        clearable
        placeholder="输入公司名称"
        :input-props="{ 'aria-label': '搜索筛选公司' }"
        data-filter-autofocus
      >
        <template #prefix><Search :size="15" /></template>
      </NInput>
      <button
        type="button"
        class="filter-choice filter-all-company"
        :aria-pressed="!filters.company"
        @click="select('')"
      >
        全部公司<Check v-if="!filters.company" :size="14" />
      </button>
      <div class="filter-company-options" role="group" aria-label="可筛选公司">
        <button
          v-for="company in companyChoices"
          :key="company.value"
          type="button"
          class="filter-choice filter-company-choice"
          :style="companyColorStyle(company.label, catalog)"
          :aria-pressed="filters.company === company.value"
          :title="company.label"
          @click="select(company.value)"
        >
          <Check
            v-if="filters.company === company.value"
            class="filter-company-check"
            :size="14"
            aria-hidden="true"
          />
          <CompanyLabel :name="company.label" bare />
        </button>
        <p v-if="!companyChoices.length" class="filter-option-empty">
          {{ companySearch.trim() ? '没有匹配的公司' : '暂无可筛选公司' }}
        </p>
      </div>
    </template>
    <template #option="{ tool, option }">
      <MasteryBadge
        v-if="tool.key === 'mastery' && option.value"
        :mastery="option.value as Mastery"
      />
      <span v-else>{{ option.label }}</span>
    </template>
    <template #chip-value="{ chip }">
      <CompanyLabel v-if="chip.key === 'company'" :name="chip.value" />
      <span v-else class="filter-chip-value">{{ chip.value }}</span>
    </template>
  </ListFilterControls>
</template>

<style scoped>
.filter-choice {
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
}
.filter-all-company {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 38px;
  padding: 6px 9px;
  margin: 8px 0;
  text-align: left;
}
.filter-all-company:hover {
  background: var(--surface-2);
}
.filter-company-options {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 10px;
  max-height: 240px;
  overflow-y: auto;
  padding: 3px;
  margin: -3px;
}
.filter-company-choice {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 72px;
  max-width: 100%;
  min-height: 36px;
  padding: 5px 24px;
  border: 1px solid var(--company-border);
  border-radius: 999px;
  background: var(--company-background);
  color: var(--company-color);
  line-height: 24px;
}
.filter-company-choice:hover {
  background: var(--company-hover-background);
}
.filter-company-choice[aria-pressed='true'] {
  background: var(--company-selected-background);
}
.filter-company-check {
  position: absolute;
  left: 7px;
  top: 50%;
  transform: translateY(-50%);
}
.filter-option-empty {
  margin: 8px 0;
  color: var(--muted);
  font-size: 12px;
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useQuery } from '@tanstack/vue-query';
import { NButton } from 'naive-ui';
import { BriefcaseBusiness, ChevronDown, CloudCheck, Database, Settings2 } from 'lucide-vue-next';
import PageHeading from '@/shared/components/PageHeading.vue';
import DataState from '@/shared/components/DataState.vue';
import ManagementPanel from '@/shared/components/ManagementPanel.vue';
import { canEdit } from '@/modules/auth/session';
import NotebookProblemTypes from '@/modules/notebooks/NotebookProblemTypes.vue';
import CompanyCatalogManager from './CompanyCatalogManager.vue';
import { cloud } from './api';
import { useCatalog } from './queries';

const managing = ref(false);
const expanded = ref(false);
const previewLimit = 8;
const { data, error, refetch } = useQuery({
  queryKey: ['mianjing', 'overview'],
  queryFn: ({ signal }) => cloud.list({ pageSize: 10 }, signal),
});
const {
  data: catalog,
  isPending: loadingCompanies,
  error: catalogError,
  refetch: reloadCompanies,
} = useCatalog();
const companies = computed(() => catalog.value?.items ?? []);
const visibleCompanies = computed(() =>
  expanded.value ? companies.value : companies.value.slice(0, previewLimit),
);
</script>

<template>
  <div class="data-management">
    <PageHeading title="数据管理">
      <span class="cloud-storage"><CloudCheck :size="22" aria-hidden="true" />云端保存</span>
    </PageHeading>
    <div class="overview">
      <Database :size="17" aria-hidden="true" />云端题库
      <span aria-hidden="true">·</span>
      <NButton v-if="error" text @click="refetch()">题目数量加载失败，重试</NButton>
      <span v-else>{{ data ? data.total + ' 道题目' : '加载中…' }}</span>
    </div>

    <div class="management-grid">
      <ManagementPanel title="公司标签" :count="catalogError ? undefined : catalog?.items.length">
        <template #icon><BriefcaseBusiness :size="21" aria-hidden="true" /></template>
        <template #action>
          <NButton v-if="canEdit" :disabled="!catalog || !!catalogError" @click="managing = true">
            <template #icon><Settings2 :size="16" /></template>管理标签
          </NButton>
        </template>
        <DataState :loading="loadingCompanies" :error="catalogError" @retry="reloadCompanies()">
          <div v-if="companies.length" id="company-cards" class="company-grid">
            <RouterLink
              v-for="company in visibleCompanies"
              :key="company.id"
              class="company-card"
              :to="{ path: '/questions', query: { company: company.id } }"
            >
              <span class="initial" aria-hidden="true">{{ Array.from(company.name)[0] }}</span>
              <span class="company-name"
                >{{ company.name }}<small v-if="!company.enabled">已停用</small></span
              >
            </RouterLink>
          </div>
          <p v-else class="muted">暂无公司标签</p>
          <button
            v-if="companies.length > previewLimit"
            type="button"
            class="expand-companies"
            aria-controls="company-cards"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            {{ expanded ? '收起' : '展开全部' }}<ChevronDown :size="16" aria-hidden="true" />
          </button>
        </DataState>
      </ManagementPanel>
      <NotebookProblemTypes v-if="canEdit" />
    </div>
    <CompanyCatalogManager v-if="canEdit && managing" @close="managing = false" />
  </div>
</template>

<style scoped>
.data-management {
  container-type: inline-size;
}
.data-management :deep(.page-heading) {
  margin-bottom: 8px;
}
.overview,
.cloud-storage,
.company-card,
.expand-companies {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cloud-storage {
  color: #0b8175;
  font-weight: 550;
  font-size: 15px;
}
.overview {
  margin-bottom: 22px;
  color: #595b62;
  font-size: 15px;
  flex-wrap: wrap;
}
.management-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
}
.company-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.company-card {
  min-height: 62px;
  padding: 10px 12px;
  gap: 13px;
  border: 1px solid #e5e5e9;
  border-radius: 9px;
  color: var(--heading);
  font-size: 16px;
  font-weight: 550;
  transition:
    background-color 140ms,
    border-color 140ms;
}
.company-card:hover,
.company-card:focus-visible {
  background-color: var(--bg);
  border-color: var(--line-strong);
}
.initial {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 7px;
  color: #585961;
  background: var(--surface-2);
}
.company-name {
  overflow-wrap: anywhere;
  line-height: 1.45;
}
.company-name small {
  display: block;
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
}
.expand-companies {
  justify-content: center;
  margin: 12px auto -6px;
  padding: 8px 16px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
}
.expand-companies:hover {
  color: var(--heading);
}
.expand-companies[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
@container (max-width: 800px) {
  .management-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (max-width: 360px) {
  .company-grid {
    gap: 8px;
  }
  .company-card {
    padding: 8px;
    font-size: 14px;
    gap: 8px;
    min-height: 54px;
  }
  .initial {
    width: 30px;
    height: 30px;
  }
}
@container (max-width: 285px) {
  .company-grid {
    grid-template-columns: 1fr;
  }
}
</style>

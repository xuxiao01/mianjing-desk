<script setup lang="ts">
import { h, onMounted, onUnmounted, watch } from 'vue';
import { useMessage, type MessageReactive } from 'naive-ui';
import { useRouter } from 'vue-router';
import { personalScope } from '@/modules/personal/access';
import { analysisJob, jobVersion, terminalStatus } from './focusAnalysis';
import { openAnalysisReview } from './useFocusTimer';
const router = useRouter();
const messages = useMessage();
let toast: MessageReactive | undefined;
let shown = '';
const key = () => {
  const job = analysisJob.value,
    owner = personalScope.value;
  return job &&
    terminalStatus(job.status) &&
    typeof owner === 'number' &&
    job.expiresAt > Date.now()
    ? owner + '/' + jobVersion(job)
    : '';
};
function notify() {
  const id = key();
  if (!id || id === shown || document.hidden || !document.hasFocus()) return;
  const send = () => {
    if (id !== key() || shown === id || document.hidden || !document.hasFocus()) return;
    const job = analysisJob.value!;
    shown = id;
    try {
      if (localStorage.getItem('x2:analysis-notice') === id) return;
      localStorage.setItem('x2:analysis-notice', id);
    } catch {
      /* Private windows still receive in-page notifications. */
    }
    const text =
      job.status === 'done'
        ? 'AI 分析已完成'
        : job.status === 'partial'
          ? 'AI 分析部分完成'
          : 'AI 分析未完成';
    toast = messages.create(
      () =>
        h('span', [
          text,
          ' · ',
          h(
            'button',
            {
              type: 'button',
              style: 'font-weight:600;cursor:pointer',
              onClick: async () => {
                toast?.destroy();
                if (id !== key()) return;
                await router.push('/time-records');
                if (id === key()) openAnalysisReview(job.roundId);
              },
            },
            '查看',
          ),
        ]),
      { type: job.status === 'done' ? 'success' : 'warning', duration: 5000 },
    );
  };
  if (navigator.locks) void navigator.locks.request('x2:analysis-notice', send).catch(send);
  else send();
}
watch(key, () => {
  toast?.destroy();
  notify();
});
onMounted(() => {
  window.addEventListener('focus', notify);
  document.addEventListener('visibilitychange', notify);
  notify();
});
onUnmounted(() => {
  toast?.destroy();
  window.removeEventListener('focus', notify);
  document.removeEventListener('visibilitychange', notify);
});
</script>
<template><span hidden /></template>

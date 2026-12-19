import { h, onScopeDispose, watch } from 'vue';
import { useMessage, type MessageReactive } from 'naive-ui';
import { personalScope } from '@/modules/personal/access';
import { formatStudyTime, tomatoLabels, type FocusRecord } from './focusModel';
import type { useFocusTimer } from './useFocusTimer';

const notices = {
  start: ['success', '已开始专注'],
  pause: ['info', '已暂停计时'],
  resume: ['success', '已继续计时'],
  defer: ['info', '本轮专注已保留，可稍后继续分配'],
  discard: ['info', '已放弃本轮专注'],
} as const;

export function useFocusMessages(timer: ReturnType<typeof useFocusTimer>) {
  const message = useMessage();
  let current: MessageReactive | undefined;
  let timeout: number | undefined;
  let lastSavedId: string | undefined;
  let countdownId: string | undefined;
  let disposed = false;

  function dismiss() {
    window.clearTimeout(timeout);
    current?.destroy();
    current = undefined;
  }

  function notify(type: 'success' | 'info' | 'warning' | 'error', text: string) {
    if (disposed) return;
    const content = () => h('span', { role: type === 'error' ? 'alert' : 'status' }, text);
    // Update one message in place and restart its lifetime even on repeated clicks.
    if (current) {
      current.type = type;
      current.content = content;
    } else {
      current = message.create(content, { type, duration: 0 });
    }
    window.clearTimeout(timeout);
    timeout = window.setTimeout(dismiss, type === 'error' ? 3000 : 2000);
  }

  function saved({ id, elapsedMs, reward }: FocusRecord) {
    if (lastSavedId === id) return;
    lastSavedId = id;
    const bonus = reward ? `，获得 ${reward.count} 枚${tomatoLabels[reward.grade]}` : '';
    notify('success', `已记录 ${formatStudyTime(elapsedMs)}${bonus}`);
  }

  watch(timer.actionResult, (result) => {
    if (!result) return;
    if (result.type === 'saved') return saved(result.record);
    if (result.type === 'error') return notify('error', result.reason);
    if (result.type === 'defer' && !timer.allocationDraft.value)
      return notify('info', '本轮专注已保留，可稍后继续确认');
    const [type, text] = notices[result.type];
    notify(type, text);
  });

  // The server settles single-task countdowns during polling. The session and
  // records queries can finish in either order, so require a matching record.
  watch([timer.session, timer.records], ([session, records], [previous]) => {
    if (!timer.cloud.value || session.round || session.pending) {
      countdownId = undefined;
      return;
    }
    const round = previous.round;
    if (previous.mode === 'countdown' && round && round.runningSince !== null && !round.tasks) {
      countdownId = round.id;
    }
    if (!countdownId) return;
    const record = records.find((item) => item.id === countdownId);
    if (!record) return;
    countdownId = undefined;
    if (record.mode === 'countdown' && record.status === 'completed') saved(record);
  });

  watch(personalScope, () => {
    lastSavedId = countdownId = undefined;
    dismiss();
  });
  onScopeDispose(() => {
    disposed = true;
    dismiss();
  });
  return notify;
}

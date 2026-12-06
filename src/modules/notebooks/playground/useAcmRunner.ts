import { computed, onBeforeUnmount, ref } from 'vue';
import { acmLimits, type RunEvent, type RunRequest } from './acmProtocol';

type RunStatus = 'idle' | 'starting' | 'running' | 'success' | 'error' | 'timeout' | 'stopped';

export function useAcmRunner() {
  const status = ref<RunStatus>('idle');
  const output = ref('');
  const error = ref('');
  const truncated = ref(false);
  const running = computed(() => status.value === 'starting' || status.value === 'running');
  let worker: Worker | undefined;
  let timer: number | undefined;

  function disposeWorker() {
    window.clearTimeout(timer);
    timer = undefined;
    worker?.terminate();
    worker = undefined;
  }

  function finish(next: RunStatus, message = '') {
    disposeWorker();
    error.value = message;
    status.value = next;
  }

  function reset() {
    finish('idle');
    output.value = '';
    truncated.value = false;
  }

  function stop() {
    if (running.value) finish('stopped');
  }

  function start(request: RunRequest) {
    if (running.value) return;
    reset();
    status.value = 'starting';
    try {
      const active = new Worker(new URL('./acm.worker.ts', import.meta.url), { type: 'module' });
      worker = active;
      timer = window.setTimeout(
        () => finish('error', '运行环境加载超时，请重试'),
        acmLimits.startupMs,
      );
      active.onmessage = ({ data }: MessageEvent<RunEvent>) => {
        if (worker !== active) return;
        switch (data.type) {
          case 'started':
            status.value = 'running';
            window.clearTimeout(timer);
            timer = window.setTimeout(() => finish('timeout'), acmLimits.executionMs);
            break;
          case 'output':
            output.value += data.text;
            truncated.value = data.truncated;
            break;
          case 'finished':
            finish(data.status, data.status === 'error' ? data.error : '');
            break;
        }
      };
      active.onerror = (event) => {
        if (worker !== active) return;
        event.preventDefault();
        finish('error', '运行环境意外中断，请重试');
      };
      active.onmessageerror = () => {
        if (worker === active) finish('error', '读取运行结果失败，请重试');
      };
      active.postMessage(request);
    } catch {
      finish('error', '无法启动运行环境，请重试');
    }
  }

  onBeforeUnmount(disposeWorker);
  return { status, output, error, truncated, running, start, stop, reset };
}

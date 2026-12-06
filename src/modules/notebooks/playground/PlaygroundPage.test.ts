import { identity } from '@/modules/auth/session';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { createNotebookRepository, NOTEBOOK_STORAGE_KEY } from '../repository';
import { acmLimits, type RunEvent } from './acmProtocol';
import PlaygroundPage from './PlaygroundPage.vue';

class PreviewWorker {
  static instances: PreviewWorker[] = [];
  onmessage?: (event: MessageEvent<RunEvent>) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    PreviewWorker.instances.push(this);
  }
  send(data: RunEvent) {
    this.onmessage?.(new MessageEvent('message', { data }));
  }
}

const repo = createNotebookRepository();
let wrapper: VueWrapper | undefined;
async function boot(bookId: string) {
  const router = createRouter({
    history: createMemoryHistory('/mianjing/'),
    routes: [
      { path: '/notebooks/:id?', component: { render: () => null } },
      { path: '/notebooks/:id/playground', component: PlaygroundPage },
    ],
  });
  await router.push('/notebooks/' + bookId + '/playground');
  wrapper = mount(RouterView, {
    global: {
      plugins: [router],
      stubs: {
        PlaygroundEditor: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          methods: { isComposing: () => false },
          template: `<textarea aria-label="JavaScript 代码" :value="modelValue" @keydown.enter.prevent
            @input="$emit('update:modelValue', $event.target.value)"></textarea>`,
        },
      },
    },
  });
  return wrapper;
}

beforeEach(() => {
  identity.value = { role: 'guest', user: null, isAdmin: false, canEdit: false };
  PreviewWorker.instances = [];
  vi.stubGlobal('Worker', PreviewWorker);
  vi.useFakeTimers();
});

afterEach(() => {
  wrapper?.unmount();
  localStorage.removeItem(NOTEBOOK_STORAGE_KEY);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('JS 练习台', () => {
  it('快捷键运行、停止和重跑，保留输入且只展示本轮纯文本结果', async () => {
    const book = repo.create('算法').notebook;
    const before = localStorage.getItem(NOTEBOOK_STORAGE_KEY);
    const view = await boot(book.id);
    const code = view.get<HTMLTextAreaElement>('[aria-label="JavaScript 代码"]');
    const input = view.get<HTMLTextAreaElement>('#playground-stdin');
    const run = view.get('.playground-run');
    expect(input.element.value).toBe('2 3');
    expect(PreviewWorker.instances).toHaveLength(0);
    await code.setValue("console.log('开始')");
    await input.setValue('你好\n');
    await code.trigger('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
    expect(PreviewWorker.instances).toHaveLength(0);
    await code.trigger('keydown', { key: 'Enter', ctrlKey: true });
    const first = PreviewWorker.instances[0]!;
    expect(first.postMessage).toHaveBeenCalledWith({ code: code.element.value, stdin: '你好\n' });
    expect(run.text()).toBe('停止');

    first.send({ type: 'started' });
    first.send({ type: 'output', text: '<b>原样显示</b>\n', truncated: false });
    await run.trigger('click');
    expect(first.terminate).toHaveBeenCalledOnce();
    expect(view.text()).toContain('已停止');
    const output = view.get('.playground-output');
    expect(output.element.textContent).toBe('<b>原样显示</b>\n');
    expect(output.find('b').exists()).toBe(false);

    await input.trigger('keydown', { key: 'Enter', metaKey: true });
    const second = PreviewWorker.instances[1]!;
    expect(second.postMessage).toHaveBeenCalledWith({ code: code.element.value, stdin: '你好\n' });
    expect(view.find('.playground-output').exists()).toBe(false);
    first.send({ type: 'output', text: '之前的结果', truncated: false });
    second.send({ type: 'started' });
    second.send({ type: 'output', text: '新的结果\n', truncated: false });
    second.send({ type: 'finished', status: 'success' });
    await nextTick();
    expect(view.get('.playground-output').element.textContent).toBe('新的结果\n');
    expect(view.text()).toContain('运行完成');
    expect(localStorage.getItem(NOTEBOOK_STORAGE_KEY)).toBe(before);
  });

  it('启动和执行分别限时，离开后终止 Worker 并恢复示例', async () => {
    const view = await boot(repo.create('算法').notebook.id);
    const run = view.get('.playground-run');
    await run.trigger('click');
    await vi.advanceTimersByTimeAsync(acmLimits.startupMs);
    expect(view.text()).toContain('运行环境加载超时');
    expect(PreviewWorker.instances[0]!.terminate).toHaveBeenCalledOnce();

    await run.trigger('click');
    const second = PreviewWorker.instances[1]!;
    second.send({ type: 'started' });
    second.send({ type: 'output', text: '进度\n', truncated: false });
    await vi.advanceTimersByTimeAsync(acmLimits.executionMs);
    expect(second.terminate).toHaveBeenCalledOnce();
    expect(view.text()).toContain('运行超时');
    expect(view.text()).toContain('进度');

    await view.get('#playground-stdin').setValue('草稿');
    await run.trigger('click');
    const third = PreviewWorker.instances[2]!;
    window.dispatchEvent(new Event('pagehide'));
    await nextTick();
    expect(third.terminate).toHaveBeenCalledOnce();
    expect(view.get<HTMLTextAreaElement>('#playground-stdin').element.value).toBe('2 3');
    expect(view.get<HTMLTextAreaElement>('[aria-label="JavaScript 代码"]').element.value).toContain(
      'readFileSync',
    );
    expect(run.text()).toBe('运行');
  });

  it('题本缺失时提供列表入口且无法运行', async () => {
    const view = await boot('missing');
    expect(view.text()).toContain('这个做题本不存在或已被删除');
    expect(view.get('.playground-back').attributes('href')).toBe('/mianjing/notebooks');
    expect(view.find('.playground-run').exists()).toBe(false);
    expect(PreviewWorker.instances).toHaveLength(0);
  });
});

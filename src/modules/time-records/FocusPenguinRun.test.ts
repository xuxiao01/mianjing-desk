import { mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import FocusPenguinRun from './FocusPenguinRun.vue';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('resumes at the elapsed time, snoozes in place and reunites at the end of a lap', async () => {
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const frame = vi.fn(() => 42);
  const cancel = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frame);
  vi.stubGlobal('cancelAnimationFrame', cancel);
  const view = mount(FocusPenguinRun, { props: { elapsedMs: 20000, state: 'running' } });
  const runner = view.get('[data-part="child"]');
  const position = runner.attributes('transform');
  const sleep = view.get('[data-part="sleep"]');
  const heart = view.get('[data-part="love"]');
  expect(sleep.attributes('opacity')).toBe('0');
  expect(frame).toHaveBeenCalled();
  await view.setProps({ state: 'paused' });
  expect(cancel).toHaveBeenCalledWith(42);
  expect(runner.attributes('transform')).toBe(position);
  expect(sleep.attributes('opacity')).toBe('1');
  expect(view.get('button').attributes('disabled')).toBeDefined();
  await view.setProps({ state: 'running', elapsedMs: 46500 });
  expect(sleep.attributes('opacity')).toBe('0');
  expect(heart.attributes('opacity')).toBe('1');
  await view.setProps({ state: 'paused', elapsedMs: 68000 });
  expect(heart.attributes('opacity')).toBe('0');
  expect(runner.attributes('transform')).toBe(position);
  await view.setProps({ state: 'running' });
  cancel.mockClear();
  view.unmount();
  expect(cancel).toHaveBeenCalledWith(42);
});

it('keeps reduced-motion previews still even when petted', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const frame = vi.fn();
  vi.stubGlobal('requestAnimationFrame', frame);
  const view = mount(FocusPenguinRun, { props: { elapsedMs: 500, state: 'running' } });
  await view.get('button').trigger('click');
  await view.setProps({ elapsedMs: 12000 });
  expect(frame).not.toHaveBeenCalled();
  view.unmount();
});

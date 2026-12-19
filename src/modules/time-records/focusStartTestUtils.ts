import { flushPromises } from '@vue/test-utils';

export async function openPicker(name: 'mode' | 'tasks') {
  const trigger = document.querySelector<HTMLButtonElement>('[data-picker="' + name + '"]')!;
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    trigger.click();
    await flushPromises();
  }
  return document.querySelector<HTMLElement>('.start-panel')!;
}

export async function pickMode(title: string) {
  const panel = await openPicker(title === '番茄倒计时' ? 'mode' : 'tasks');
  const buttons = panel.querySelectorAll<HTMLButtonElement>('button');
  [...buttons].find((button) => button.textContent?.trim() === title)!.click();
  await flushPromises();
}

export async function taskOptions() {
  const panel = await openPicker('tasks');
  return [
    { label: panel.querySelector('.free')!.textContent?.trim(), value: '' },
    ...[...panel.querySelectorAll<HTMLInputElement>('.parent-option input')].map((input) => ({
      label: input.parentElement!.textContent?.trim(),
      value: input.value,
    })),
  ];
}

export async function select(value: string) {
  const panel = await openPicker('tasks');
  if (!value) panel.querySelector<HTMLButtonElement>('.free')!.click();
  else
    [...panel.querySelectorAll<HTMLInputElement>('.parent-option input')]
      .find((node) => node.value === value)!
      .click();
  await flushPromises();
}

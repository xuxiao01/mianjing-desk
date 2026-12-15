import { computed, onBeforeUnmount, ref, type Ref } from 'vue';
import { reorder, type Memo } from './memos';

interface Drag {
  pointer: number;
  id: string;
  from: number;
  to: number;
  originX: number;
  originY: number;
  x: number;
  y: number;
  left: number;
  top: number;
  width: number;
  active: boolean;
}
export function useMemoSort(items: Ref<Memo[]>, move: (from: number, to: number) => void) {
  const grid = ref<HTMLElement>();
  const drag = ref<Drag>();
  let frame = 0;
  const active = computed(() => (drag.value?.active ? drag.value : null));
  const ordered = computed(() =>
    active.value ? reorder(items.value, active.value.from, active.value.to) : items.value,
  );
  const floating = computed(() => {
    const d = active.value;
    if (!d) return;
    return {
      left: d.left + d.x - d.originX + 'px',
      top: d.top + d.y - d.originY + 'px',
      width: d.width + 'px',
    };
  });

  function start(event: PointerEvent, index: number) {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      drag.value ||
      !grid.value ||
      items.value.length < 2
    )
      return;
    const slot = (event.currentTarget as HTMLElement).closest('.memo-slot');
    if (!slot) return;
    const rect = slot.getBoundingClientRect();
    grid.value.setPointerCapture(event.pointerId);
    drag.value = {
      id: items.value[index].id,
      pointer: event.pointerId,
      from: index,
      to: index,
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      active: false,
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('resize', cancel);
    window.addEventListener('blur', cancel);
  }

  // Use the untransformed grid slots, not the papers moving through them.
  function target() {
    const d = active.value;
    const box = grid.value;
    if (!d || !box) return;
    const rect = box.getBoundingClientRect();
    const slots = box.children;
    const first = slots[0] as HTMLElement;
    const style = getComputedStyle(box);
    const stepX = first.offsetWidth + parseFloat(style.columnGap);
    const stepY = first.offsetHeight + parseFloat(style.rowGap);
    const columns = Math.max(1, Math.round((rect.width - first.offsetWidth) / stepX) + 1);
    const column = Math.min(
      columns - 1,
      Math.max(0, Math.round((d.x - rect.left - first.offsetWidth / 2) / stepX)),
    );
    const row = Math.max(0, Math.round((d.top + d.y - d.originY - rect.top) / stepY));
    d.to = Math.min(items.value.length - 1, row * columns + column);
  }
  function scroll() {
    const d = active.value;
    if (!d) return;
    const delta = d.y < 54 ? -10 : d.y > window.innerHeight - 54 ? 10 : 0;
    if (delta) {
      window.scrollBy(0, delta);
      target();
    }
    frame = requestAnimationFrame(scroll);
  }
  function track(event: PointerEvent) {
    const d = drag.value;
    if (!d || d.pointer !== event.pointerId) return;
    d.x = event.clientX;
    d.y = event.clientY;
    if (!d.active) {
      if (Math.hypot(d.x - d.originX, d.y - d.originY) < 5) return;
      d.active = true;
      frame = requestAnimationFrame(scroll);
    }
    target();
  }
  function cancel() {
    const d = drag.value;
    drag.value = undefined;
    if (d && grid.value?.hasPointerCapture(d.pointer)) grid.value.releasePointerCapture(d.pointer);
    window.removeEventListener('keydown', escape);
    window.removeEventListener('resize', cancel);
    window.removeEventListener('blur', cancel);
    cancelAnimationFrame(frame);
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') cancel();
  }
  function drop(event: PointerEvent) {
    if (drag.value?.pointer !== event.pointerId) return;
    track(event);
    const d = active.value;
    cancel();
    if (d && d.to !== d.from) move(d.from, d.to);
  }
  onBeforeUnmount(cancel);
  return { grid, ordered, active, floating, start, track, drop, cancel };
}

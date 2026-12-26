export const minuteMs = 60_000;
export const focusPresets = [25, 35, 50] as const;
export const focusModes = ['count-up', 'countdown'] as const;
export type FocusMode = (typeof focusModes)[number];
export const focusModeLabels: Record<FocusMode, string> = {
  'count-up': '正向计时',
  countdown: '番茄倒计时',
};

export const tomatoGrades = ['regular', 'silver', 'gold'] as const;
export type TomatoGrade = (typeof tomatoGrades)[number];
export const tomatoLabels: Record<TomatoGrade, string> = {
  regular: '普通番茄',
  silver: '银番茄',
  gold: '金番茄',
};

export type TomatoReward = { grade: TomatoGrade; count: 0.5 | 1 };

export interface FocusTaskSnapshot {
  id: string;
  title: string;
}

export interface FocusSelection {
  selectionMode?: 'single' | 'multi';
  selectedParentIds?: string[];
  multiExcludedSubtaskIds?: string[];
}

export type FocusItem = FocusTaskSnapshot & { parentTask?: FocusTaskSnapshot };
export type FocusAllocation = FocusItem & { percent: number };
export interface FocusAllocationDraft {
  open: boolean;
  fixedTaskIds: string[];
  addedTaskIds?: string[];
  crossGroup?: true;
  corrections?: { thread: string; taskId: string; receipt: string }[];
}

export interface FocusDurationDraft {
  hours: string;
  minutes: string;
  // A previously edited minutes/seconds draft may differ from the measured round.
  legacyElapsedMs?: number;
  open?: boolean;
}

export interface FocusRecord {
  corrected?: boolean;
  id: string;
  mode: FocusMode;
  openedAt: number | null;
  endedAt: number;
  elapsedMs: number;
  status: 'completed' | 'ended-early';
  reward: TomatoReward | null;
  task?: { id: string | null; title: string };
  allocations?: FocusAllocation[];
  parentTask?: FocusTaskSnapshot & { elapsedMs?: number };
}

export interface FocusRound {
  id: string;
  openedAt: number | null;
  elapsedMs: number;
  runningSince: number | null;
  task?: FocusTaskSnapshot;
  tasks?: FocusItem[];
  parentTask?: FocusTaskSnapshot;
}

export interface FocusSession extends FocusSelection {
  correctedFrom?: number;
  mode: FocusMode;
  minutes: number;
  round: FocusRound | null;
  pending: FocusRecord | null;
  selectedTaskId?: string;
  excludedSubtaskIds?: string[];
  allocationDraft?: FocusAllocationDraft;
  durationDraft?: FocusDurationDraft;
  submitted?: true;
}

export function roundedMinutes(ms: number) {
  return ms < minuteMs ? 0 : Math.round(ms / minuteMs);
}

export function draftFocusDuration(elapsedMs: number): FocusDurationDraft {
  const total = roundedMinutes(elapsedMs);
  return { hours: String(Math.floor(total / 60)), minutes: String(total % 60) };
}

type DurationResult =
  | { elapsedMs: number; error?: never; field?: never }
  | { elapsedMs: null; error: string; field: 'hours' | 'minutes' };

export function resolveFocusDuration(draft: FocusDurationDraft, elapsedMs: number): DurationResult {
  if (!/^\d+$/.test(draft.hours))
    return { elapsedMs: null, field: 'hours', error: '小时请输入非负整数，例如 0 或 1。' };
  const minutes = Number(draft.minutes);
  if (!/^\d+$/.test(draft.minutes) || minutes >= 60) {
    const value = draft.minutes ? '，当前为「' + draft.minutes + '」' : '';
    return { elapsedMs: null, field: 'minutes', error: '分钟需为 0–59 的整数' + value + '。' };
  }
  const total = Number(draft.hours) * 60 + minutes;
  const original = draft.legacyElapsedMs ?? elapsedMs;
  // Reopening the editor or returning to its original value must preserve the measured time.
  if (total === roundedMinutes(original)) return { elapsedMs: original };
  if (total === 0)
    return { elapsedMs: null, field: 'minutes', error: '修改后的用时至少为 1 分钟。' };
  if (!isFocusMinutes(total))
    return { elapsedMs: null, field: 'hours', error: '小时数过大，请重新输入。' };
  return { elapsedMs: total * minuteMs };
}

export function isFocusTaskSnapshot(value: unknown): value is FocusTaskSnapshot {
  const task = value as Partial<FocusTaskSnapshot> | null;
  return (
    !!task &&
    typeof task.id === 'string' &&
    task.id.length > 0 &&
    typeof task.title === 'string' &&
    task.title.trim().length > 0
  );
}

export function isFocusMinutes(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    value > 0 &&
    Number.isSafeInteger(value * minuteMs) &&
    Number.isInteger(value)
  );
}

export function elapsedAt(round: FocusRound, now: number) {
  if (round.runningSince === null) return round.elapsedMs;
  return round.elapsedMs + Math.max(0, now - round.runningSince);
}

export function tomatoFor(elapsedMs: number): TomatoReward {
  const minutes = Math.floor(elapsedMs / minuteMs);
  if (minutes < 25) return { grade: 'regular', count: 0.5 };
  if (minutes === 25) return { grade: 'regular', count: 1 };
  return { grade: minutes <= 45 ? 'silver' : 'gold', count: 1 };
}

export function formatClock(seconds: number, showHours = false) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const parts = showHours || hours ? [hours, minutes, seconds % 60] : [minutes, seconds % 60];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

export function focusDurationParts(ms: number, minutes = roundedMinutes(ms)) {
  if (!minutes && ms > 0) return [{ value: '不足 1', unit: '分钟' }];
  const hours = Math.floor(minutes / 60);
  const parts = [];
  if (hours) parts.push({ value: hours, unit: '小时' });
  if (!hours || minutes % 60) parts.push({ value: minutes % 60, unit: '分钟' });
  return parts;
}

export function formatStudyTime(ms: number, minutes = roundedMinutes(ms)) {
  return focusDurationParts(ms, minutes)
    .map(({ value, unit }) => `${value} ${unit}`)
    .join(' ');
}

export function formatFocusPercent(percent: number) {
  if (percent > 0 && percent < 0.05) return '<0.1%';
  if (percent < 100 && percent >= 99.95) return '>99.9%';
  return Math.round(percent * 10) / 10 + '%';
}

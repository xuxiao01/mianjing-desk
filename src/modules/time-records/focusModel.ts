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
}

export interface FocusDurationDraft {
  minutes: string;
  seconds: string;
  open?: boolean;
}

export interface FocusRecord {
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

export function draftFocusDuration(elapsedMs: number): FocusDurationDraft {
  return {
    minutes: String(Math.floor(elapsedMs / minuteMs)),
    seconds: String(Math.floor(elapsedMs / 1000) % 60),
  };
}

export function resolveFocusDuration(draft: FocusDurationDraft, elapsedMs: number) {
  if (!/^\d+$/.test(draft.minutes) || !/^\d+$/.test(draft.seconds)) return null;
  const seconds = Number(draft.seconds);
  const adjustedMs = Number(draft.minutes) * minuteMs + seconds * 1000;
  if (seconds >= 60 || adjustedMs < 1000 || !Number.isSafeInteger(adjustedMs)) return null;
  // Keep the measured milliseconds when the displayed whole-second value is unchanged.
  return adjustedMs === Math.floor(elapsedMs / 1000) * 1000 ? elapsedMs : adjustedMs;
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

export function formatStudyTime(ms: number) {
  if (ms < 1000) return '0 秒';
  const minutes = Math.floor(ms / minuteMs);
  const seconds = Math.floor(ms / 1000) % 60;
  if (!minutes && seconds) return `${seconds} 秒`;
  return seconds ? `${minutes} 分钟 ${seconds} 秒` : `${minutes} 分钟`;
}

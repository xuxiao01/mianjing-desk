import type { AnalysisSummary } from './focusAnalysis';
import { request } from '@/shared/api/http';
import type { FocusMode, FocusRecord, FocusRound, FocusSelection } from './focusModel';

export interface AccountFocusSnapshot extends FocusSelection {
  attribution?: AnalysisSummary | null;
  revision: number;
  recordsRevision?: string;
  serverNow: number;
  statsTimeZone: 'Asia/Shanghai';
  phase: 'idle' | 'running' | 'paused' | 'review';
  mode: FocusMode;
  minutes: number;
  selectedTaskId: string | null;
  excludedSubtaskIds: string[];
  round: FocusRound | null;
  pending: FocusRecord | null;
  editableDuration: boolean;
}

export type FocusAction =
  | (FocusSelection & {
      action: 'configure';
      mode?: FocusMode;
      minutes?: number;
      selectedTaskId?: string | null;
      excludedSubtaskIds?: string[];
    })
  | { action: 'start' }
  | { action: 'pause' | 'resume' | 'finish' | 'discard'; roundId: string }
  | {
      action: 'save';
      fromMs?: number;
      toMs?: number;
      roundId: string;
      elapsedMs: number;
      shares?: number[];
      taskShares?: { id: string; percent: number }[];
      additionalTaskIds?: string[];
      crossGroup?: true;
      corrections?: import('./focusModel').FocusAllocationDraft['corrections'];
    };

export interface FocusDevice {
  attribution?: boolean;
  workspace?: {
    state: 'off' | 'building' | 'ready' | 'paused' | 'error';
    pending?: string;
    threads: number;
    messages: number;
    projects: number;
    roots: number;
    bytes: number;
    since: number;
    updated: number;
  };
  id: string;
  createdAt: number;
  expiresAt: number;
}

const session = '/mianjing/focus-session';
const devices = '/mianjing/focus-devices';

export const focusAccountApi = {
  status: (signal: AbortSignal) => request<AccountFocusSnapshot>(session, { signal }),
  send: (action: FocusAction, revision: number) =>
    request<{ session: AccountFocusSnapshot; record?: FocusRecord }>(session + '/actions', {
      method: 'POST',
      body: JSON.stringify({ ...action, revision }),
    }),
  authorize: (challenge: string) =>
    request<null>(devices + '/authorize', {
      method: 'POST',
      body: JSON.stringify({ challenge }),
    }),
  devices: (signal: AbortSignal) => request<FocusDevice[]>(devices, { signal }),
  revoke: (id: string) =>
    request<null>(devices + '/' + encodeURIComponent(id), { method: 'DELETE' }),
};

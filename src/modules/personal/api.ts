import { request } from '@/shared/api/http';
import type { NotebookCover } from '@/modules/notebooks/notebookCovers';
import type {
  NotebookProblem,
  NotebookProblemInput,
  NotebookProblemPatch,
  NotebookProblemType,
  NotebookProgressChange,
} from '@/modules/notebooks/repository';
import type { FocusRecord, FocusTaskSnapshot } from '@/modules/time-records/focusModel';
import type { FocusTask } from '@/modules/time-records/focusTasks';

export type FocusHistoryResponse =
  FocusRecord[] | { records: FocusRecord[]; recordsRevision: string };

export interface NotebookSummary {
  id: string;
  name: string;
  cover: NotebookCover;
  createdAt: string;
  problemCount: number;
}

export type NotebookDetail = NotebookSummary & { problems: NotebookProblem[] };
export type PersonalProblemType = NotebookProblemType & { problemCount: number };

type FocusRecordInput = Pick<
  FocusRecord,
  'endedAt' | 'elapsedMs' | 'mode' | 'status' | 'allocations'
> & {
  openedAt: number;
  task?: FocusTaskSnapshot;
  parentTask?: FocusTaskSnapshot;
};

const get = <T>(path: string, signal?: AbortSignal) => request<T>('/mianjing' + path, { signal });
const send = <T>(path: string, method: string, body?: unknown) =>
  request<T>('/mianjing' + path, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const root = (scope: number | 'local' | null) => ['mianjing', 'personal', scope] as const;
export const personalKeys = {
  notebooks: (scope: number | 'local' | null) => [...root(scope), 'notebooks'] as const,
  details: (scope: number | 'local' | null) => [...root(scope), 'notebook'] as const,
  notebook: (scope: number | 'local' | null, id: string) =>
    [...root(scope), 'notebook', id] as const,
  types: (scope: number | 'local' | null) => [...root(scope), 'notebook-types'] as const,
  tasks: (scope: number | 'local' | null) => [...root(scope), 'focus-tasks'] as const,
  records: (scope: number | 'local' | null) => [...root(scope), 'focus-records'] as const,
};

const key = encodeURIComponent;
export const personalApi = {
  notebooks: (signal?: AbortSignal) => get<NotebookSummary[]>('/notebooks', signal),
  notebook: (id: string, signal?: AbortSignal) =>
    get<NotebookDetail>('/notebooks/' + key(id), signal),
  createNotebook: (name: string, cover: NotebookCover) =>
    send<NotebookSummary>('/notebooks', 'POST', { name, cover }),
  updateNotebook: (id: string, name: string, cover: NotebookCover) =>
    send<NotebookSummary>('/notebooks/' + key(id), 'PATCH', { name, cover }),
  deleteNotebook: (id: string) => send<null>('/notebooks/' + key(id), 'DELETE'),
  addProblem: (id: string, input: NotebookProblemInput) =>
    send<NotebookProblem>('/notebooks/' + key(id) + '/problems', 'POST', input),
  updateProblem: (id: string, problemId: string, patch: NotebookProblemPatch) =>
    send<NotebookProblem>('/notebooks/' + key(id) + '/problems/' + key(problemId), 'PATCH', patch),
  progress: (id: string, problemId: string, change: NotebookProgressChange) =>
    send<NotebookProblem>(
      '/notebooks/' + key(id) + '/problems/' + key(problemId) + '/progress',
      'PATCH',
      change,
    ),
  types: (signal?: AbortSignal) => get<PersonalProblemType[]>('/notebook-types', signal),
  createType: (name: string) => send<PersonalProblemType>('/notebook-types', 'POST', { name }),
  renameType: (id: string, name: string) =>
    send<PersonalProblemType>('/notebook-types/' + key(id), 'PATCH', { name }),
  deleteType: (id: string) => send<null>('/notebook-types/' + key(id), 'DELETE'),
  tasks: (signal?: AbortSignal) => get<FocusTask[]>('/focus-tasks', signal),
  addTask: (title: string, parentId?: string, attributionNote?: string) =>
    send<FocusTask>('/focus-tasks', 'POST', { title, parentId, attributionNote }),
  updateTask: (
    id: string,
    input: { title: string; attributionNote?: string } | { completed: boolean },
  ) => send<FocusTask>('/focus-tasks/' + key(id), 'PATCH', input),
  deleteTask: (id: string) => send<null>('/focus-tasks/' + key(id), 'DELETE'),
  records: (signal?: AbortSignal) =>
    get<FocusHistoryResponse>('/focus-records?versioned=1', signal),
  saveRecord: (id: string, input: FocusRecordInput) =>
    send<FocusRecord>('/focus-records/' + key(id), 'PUT', input),
  deleteRecord: (id: string) => send<null>('/focus-records/' + key(id), 'DELETE'),
};

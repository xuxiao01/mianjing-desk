import { request } from '@/shared/api/http';
import type { EvidenceSegment } from './focusIntent';

export interface Source {
  projectRef: string;
  label: string;
  thread: string;
  at: number;
  roundId?: string;
  receipt?: string;
}

export interface Mappings {
  projects: { projectRef: string; taskId: string }[];
  threads: { thread: string; taskId: string }[];
  sources?: Source[];
  local?: boolean;
}

const base = '/mianjing/focus-project-links';
const key = (id: number) => 'mianjing.focus-sources.v1.' + id;
const refPattern = /^[a-f0-9]{64}$/;

export function readSources(owner: number): Source[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(owner)) || '[]') as Source[];
    return rows.filter(
      (s) =>
        refPattern.test(s.projectRef) &&
        refPattern.test(s.thread) &&
        typeof s.label === 'string' &&
        Number.isFinite(s.at),
    );
  } catch {
    return [];
  }
}

// Keep the readable names on the originating browser. No message body, full
// path or chat title is needed for identifying a source in Settings.
export function rememberSources(owner: number, roundId: string, segments: EvidenceSegment[]) {
  const byThread = new Map(readSources(owner).map((s) => [s.thread, s]));
  for (const { project, thread, label, receipt, at } of segments) {
    if (!project || !refPattern.test(project) || !refPattern.test(thread)) continue;
    if ((byThread.get(thread)?.at ?? -1) > at) continue;
    byThread.set(thread, { projectRef: project, label, thread, at, roundId, receipt });
  }
  try {
    localStorage.setItem(
      key(owner),
      JSON.stringify([...byThread.values()].sort((a, b) => b.at - a.at).slice(0, 200)),
    );
  } catch {
    /* Analysis still works when browser storage is unavailable. */
  }
}

export function getMappings(signal?: AbortSignal) {
  return request<Mappings>(base, { signal });
}
export function setMapping(
  scope: 'project' | 'thread',
  ref: string,
  taskId: string,
  proof?: { roundId?: string; receipt?: string },
) {
  if (!refPattern.test(ref)) throw new Error('来源标识无效，请重新分析');
  const path = base + (scope === 'thread' ? '/threads/' : '/') + ref;
  return request<null>(
    path,
    taskId
      ? {
          method: 'PUT',
          body: JSON.stringify({
            taskId,
            ...(scope === 'thread' &&
              proof?.receipt && { roundId: proof.roundId, receipt: proof.receipt }),
          }),
        }
      : { method: 'DELETE' },
  );
}

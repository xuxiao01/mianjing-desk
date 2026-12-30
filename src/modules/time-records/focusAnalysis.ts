import { shallowRef } from 'vue';

// Restore only alongside renewed consent and server support.
export const attributionEnabled = false;

export type AnalysisSummary = {
  jobId: string;
  roundId: string;
  status: string;
  run: number;
  expiresAt: number;
};
export type AnalysisProgress = {
  completed: number;
  total: number;
  calls: number;
  attempts: number;
  selective?: boolean;
  incompleteUpload: boolean;
  reason?: string;
  deadline?: number;
  ranges: { start: number; end: number; error: string; attempts: number }[];
};
export const analysisJob = shallowRef<AnalysisSummary | null>(null);
export function jobVersion(job: AnalysisSummary) {
  return job.jobId + '/' + job.run;
}
export function terminalStatus(status: string) {
  return ['done', 'partial', 'failed'].includes(status);
}

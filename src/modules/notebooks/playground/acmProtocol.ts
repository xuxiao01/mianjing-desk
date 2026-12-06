export const acmLimits = {
  startupMs: 15_000,
  executionMs: 3_000,
  memoryBytes: 32 * 1024 * 1024,
  outputBytes: 64 * 1024,
} as const;

export interface RunRequest {
  code: string;
  stdin: string;
}

export interface RunOutput {
  type: 'output';
  text: string;
  truncated: boolean;
}

export type RunResult =
  | { type: 'finished'; status: 'success' | 'timeout' }
  | { type: 'finished'; status: 'error'; error: string };

export type RunEvent = { type: 'started' } | RunOutput | RunResult;

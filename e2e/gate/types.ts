import type { expect, Page } from '@playwright/test';

export interface StepContext {
  page: Page;
  expect: typeof expect;
  /** Facts earlier steps leave for later ones, such as the saved project file. */
  memory: Record<string, string>;
  /** A writable path inside this journey's output directory. */
  outputPath: (name: string) => string;
}

export interface Step {
  /** Stable forever: the ratchet file refers to it. */
  id: string;
  title: string;
  /** Set to the follow-up task id while the app cannot do this yet. */
  pending?: string;
  run: (context: StepContext) => Promise<void>;
}

export interface Journey {
  id: string;
  title: string;
  steps: Step[];
}

export type StepStatus = 'passing' | 'failed' | 'pending' | 'promotable' | 'not-run';

export interface StepResult {
  id: string;
  title: string;
  status: StepStatus;
  task?: string;
  error?: string;
  /** How long the step ran, in milliseconds. Absent for a step that was not run. */
  ms?: number;
}

export interface JourneyResult {
  title: string;
  steps: StepResult[];
}

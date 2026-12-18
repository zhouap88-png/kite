import type { AgentRuntime } from '@relay-space/core';

export interface EvalTaskMetrics {
  steps: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
}

export interface EvalTaskResult {
  id: string;
  name: string;
  category: 'security' | 'verification' | 'tool-kernel' | 'context' | 'control-loop';
  passed: boolean;
  summary: string;
  error?: string;
  metrics: EvalTaskMetrics;
}

export interface EvalTask {
  id: string;
  name: string;
  category: EvalTaskResult['category'];
  run: () => Promise<{
    passed: boolean;
    summary: string;
    steps?: number;
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
  }>;
}

export interface EvalScorecard {
  generatedAt: string;
  totalTasks: number;
  passedTasks: number;
  failedTasks: number;
  passRate: number;
  totalSteps: number;
  totalTokens: number;
  totalCostUsd: number;
  totalDurationMs: number;
  results: EvalTaskResult[];
}

export interface LiveBenchTask {
  id: string;
  name: string;
  title: string;
  prompt: string;
  setupRepo: (repoDir: string) => void;
}

export interface LiveModelEvalOptions {
  provider?: 'anthropic' | 'openai' | 'openai_compatible';
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  filterIds?: string[];
  customRuntime?: AgentRuntime;
  tasks?: LiveBenchTask[];
}

export interface LiveEvalScorecard extends EvalScorecard {
  provider: string;
  model: string;
}

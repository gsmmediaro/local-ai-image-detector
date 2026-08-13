export type AnalysisState = 'ai' | 'real' | 'uncertain' | 'error' | 'unsupported';

export interface AnalysisResult {
  state: AnalysisState;
  score?: number;
  rawProbability?: number;
  backend?: string;
  message?: string;
}

export interface Status {
  model: 'unknown' | 'loading' | 'ready' | 'missing' | 'error';
  backend: 'unknown' | 'wasm';
  offline: true;
  message?: string;
}

export type ExtensionMessage =
  | { type: 'analyze'; source: { kind: 'url'; url: string } | { kind: 'data'; dataUrl: string } }
  | { type: 'infer'; bytes: number[]; mime: string }
  | { type: 'status' }
  | { type: 'model-status'; status: Status }
  | { type: 'pause'; origin: string; paused: boolean }
  | { type: 'site-state'; origin: string };

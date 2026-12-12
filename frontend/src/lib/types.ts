export interface SystemInfo {
  os: string;
  machine: string;
  processor: string;
  python_version: string;
  logical_cores: number;
  multiprocessing_start_method: string;
}

export interface SortBenchmarkRow {
  operation: string;
  mode: "sequential" | "parallel_warm" | "parallel_cold";
  distribution: string;
  size: number;
  workers: number;
  merge_strategy: string;
  chunks_per_worker: number;
  mean_time_s: number;
  min_time_s: number;
  std_time_s: number;
  speedup: number;
  efficiency: number;
}

export interface SearchBenchmarkRow {
  operation: string;
  mode:
    | "sequential_linear"
    | "sequential_binary"
    | "parallel_cold"
    | "parallel_warm"
    | "parallel_shm";
  size: number;
  workers: number;
  mean_time_s: number;
  min_time_s: number;
  std_time_s: number;
  speedup: number;
  efficiency: number;
}

export interface OptimizationBenchmarkRow {
  experiment: "merge_strategy" | "chunk_granularity" | "distribution";
  parameter: string;
  size: number;
  workers: number;
  mean_time_s: number;
  min_time_s: number;
  std_time_s: number;
  seq_baseline_s: number;
  speedup: number;
  efficiency: number;
}

export interface BenchmarkResultsPayload {
  systemInfo: SystemInfo | null;
  sortBenchmarks: SortBenchmarkRow[];
  searchBenchmarks: SearchBenchmarkRow[];
  optimizationBenchmarks: OptimizationBenchmarkRow[];
}

export interface ChunkSlice {
  chunk_id: number;
  start: number;
  end: number;
  length: number;
  hit?: boolean;
}

export interface LiveSortResult {
  operation: "sort";
  size: number;
  workers: number;
  distribution: string;
  strategy: string;
  chunks_per_worker: number;
  pool_mode: string;
  seq_time_s: number;
  par_time_s: number;
  speedup: number;
  efficiency: number;
  correct: boolean;
  chunks: ChunkSlice[];
  input_preview: number[];
  output_preview: number[];
}

export interface LiveSearchResult {
  operation: "search";
  size: number;
  workers: number;
  target_mode: string;
  target_value: number;
  search_mode: string;
  chunks_per_worker: number;
  seq_time_s: number;
  par_time_s: number;
  binary_time_s: number;
  seq_index: number;
  par_index: number;
  binary_sorted_index: number;
  speedup: number;
  efficiency: number;
  correct: boolean;
  chunks: ChunkSlice[];
}

export type LiveExperimentResult = LiveSortResult | LiveSearchResult;

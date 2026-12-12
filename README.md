# CS-424 Topic 4: Parallel Sorting and Searching System

A complete, runnable Python project for **CS-424 (Parallel and Distributed Computing)** implementing true multi-core parallel sorting and searching using `multiprocessing` (`ProcessPoolExecutor` and `multiprocessing.shared_memory`), alongside sequential baselines, automated correctness assertions, multi-trial benchmarking, CSV exports, `matplotlib` visualizations, a structured project report, and presentation slides.

---

## Project Structure

```text
pdc_topic4/
├── src/
│   ├── __init__.py
│   ├── generator.py            # Deterministic array & target generators (random, sorted, reverse)
│   ├── sequential.py           # Sequential merge sort, linear search, and binary search baselines
│   ├── parallel_ops.py         # Parallel chunked sort (pairwise/k-way merge) & parallel/SHM search
│   └── benchmark.py            # Correctness assertions, multi-trial timing, CSV & PNG generation
├── results/
│   ├── sort_benchmarks.csv
│   ├── search_benchmarks.csv
│   ├── optimization_benchmarks.csv
│   ├── system_info.json
│   ├── sort_time_vs_size.png
│   ├── sort_speedup_vs_workers.png
│   ├── sort_efficiency_vs_workers.png
│   ├── search_comparison.png
│   └── optimization_analysis.png
├── report/
│   └── project_report.md       # Complete structured report with tables, formulas, and charts
├── slides/
│   └── presentation_outline.md # 11-slide presentation deck outline & viva Q&A guide
├── frontend/                   # Next.js 16 (App Router + Tailwind CSS) live dashboard & runner
└── README.md
```

---

## Requirements & Setup

- **Python:** 3.10+ (tested on Python 3.14.3, Windows 11)
- **Dependencies:** `matplotlib` (for generating PNG charts)

Install `matplotlib` if not already installed:

```bash
pip install matplotlib
```

Check your system CPU/Python specifications before running:

```bash
python -c "import os, platform; print(platform.platform(), '| Python:', platform.python_version(), '| Logical cores:', os.cpu_count())"
```

---

## How to Run

All commands should be run from inside the `pdc_topic4/` directory:

```bash
cd pdc_topic4
```

### 1. Run Correctness Verification Only (Fast, ~3–5 seconds)
Verifies empty arrays, single-element arrays, duplicates, negative values, prime lengths, all distributions (`random`, `sorted`, `reverse`), both merge strategies (`pairwise`, `kway`), and `SharedMemorySearchIndex` against Python's built-in `sorted()` and `list.index()`:

```bash
python -m src.benchmark --verify-only
```

### 2. Run Quick Smoke-Test Benchmark
Runs verification plus smaller dataset sizes (`20k, 50k, 100k` for sort; `100k, 250k, 500k` for search) with 2 trials:

```bash
python -m src.benchmark --quick
```

### 3. Run Full Benchmark Suite (Default)
Runs verification + full benchmarks (`50k, 100k, 250k, 500k` sort; `250k, 500k, 1M, 2M` search; `1, 2, 4, 8` workers; 3 trials) and regenerates all CSVs and PNG plots in `results/`:

```bash
python -m src.benchmark
```

### 4. Custom Configuration via CLI Flags

```bash
python -m src.benchmark --sizes 50000 100000 250000 --search-sizes 500000 1000000 --workers 1 2 4 --trials 3
```

Available flags:
- `--sizes`: Space-separated list of array sizes for sorting benchmarks.
- `--search-sizes`: Space-separated list of array sizes for searching benchmarks.
- `--workers`: Worker process counts $P$ to benchmark (default: `1 2 4 8`).
- `--trials`: Number of timed trials per configuration (default: `3`).
- `--quick`: Fast benchmark preset.
- `--verify-only`: Run correctness assertions and exit.
- `--skip-verify`: Skip verification before running benchmarks.
- `--output-dir`: Custom output directory for CSVs and PNGs (default: `results/`).

---

## Next.js Interactive Dashboard (`frontend/`)

A Next.js web dashboard is included in `pdc_topic4/frontend/` to visualize benchmark CSVs/PNGs and execute live multi-core Python sort/search experiments from your browser.

```bash
cd pdc_topic4/frontend
npm run dev
```

Then open `http://localhost:3000` in your browser:
- **Overview & Charts:** Interactive SVG charts for Sort Execution Time, Speedup, Efficiency, Search IPC vs. `SharedMemory`, and Optimization Factors.
- **Live Execution Lab:** Configure $N$, workers $P$, chunking, merge strategy (`pairwise`/`kway`), and search IPC (`shm`/`warm`/`cold`) to execute real Python `ProcessPoolExecutor` jobs live, plus a one-click `--verify-only` runner.
- **Benchmark CSV Tables & Report PNG Figures:** Inspect the full CSV tables and generated `matplotlib` figures side by side.

---

## Architecture Overview

1. **Data Decomposition (`partition_ranges` / `chunk_list`)**: Splits input arrays into balanced slices across $P \times \text{chunks\_per\_worker}$ tasks so chunk lengths differ by at most 1 element.
2. **Parallel Merge Sort (`parallel_merge_sort`)**:
   - Distributes chunks to worker processes in a `ProcessPoolExecutor` using pure-Python `sequential_merge_sort` (fair baseline).
   - Merges sorted sublists via either **pairwise binary tree reduction** (`pairwise`) or **single-process k-way heap merge** (`kway` via `heapq.merge`).
3. **Parallel Searching (`parallel_search` & `SharedMemorySearchIndex`)**:
   - Standard `parallel_search` distributes pickled chunks and reduces matches via `min(valid_indices)` (preserving lowest-index semantics).
   - `SharedMemorySearchIndex` stores `int64` data once in OS shared memory (`multiprocessing.shared_memory`) so workers scan slices directly with zero per-query array serialization.
4. **Metrics Computed**:
   - Execution Time: $T$ (mean, min, std across trials)
   - Speedup: $S = T_{\text{sequential}} / T_{\text{parallel}}$
   - Efficiency: $E = S / P$

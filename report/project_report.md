# CS-424: Parallel and Distributed Computing — Project Report
## Topic 4: Parallel Sorting and Searching System

---

## 1. Problem Identification

Sorting and searching are foundational primitives in data processing, database indexing, analytics pipelines, and scientific computing. On large datasets:

- **Sorting** requires $O(N \log N)$ comparisons and element movements. On a single CPU core, processing hundreds of thousands or millions of records leaves remaining hardware cores idle.
- **Searching** an **unsorted** collection requires $O(N)$ worst-case work (when the key is absent or near the tail). Even though sorted collections support $O(\log N)$ binary search, many streaming or ad-hoc datasets arrive unsorted where full sorting ($O(N \log N)$) is more expensive than a single parallel linear scan ($O(N / P)$).

### The Python GIL Constraint
In standard CPython, the **Global Interpreter Lock (GIL)** serializes bytecode execution across threads within a single process. Consequently, Python `threading` cannot achieve true multi-core CPU parallelism for CPU-bound sorting and searching loops. To unlock genuine multi-core execution across physical CPU cores, this project uses **process-based parallelism** via `multiprocessing` (`concurrent.futures.ProcessPoolExecutor` and `multiprocessing.shared_memory`).

### Project Objectives
1. Implement deterministic dataset and search-target generation across distributions (`random`, `sorted`, `reverse`).
2. Implement pure-Python sequential baselines (`sequential_merge_sort`, `sequential_linear_search`, `sequential_binary_search`) for fair algorithmic comparison and correctness verification.
3. Implement parallel chunked merge sort (supporting both **pairwise tree merge** and **k-way heap merge**) and parallel chunked search (supporting both **IPC pickling** and **zero-pickling OS shared memory**).
4. Quantify **Execution Time ($T$)**, **Speedup ($S = T_{\text{sequential}} / T_{\text{parallel}}$)**, and **Efficiency ($E = S / P$)** across multiple dataset sizes ($N$) and worker counts ($P$).
5. Empirically evaluate optimization bottlenecks: chunk granularity, process spawn latency, inter-process communication (IPC) serialization cost, and sequential merge bottlenecks.

---

## 2. System Design & Architecture

The system follows a **Master–Worker Data Decomposition** architecture:

```
                      +-------------------------------+
                      |   Input Array A (Length N)    |
                      +---------------+---------------+
                                      |
                         Balanced Range Partitioning
                         (k = P * chunks_per_worker)
              +-----------------------+-----------------------+
              v                       v                       v
      +---------------+       +---------------+       +---------------+
      | Worker 0      |       | Worker 1      |  ...  | Worker P-1    |
      | Sort / Search |       | Sort / Search |       | Sort / Search |
      +-------+-------+       +-------+-------+       +-------+-------+
              |                       |                       |
              +-----------------------+-----------------------+
                                      |
              +-----------------------+-----------------------+
              | (Sorting)                                     | (Searching)
              v                                               v
   Merge Stage:                                    Reduction Stage:
   - Pairwise Binary Tree Merge (parallel rounds   - Collect chunk hits
     until final local 2-way merge)                - Return min(valid_indices)
   - OR K-Way Heap Merge (heapq.merge)               or -1 if all chunks miss
```

### Decomposition Strategy
Given an array of length $N$ and $C = P \times \text{chunks\_per\_worker}$ chunks, `partition_ranges(N, C)` splits $[0, N)$ into balanced slices whose lengths differ by at most 1 element (`base, rem = divmod(N, C)`). This prevents tail skew when $N$ is not divisible by $P$.

### Design Choices
1. **Fair Baseline**: Both `sequential_merge_sort` and worker `_sort_chunk_worker` execute the exact same pure-Python top-down merge sort. Comparing parallel pure-Python merge sort against CPython's C-implemented `list.sort()` (Timsort) would conflate language-runtime differences with parallel scaling.
2. **Dual Merge Strategies**:
   - **Pairwise Tree Merge**: Merges pairs of sorted sublists across worker processes in $\lceil \log_2 C \rceil$ stages, performing only the final 2-way merge locally.
   - **K-Way Heap Merge**: Workers sort chunks in parallel, then the coordinator performs a single $O(N \log C)$ merge via `heapq.merge`.
3. **Dual Search IPC Modes**:
   - **Standard Chunked Search**: Sends `(chunk, start_offset, target)` via pickle pipes.
   - **Zero-Pickling `SharedMemorySearchIndex`**: Packs 64-bit integers once into OS shared memory (`multiprocessing.shared_memory`); workers attach by segment name and scan `[start:end]` via `memoryview`, returning only a single integer index.

---

## 3. Implementation Summary

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| Generator | [`src/generator.py`](../src/generator.py) | Deterministic `random`, `sorted`, `reverse` arrays and present/absent search targets |
| Sequential Baselines | [`src/sequential.py`](../src/sequential.py) | `sequential_merge_sort`, `merge_two_sorted`, `sequential_linear_search`, `sequential_linear_search_all`, `sequential_binary_search` |
| Parallel Operations | [`src/parallel_ops.py`](../src/parallel_ops.py) | `parallel_merge_sort` (`pairwise` / `kway`), `parallel_search`, `parallel_search_all`, `SharedMemorySearchIndex` |
| Benchmark Suite | [`src/benchmark.py`](../src/benchmark.py) | Automated `assert` verification, multi-trial timing, CSV export, and 5 `matplotlib` PNG charts |
| Web JSON Runner | [`src/web_runner.py`](../src/web_runner.py) | Safe JSON CLI wrapper invoked by Next.js API routes for live browser experiments |
| Next.js Frontend | [`frontend/`](../frontend/src/components/Dashboard.tsx) | White-theme Next.js 16 App Router dashboard with interactive SVG charts, live multi-core runner, CSV viewer, and PNG gallery |

### Windows `spawn` Safety & Resource Management
- All worker entry points (`_sort_chunk_worker`, `_merge_pair_worker`, `_search_chunk_worker`, `_search_chunk_all_worker`, `_search_shm_worker`) are defined at module top level so they are picklable under Windows `spawn`.
- Execution entry point is guarded with `if __name__ == "__main__":` in `src/benchmark.py` to prevent recursive process spawning.
- `_search_shm_worker` explicitly releases `memoryview` objects (`typed_view.release()`, `raw_view.release()`) inside a `finally` block prior to `shm.close()` to prevent `BufferError: cannot close exported pointers exist`.

---

## 4. Test Environment & Methodology

All benchmarks were recorded on the target workstation (`results/system_info.json`):

| Parameter | Measured Value |
| :--- | :--- |
| **Operating System** | Windows 11 (`Windows-11-10.0.26200-SP0`, AMD64) |
| **Processor** | `Intel64 Family 6 Model 78 Stepping 3, GenuineIntel` (4 logical processors / SMT) |
| **Python Runtime** | Python 3.14.3 |
| **Process Start Method** | `spawn` (Windows default) |
| **Trials per Config** | 3 trials (mean, min, and sample std recorded; cold spawn tests: 2 trials) |

### Performance Formulas
$$\text{Speedup: } S(P) = \frac{T_{\text{sequential}}}{T_{\text{parallel}}(P)}, \qquad \text{Efficiency: } E(P) = \frac{S(P)}{P}$$

By **Amdahl's Law**, if fraction $f$ of a program is parallelizable and $(1 - f)$ is strictly serial (process management, IPC, final merge):
$$S_{\max}(P) = \frac{1}{(1 - f) + \frac{f}{P}}$$

---

## 5. Experimental Results

### 5.1 Parallel Sorting Results (`results/sort_benchmarks.csv`)

| Dataset Size ($N$) | Mode | Workers ($P$) | Mean Time (s) | Min Time (s) | Speedup ($S$) | Efficiency ($E$) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| 50,000 | Sequential | 1 | 0.2105 | 0.1909 | 1.00x | 1.00 |
| 50,000 | Parallel Warm | 1 | 0.5257 | 0.5051 | 0.40x | 0.40 |
| 50,000 | Parallel Warm | 2 | 0.1292 | 0.1230 | 1.63x | 0.82 |
| 50,000 | Parallel Warm | 4 | 0.2052 | 0.1508 | 1.03x | 0.26 |
| 50,000 | Parallel Warm | 8 | 0.2124 | 0.1438 | 0.99x | 0.12 |
| 100,000 | Sequential | 1 | 0.5526 | 0.5451 | 1.00x | 1.00 |
| 100,000 | Parallel Warm | 1 | 0.5280 | 0.4560 | 1.05x | 1.05 |
| 100,000 | Parallel Warm | 2 | 0.2677 | 0.2523 | 2.06x | 1.03 |
| 100,000 | Parallel Warm | 4 | 0.2602 | 0.2398 | **2.12x** | 0.53 |
| 100,000 | Parallel Warm | 8 | 0.3894 | 0.2628 | 1.42x | 0.18 |
| 250,000 | Sequential | 1 | 1.7806 | 1.3666 | 1.00x | 1.00 |
| 250,000 | Parallel Warm | 1 | 1.2499 | 1.2147 | 1.42x | 1.42 |
| 250,000 | Parallel Warm | 2 | 0.6845 | 0.6429 | **2.60x** | 1.30 |
| 250,000 | Parallel Warm | 4 | 0.8091 | 0.6931 | 2.20x | 0.55 |
| 250,000 | Parallel Warm | 8 | 1.0450 | 0.8324 | 1.70x | 0.21 |
| 500,000 | Sequential | 1 | 2.9110 | 2.5350 | 1.00x | 1.00 |
| 500,000 | Parallel Warm | 1 | 2.4083 | 2.4001 | 1.21x | 1.21 |
| 500,000 | Parallel Warm | 2 | 1.7972 | 1.4290 | 1.62x | 0.81 |
| 500,000 | Parallel Warm | 4 | **1.4399** | 1.3149 | **2.02x** | 0.51 |
| 500,000 | Parallel Warm | 8 | 1.5913 | 1.2948 | 1.83x | 0.23 |
| 500,000 | Parallel Cold (w/ spawn) | 1 | 3.6522 | 3.5853 | 0.80x | 0.80 |
| 500,000 | Parallel Cold (w/ spawn) | 2 | 2.9648 | 2.9519 | 0.98x | 0.49 |
| 500,000 | Parallel Cold (w/ spawn) | 4 | 3.5931 | 3.5772 | 0.81x | 0.20 |
| 500,000 | Parallel Cold (w/ spawn) | 8 | 6.8520 | 5.8774 | 0.42x | 0.05 |

![Execution Time vs Dataset Size](../results/sort_time_vs_size.png)

![Speedup vs Worker Count](../results/sort_speedup_vs_workers.png)

![Efficiency vs Worker Count](../results/sort_efficiency_vs_workers.png)

---

### 5.2 Parallel Searching Results (`results/search_benchmarks.csv`)

Worst-case absent target scan (forcing a full traversal of all $N$ elements):

| Dataset Size ($N$) | Mode | Workers ($P$) | Mean Time (ms) | Speedup vs. Seq Linear | Efficiency ($E$) |
| ---: | :--- | ---: | ---: | ---: | ---: |
| 250,000 | Sequential Linear | 1 | 14.63 | 1.00x | 1.00 |
| 250,000 | Sequential Binary (sorted) | 1 | 0.005 | 3,006.28x | — |
| 250,000 | Parallel Warm (Pickling) | 2 | 34.56 | 0.42x | 0.21 |
| 250,000 | Parallel SharedMemory | 4 | 15.16 | 0.97x | 0.24 |
| 250,000 | Parallel Cold (w/ spawn) | 4 | 2,148.08 | 0.01x | 0.002 |
| 500,000 | Sequential Linear | 1 | 47.54 | 1.00x | 1.00 |
| 500,000 | Sequential Binary (sorted) | 1 | 0.012 | 4,040.35x | — |
| 500,000 | Parallel Warm (Pickling) | 4 | 55.99 | 0.85x | 0.21 |
| 500,000 | Parallel SharedMemory | 2 | **25.12** | **1.89x** | **0.95** |
| 500,000 | Parallel SharedMemory | 4 | 26.90 | 1.77x | 0.44 |
| 500,000 | Parallel Cold (w/ spawn) | 4 | 2,177.22 | 0.02x | 0.006 |
| 1,000,000 | Sequential Linear | 1 | 65.02 | 1.00x | 1.00 |
| 1,000,000 | Parallel Warm (Pickling) | 2 | 129.54 | 0.50x | 0.25 |
| 1,000,000 | Parallel SharedMemory | 2 | **53.38** | **1.22x** | 0.61 |
| 1,000,000 | Parallel Cold (w/ spawn) | 4 | 2,240.71 | 0.03x | 0.007 |
| 2,000,000 | Sequential Linear | 1 | 147.07 | 1.00x | 1.00 |
| 2,000,000 | Sequential Binary (sorted) | 1 | 0.006 | 26,419.27x | — |
| 2,000,000 | Parallel Warm (Pickling) | 4 | 268.44 | 0.55x | 0.14 |
| 2,000,000 | Parallel SharedMemory | 2 | **109.72** | **1.34x** | 0.67 |
| 2,000,000 | Parallel SharedMemory | 4 | 111.13 | 1.32x | 0.33 |
| 2,000,000 | Parallel Cold (w/ spawn) | 4 | 2,621.72 | 0.06x | 0.014 |

![Parallel Search Comparison](../results/search_comparison.png)

---

### 5.3 Optimization Experiments at $N = 500,000$ (`results/optimization_benchmarks.csv`)

| Experiment | Parameter | Workers ($P$) | Sequential (s) | Parallel Mean (s) | Speedup ($S$) |
| :--- | :--- | ---: | ---: | ---: | ---: |
| Merge Strategy | `pairwise` | 2 | 2.1400 | 1.4171 | 1.51x |
| Merge Strategy | `kway` | 2 | 2.1400 | 1.5309 | 1.40x |
| Merge Strategy | `pairwise` | 4 | 2.1400 | 1.2337 | 1.73x |
| Merge Strategy | `kway` | 4 | 2.1400 | 1.2202 | 1.75x |
| Merge Strategy | `pairwise` | 8 | 2.1400 | 1.3405 | 1.60x |
| Merge Strategy | `kway` | 8 | 2.1400 | **1.1672** | **1.83x** |
| Chunk Granularity | `cpw=1` | 4 | 2.1400 | 1.3004 | 1.65x |
| Chunk Granularity | `cpw=2` | 4 | 2.1400 | **1.2988** | **1.65x** |
| Chunk Granularity | `cpw=4` | 4 | 2.1400 | 1.3390 | 1.60x |
| Chunk Granularity | `cpw=8` | 4 | 2.1400 | 1.3868 | 1.54x |
| Distribution | `random` | 4 | 2.2061 | 1.2226 | **1.80x** |
| Distribution | `sorted` | 4 | 1.3437 | 0.8218 | 1.64x |
| Distribution | `reverse` | 4 | 1.4068 | 0.8383 | 1.68x |

![Optimization Analysis](../results/optimization_analysis.png)

---

## 6. Sequential vs. Parallel Performance Comparison

1. **Compute-Heavy vs. Memory-Bound Workloads**:
   - **Sorting ($O(N \log N)$)** performs enough CPU work per element that warm-pool parallel execution consistently achieves **1.62x–2.60x** speedup for $N \ge 100,000$.
   - **Searching ($O(N)$)** performs only one equality check per element. With standard chunk pickling, serialization cost outweighs compute across every tested $N$ ($S = 0.31\text{x}–0.85\text{x}$). Eliminating pickling via `SharedMemorySearchIndex` flips search into positive speedup (**1.89x** at $N=500\text{k}$, **1.34x** at $N=2\text{M}$).
2. **Physical Cores vs. Logical SMT Threads ($P=2$ vs. $P=4$) & Oversubscription ($P=8$)**:
   - On this Skylake-class processor (4 logical threads across 2 physical cores), moving from $P=1$ to $P=2$ yields the steepest jump in efficiency ($E \approx 0.81–1.03$).
   - Moving from $P=2$ to $P=4$ improves absolute sort time at $N=500\text{k}$ ($1.80\text{s} \rightarrow 1.44\text{s}$, **2.02x**) but drops efficiency to $E=0.51$ because Hyper-Threading shares execution units and doubles IPC traffic.
   - At $P=8$ (2x oversubscription), OS context switching and extra merge/IPC overhead degrade both speedup ($1.83\text{x}$) and efficiency ($0.23$).
3. **Algorithmic Paradigm vs. Parallelism**:
   - When data is already sorted, sequential binary search finishes $N=2,000,000$ in **0.006 ms** ($O(\log N)$), beating even parallel linear scan (**109.72 ms**) by four orders of magnitude. Parallel linear scan is strictly valuable for **unsorted** or streaming collections.

---

## 7. Optimization Analysis

1. **Process Creation Overhead (Cold vs. Warm Pool)**:
   - Under Windows `spawn`, initializing a `ProcessPoolExecutor(max_workers=4)` takes **~2.15 seconds** (importing Python runtime and worker modules per child). At $P=8$, cold spawn balloons to **~6.85 seconds**.
   - **Optimization**: Maintain a persistent, pre-warmed worker pool across operations (`pool` parameter) to amortize process creation to zero in steady state.
2. **Inter-Process Communication (IPC) & Serialization**:
   - Pickling a Python `list[int]` sends boxed 28-byte `PyLong` objects over pipes. At $N=2\text{M}$, pickling + unpickling consumes ~120 ms more than scanning the list sequentially!
   - **Optimization**: `SharedMemorySearchIndex` maps raw 8-byte `int64` arrays once in OS shared memory, reducing per-query IPC payload to five scalars `(shm_name, total_len, start, end, target)` and unlocking **1.89x** speedup.
3. **Chunk Sizing (`chunks_per_worker`)**:
   - Sweeping `cpw` from 1 to 8 at $N=500\text{k}, P=4$ shows `cpw=2` is marginally fastest (`1.2988s`), slightly smoothing worker variance. Beyond `cpw=2`, fine-grained chunks (`cpw=4, 8`) increase scheduling, IPC, and merge tree depth, slowing execution to `1.3868s`.
4. **Merging Bottleneck (`pairwise` vs. `kway`)**:
   - In parallel merge sort, the final 2-way merge of two $N/2$ sorted halves is inherently sequential ($O(N)$), capping speedup per Amdahl's Law.
   - `pairwise` parallelizes intermediate merge levels cleanly up to $P=4$, whereas at $P=8$, `kway` (`heapq.merge`, `1.1672s`) outperforms `pairwise` (`1.3405s`) by avoiding 3 rounds of re-pickling large intermediate lists across 8 processes.

---

## 8. Correctness Verification

Running `python -m src.benchmark --verify-only` executes automated assertions against Python's built-in `sorted()` and `list.index()` across:
- **Edge cases**: empty array `[]`, single element `[42]`, 2-element sorted/unsorted, all duplicates, negative values, prime-length arrays (`1009`), and heavy duplicates.
- **Distributions**: `random`, `sorted`, `reverse`.
- **Invariants**: non-mutation of input arrays, deterministic lowest-index semantics in `parallel_search` and `SharedMemorySearchIndex`, full index list parity in `parallel_search_all`, and both `pairwise` and `kway` merge strategies across `P in {1, 2, 4}` and `chunks_per_worker in {1, 3}`.

---

## 9. Conclusion

This project demonstrates genuine multi-core parallel sorting and searching in Python, achieving up to **2.60x** speedup on merge sort ($N=250\text{k}, P=2$) and **2.02x** at $N=500\text{k}, P=4$, while proving how Windows `spawn` latency (~2.1s) and `pickle` serialization bound naive parallel search. By introducing persistent worker pools, tuned chunk granularity (`cpw=1..2`), and zero-pickling `SharedMemorySearchIndex` (**1.89x** search speedup at $N=500\text{k}$), the system turns theoretical data decomposition into measurable wall-clock performance.

### Future Work
- **Native / Vectorized Kernels**: Replace pure-Python chunk operations with Cython, Numba, or NumPy `ndarray` buffers inside `SharedMemory` to cut per-element overhead further.
- **Distributed Execution**: Extend the Master–Worker decomposition across network nodes using `mpi4py` or `dask` to study network bandwidth vs. compute scaling beyond single-node shared memory.
- **Parallel Sample Sort / Merge-Path**: Replace the sequential final $O(N)$ merge with parallel *Merge-Path* binary-search partitioning so even the final merge phase scales across $P$ cores.

# CS-424 Presentation & Viva Outline
## Topic 4: Parallel Sorting and Searching System

**Suggested Duration:** 10–12 minutes + 5 minutes Viva Q&A  
**Total Slides:** 11

---

### Slide 1 — Title Slide
- **Title:** Parallel Sorting and Searching System
- **Subtitle:** CS-424: Parallel and Distributed Computing (Topic 4)
- **Key Points:**
  - Data decomposition across multi-core worker processes
  - Quantitative evaluation: Execution Time ($T$), Speedup ($S$), Efficiency ($E$)
  - Bottleneck analysis: spawn, IPC serialization, chunking, and merging
- **Speaker Notes:** Introduce the problem domain—why single-core sorting and searching bottleneck at scale and how our system uses true multi-process parallelism to bypass Python's GIL.

---

### Slide 2 — Problem Identification & Motivation
- **Core Bottlenecks:**
  - Sorting: $O(N \log N)$ CPU-bound work leaves extra cores idle.
  - Unsorted Search: $O(N)$ linear scan grows linearly with dataset size.
  - Python GIL: `threading` serializes CPU-bound Python bytecode; `multiprocessing` is required for true multi-core parallelism.
- **Speaker Notes:** Emphasize why `ProcessPoolExecutor` is used instead of `ThreadPoolExecutor`: CPU-bound Python code cannot scale across cores with threads due to the GIL.

---

### Slide 3 — System Architecture & Data Decomposition
- **Visual:** Architecture diagram from `report/project_report.md` (Master -> Balanced Partitioning -> Workers -> Merge/Reduce).
- **Key Points:**
  - Balanced slicing (`divmod(N, C)`) avoids load imbalance on non-divisible sizes.
  - **Parallel Merge Sort:** Local chunk sort + `pairwise` tree merge OR `kway` (`heapq.merge`).
  - **Parallel Search:** Chunked scan returning `min(valid_indices)` (or `-1`) for deterministic duplicate handling.
- **Speaker Notes:** Explain how `partition_ranges` guarantees chunk sizes differ by at most 1 element, and why returning `min(valid_indices)` preserves exact `list.index()` semantics.

---

### Slide 4 — Implementation & Verification Highlights
- **Module Overview:**
  - `generator.py` (deterministic random/sorted/reverse arrays & targets)
  - `sequential.py` (pure-Python merge sort, linear search, binary search baselines)
  - `parallel_ops.py` (`ProcessPoolExecutor`, Windows `spawn`-safe workers, `SharedMemorySearchIndex`)
  - `benchmark.py` (automated `assert` suite + multi-trial timing + CSV + PNG plots)
  - `web_runner.py` + `frontend/` (Next.js 16 white-theme interactive dashboard & live multi-core execution lab)
- **Verification:** Empty, single-element, duplicates, negatives, prime lengths (`1009`), `random`/`sorted`/`reverse` all pass 100% of assertions against built-in `sorted()` and `list.index()`.
- **Speaker Notes:** Highlight Windows `spawn` compatibility (`if __name__ == "__main__":`, top-level worker functions) and explicit `memoryview.release()` cleanup for shared memory.

---

### Slide 5 — Experimental Setup & Metrics
- **Testbed (`results/system_info.json`):**
  - Windows 11 (AMD64), Intel64 Family 6 Model 78 Stepping 3 (4 logical cores / 2 physical cores w/ SMT), Python 3.14.3.
- **Formulas:**
  - $S = T_{\text{sequential}} / T_{\text{parallel}}$
  - $E = S / P$
  - Amdahl's Law: $S_{\max} = \frac{1}{(1 - f) + f / P}$
- **Speaker Notes:** Explain why pure-Python merge sort is used on both sequential and worker paths—to measure true parallel scaling fairly rather than comparing Python against C Timsort.

---

### Slide 6 — Parallel Sorting: Execution Time & Scaling
- **Visual:** `results/sort_time_vs_size.png`
- **Key Numbers:**
  - $N=100\text{k}$: $0.553\text{s} \rightarrow 0.260\text{s}$ at $P=4$ (**2.12x**)
  - $N=250\text{k}$: $1.781\text{s} \rightarrow 0.685\text{s}$ at $P=2$ (**2.60x**)
  - $N=500\text{k}$: $2.911\text{s} \rightarrow 1.440\text{s}$ at $P=4$ (**2.02x**)
- **Speaker Notes:** Point out that as $N$ grows, $O(N \log N)$ compute dominates fixed IPC overhead, making parallel speedup clear and consistent.

---

### Slide 7 — Speedup, Efficiency & Oversubscription
- **Visual:** `results/sort_speedup_vs_workers.png` and `results/sort_efficiency_vs_workers.png`
- **Key Insights:**
  - Steepest gain at $P=2$ (matches 2 physical cores; $E \approx 0.81–1.03$).
  - Diminishing returns at $P=4$ ($E \approx 0.51–0.55$) due to Hyper-Threading sharing execution units + final $O(N)$ merge bottleneck.
  - Degradation at $P=8$ ($S=1.83\text{x}, E=0.23$ at $N=500\text{k}$) due to oversubscription and context switching.
  - Cold-pool spawn gap: ~2.1–2.9s Windows process startup kills speedup if pools are not reused.
- **Speaker Notes:** Walk through the gap between the Ideal Linear ($S=P$) dashed line and actual curves—connecting directly to Amdahl's Law.

---

### Slide 8 — Parallel Searching: IPC Bottleneck & SharedMemory Fix
- **Visual:** `results/search_comparison.png`
- **Key Numbers (Worst-Case Absent Target):**
  - Cold Spawn ($P=4$): ~2,148–2,622 ms ($S=0.01\text{x}–0.06\text{x}$).
  - Warm Pool + Pickling ($P=4, N=2\text{M}$): 268.4 ms vs 147.1 ms sequential ($S=0.55\text{x}$) — pickling is slower than scanning!
  - **SharedMemory (`P=2`):** 25.1 ms vs 47.5 ms at $N=500\text{k}$ (**1.89x**); 109.7 ms vs 147.1 ms at $N=2\text{M}$ (**1.34x**).
  - **Sorted Binary Search:** 0.006 ms at $N=2\text{M}$ ($O(\log N)$ beats $O(N/P)$ when pre-sorted).
- **Speaker Notes:** This is a standout engineering finding: naive parallel search in Python *loses* to sequential due to `pickle`, and `SharedMemory` solves the IPC bottleneck!

---

### Slide 9 — Optimization Factors Deep Dive
- **Visual:** `results/optimization_analysis.png`
- **4 Factors Analyzed ($N=500\text{k}$):**
  1. **Merge Strategy:** `pairwise` vs `kway` (`heapq.merge`) — comparable at $P=4$ (`1.23s` vs `1.22s`), while `kway` wins at $P=8$ (`1.17s` vs `1.34s`) by avoiding repeated IPC merge passes.
  2. **Chunk Granularity:** `cpw=2` is optimal (`1.2988s`, `1.65x`); `cpw=4, 8` adds scheduling/merge overhead (`1.3868s`).
  3. **Pool Reuse:** Eliminates ~2.15s Windows spawn cost.
  4. **Zero-Copy SharedMemory:** Eliminates $O(N)$ object serialization.
- **Speaker Notes:** Emphasize that parallel performance isn't just "add more workers"—balancing granularity, memory sharing, and merge topology matters just as much.

---

### Slide 10 — Conclusion & Future Work
- **Summary:**
  - True multi-core parallelism achieved (**2.60x** max sort speedup, **1.89x** search speedup with `SharedMemory`).
  - Complete reproducible CLI pipeline with automated correctness verification, CSV telemetry, and plots.
- **Future Work:** Parallel Merge-Path for the final merge step, Cython/NumPy compute kernels, and distributed multi-node execution via MPI/Dask.

---

### Slide 11 — Anticipated Viva Q&A Prep
1. **Why did you use `ProcessPoolExecutor` instead of `threading`?**
   - CPython's GIL prevents threads from running Python bytecode concurrently across cores; processes each have their own interpreter and GIL.
2. **Why did `P=2` sometimes achieve higher efficiency than `P=4`?**
   - Our test CPU (`Model 78`) has 2 physical cores and 4 logical SMT threads. Two workers utilize both physical cores without Hyper-Threading contention or extra IPC rounds.
3. **Why is naive parallel search slower than sequential search?**
   - Linear search does minimal work per item ($O(N)$), so serializing/pickling millions of Python `int` objects over pipes costs more than scanning them sequentially—proven by our `SharedMemory` fix achieving **1.89x**.
4. **What limits parallel merge sort from reaching 4x speedup on 4 logical cores?**
   - Amdahl's Law: IPC serialization + the final $O(N)$ 2-way merge run serially on the coordinator, plus SMT resource sharing.
5. **When should binary search be used instead of parallel linear search?**
   - Whenever the dataset is already sorted or queried repeatedly enough to amortize an initial sort ($O(\log N) \approx 0.006\text{ ms}$ vs $O(N/P) \approx 110\text{ ms}$).

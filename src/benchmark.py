"""Verification, benchmarking, CSV export, and chart generation for CS-424 Topic 4.

Run from ``pdc_topic4/`` as:
    python -m src.benchmark --quick
    python -m src.benchmark
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import platform
import statistics
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Callable

# Allow running directly as `python src/benchmark.py` as well as `python -m src.benchmark`
if __package__ is None or __package__ == "":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import matplotlib
matplotlib.use("Agg")  # Non-interactive backend safe for headless/CLI execution
import matplotlib.pyplot as plt

from src.generator import generate_array, generate_search_targets
from src.parallel_ops import (
    SharedMemorySearchIndex,
    parallel_merge_sort,
    parallel_search,
    parallel_search_all,
)
from src.sequential import (
    sequential_binary_search,
    sequential_linear_search,
    sequential_linear_search_all,
    sequential_merge_sort,
)


# ---------------------------------------------------------------------------
# Correctness Verification Suite
# ---------------------------------------------------------------------------

def run_verification_suite() -> None:
    """Assert exact correctness across edge cases, distributions, and worker counts."""
    print("[1/4] Running correctness verification suite...")

    edge_cases: list[tuple[str, list[int]]] = [
        ("empty", []),
        ("single", [42]),
        ("two_unsorted", [9, 1]),
        ("two_sorted", [1, 9]),
        ("all_duplicates", [7, 7, 7, 7, 7, 7]),
        ("negatives_and_zero", [-5, 0, -1, 3, -5, 2, 0, -10]),
        ("odd_prime_length_random", generate_array(1009, "random", seed=123)),
        ("sorted_2000", generate_array(2000, "sorted", seed=123)),
        ("reverse_2000", generate_array(2000, "reverse", seed=123)),
        ("heavy_duplicates", generate_array(1500, "random", seed=99, value_max=25)),
    ]

    # Reuse one pool per worker count during verification to avoid hundreds of
    # Windows process spawns, plus verify cold-pool invocation on a sample case.
    pools = {w: ProcessPoolExecutor(max_workers=w) for w in (1, 2, 4)}
    try:
        for name, data in edge_cases:
            snapshot = data[:]
            expected_sorted = sorted(data)

            seq_sorted = sequential_merge_sort(data)
            assert seq_sorted == expected_sorted, f"Sequential sort failed on {name}"
            assert data == snapshot, f"Sequential sort mutated input on {name}"

            for workers, pool in pools.items():
                for strategy in ("pairwise", "kway"):
                    for cpw in (1, 3):
                        par_sorted = parallel_merge_sort(
                            data,
                            num_workers=workers,
                            merge_strategy=strategy,
                            chunks_per_worker=cpw,
                            pool=pool,
                        )
                        assert par_sorted == expected_sorted, (
                            f"Parallel sort failed on {name} "
                            f"(P={workers}, strategy={strategy}, cpw={cpw})"
                        )
                        assert data == snapshot, f"Parallel sort mutated input on {name}"

            # Search assertions
            targets = generate_search_targets(data, seed=7)
            if data:
                targets["duplicate_probe"] = data[len(data) // 3]

            with SharedMemorySearchIndex(data) as shm_index:
                for label, target in targets.items():
                    expected_idx = sequential_linear_search(data, target)
                    expected_all = sequential_linear_search_all(data, target)

                    # Cross-check sequential linear search against Python's list.index
                    if target in data:
                        assert expected_idx == data.index(target)
                    else:
                        assert expected_idx == -1

                    for workers, pool in pools.items():
                        par_idx = parallel_search(data, target, num_workers=workers, pool=pool)
                        assert par_idx == expected_idx, (
                            f"parallel_search mismatch on {name} ({label}={target}, P={workers}): "
                            f"got {par_idx}, expected {expected_idx}"
                        )

                        par_all = parallel_search_all(
                            data, target, num_workers=workers, chunks_per_worker=2, pool=pool
                        )
                        assert par_all == expected_all, (
                            f"parallel_search_all mismatch on {name} ({label}={target}, P={workers})"
                        )

                        shm_idx = shm_index.search(target, num_workers=workers, pool=pool)
                        assert shm_idx == expected_idx, (
                            f"SharedMemorySearchIndex mismatch on {name} ({label}={target}, P={workers}): "
                            f"got {shm_idx}, expected {expected_idx}"
                        )

                    # Binary search on sorted copy
                    bin_idx = sequential_binary_search(expected_sorted, target)
                    if target in expected_sorted:
                        assert bin_idx == expected_sorted.index(target)
                    else:
                        assert bin_idx == -1

        # Explicit cold-pool (pool=None) smoke check
        cold_sample = generate_array(300, "random", seed=314)
        assert parallel_merge_sort(cold_sample, num_workers=2) == sorted(cold_sample)
        assert parallel_search(cold_sample, cold_sample[150], num_workers=2) == cold_sample.index(cold_sample[150])
        assert parallel_search(cold_sample, max(cold_sample) + 1, num_workers=2) == -1
    finally:
        for pool in pools.values():
            pool.shutdown()

    print("      All correctness assertions PASSED (sort, search, edge cases, shared memory).")


# ---------------------------------------------------------------------------
# Timing Utilities
# ---------------------------------------------------------------------------

def time_callable(fn: Callable[[], object], trials: int) -> tuple[float, float, float]:
    """Run ``fn`` for ``trials`` iterations and return ``(mean_s, min_s, std_s)``."""
    samples: list[float] = []
    for _ in range(trials):
        t0 = time.perf_counter()
        fn()
        t1 = time.perf_counter()
        samples.append(t1 - t0)

    mean_s = statistics.mean(samples)
    min_s = min(samples)
    std_s = statistics.stdev(samples) if len(samples) > 1 else 0.0
    return mean_s, min_s, std_s


def safe_speedup(t_seq: float, t_par: float) -> float:
    return t_seq / t_par if t_par > 0 else 0.0


# ---------------------------------------------------------------------------
# Benchmark Runners
# ---------------------------------------------------------------------------

def benchmark_sorting(
    sizes: list[int],
    worker_counts: list[int],
    trials: int,
) -> list[dict]:
    """Benchmark sequential vs cold & warm parallel merge sort across sizes and P."""
    print("[2/4] Benchmarking sorting (sequential vs cold/warm parallel)...")
    rows: list[dict] = []

    for size in sizes:
        data = generate_array(size, distribution="random", seed=42 + size)
        seq_mean, seq_min, seq_std = time_callable(
            lambda d=data: sequential_merge_sort(d), trials
        )
        print(f"  Size={size:>8,d} | Sequential: {seq_mean:.4f}s (min {seq_min:.4f}s)")

        rows.append(
            {
                "operation": "sort",
                "mode": "sequential",
                "distribution": "random",
                "size": size,
                "workers": 1,
                "merge_strategy": "none",
                "chunks_per_worker": 1,
                "mean_time_s": round(seq_mean, 6),
                "min_time_s": round(seq_min, 6),
                "std_time_s": round(seq_std, 6),
                "speedup": 1.0,
                "efficiency": 1.0,
            }
        )

        max_size = max(sizes)
        for p in worker_counts:
            # Measure cold pool (including Windows spawn cost) at max_size to quantify
            # process creation overhead without repeating spawns for every small size.
            if size == max_size:
                cold_trials = min(trials, 2)
                cold_mean, cold_min, cold_std = time_callable(
                    lambda d=data, w=p: parallel_merge_sort(
                        d, num_workers=w, merge_strategy="pairwise"
                    ),
                    cold_trials,
                )
                cold_s = safe_speedup(seq_mean, cold_mean)
                cold_e = cold_s / p
                rows.append(
                    {
                        "operation": "sort",
                        "mode": "parallel_cold",
                        "distribution": "random",
                        "size": size,
                        "workers": p,
                        "merge_strategy": "pairwise",
                        "chunks_per_worker": 1,
                        "mean_time_s": round(cold_mean, 6),
                        "min_time_s": round(cold_min, 6),
                        "std_time_s": round(cold_std, 6),
                        "speedup": round(cold_s, 4),
                        "efficiency": round(cold_e, 4),
                    }
                )

            # Warm pool (amortized process creation, measures compute + IPC + merge)
            with ProcessPoolExecutor(max_workers=p) as pool:
                # Warm up worker processes so spawn latency isn't folded into trial 1
                list(pool.map(len, [[]] * p))
                warm_mean, warm_min, warm_std = time_callable(
                    lambda d=data, w=p, ex=pool: parallel_merge_sort(
                        d, num_workers=w, merge_strategy="pairwise", pool=ex
                    ),
                    trials,
                )
            warm_s = safe_speedup(seq_mean, warm_mean)
            warm_e = warm_s / p

            rows.append(
                {
                    "operation": "sort",
                    "mode": "parallel_warm",
                    "distribution": "random",
                    "size": size,
                    "workers": p,
                    "merge_strategy": "pairwise",
                    "chunks_per_worker": 1,
                    "mean_time_s": round(warm_mean, 6),
                    "min_time_s": round(warm_min, 6),
                    "std_time_s": round(warm_std, 6),
                    "speedup": round(warm_s, 4),
                    "efficiency": round(warm_e, 4),
                }
            )

            if size == max_size:
                print(
                    f"    P={p:<2d} | Cold: {cold_mean:.4f}s (S={cold_s:.2f}x, E={cold_e:.2f}) "
                    f"| Warm: {warm_mean:.4f}s (S={warm_s:.2f}x, E={warm_e:.2f})"
                )
            else:
                print(f"    P={p:<2d} | Warm: {warm_mean:.4f}s (S={warm_s:.2f}x, E={warm_e:.2f})")

    return rows


def benchmark_searching(
    sizes: list[int],
    worker_counts: list[int],
    trials: int,
) -> list[dict]:
    """Benchmark sequential linear/binary vs cold, warm, and SharedMemory parallel search.

    Uses a worst-case absent target so the full array is scanned deterministically.
    """
    print("[3/4] Benchmarking searching (worst-case absent target scan)...")
    rows: list[dict] = []

    for size in sizes:
        data = generate_array(size, distribution="random", seed=100 + size)
        sorted_data = sorted(data)
        target = max(data) + 1  # Worst-case full scan

        seq_mean, seq_min, seq_std = time_callable(
            lambda d=data, t=target: sequential_linear_search(d, t), trials
        )
        bin_mean, bin_min, bin_std = time_callable(
            lambda d=sorted_data, t=target: sequential_binary_search(d, t), trials
        )

        print(
            f"  Size={size:>8,d} | Seq Linear: {seq_mean*1000:.2f}ms "
            f"| Seq Binary (sorted): {bin_mean*1000:.4f}ms"
        )

        rows.append(
            {
                "operation": "search",
                "mode": "sequential_linear",
                "size": size,
                "workers": 1,
                "mean_time_s": round(seq_mean, 6),
                "min_time_s": round(seq_min, 6),
                "std_time_s": round(seq_std, 6),
                "speedup": 1.0,
                "efficiency": 1.0,
            }
        )
        rows.append(
            {
                "operation": "search",
                "mode": "sequential_binary",
                "size": size,
                "workers": 1,
                "mean_time_s": round(bin_mean, 6),
                "min_time_s": round(bin_min, 6),
                "std_time_s": round(bin_std, 6),
                "speedup": round(safe_speedup(seq_mean, bin_mean), 4),
                "efficiency": round(safe_speedup(seq_mean, bin_mean), 4),
            }
        )

        best_p = min(os.cpu_count() or 4, max(worker_counts))
        with SharedMemorySearchIndex(data) as shm_idx:
            for p in worker_counts:
                if p == best_p:
                    cold_mean, cold_min, cold_std = time_callable(
                        lambda d=data, t=target, w=p: parallel_search(d, t, num_workers=w),
                        min(trials, 2),
                    )
                    cold_s = safe_speedup(seq_mean, cold_mean)
                    rows.append(
                        {
                            "operation": "search",
                            "mode": "parallel_cold",
                            "size": size,
                            "workers": p,
                            "mean_time_s": round(cold_mean, 6),
                            "min_time_s": round(cold_min, 6),
                            "std_time_s": round(cold_std, 6),
                            "speedup": round(cold_s, 4),
                            "efficiency": round(cold_s / p, 4),
                        }
                    )

                with ProcessPoolExecutor(max_workers=p) as pool:
                    list(pool.map(len, [[]] * p))
                    warm_mean, warm_min, warm_std = time_callable(
                        lambda d=data, t=target, w=p, ex=pool: parallel_search(
                            d, t, num_workers=w, pool=ex
                        ),
                        trials,
                    )
                    shm_mean, shm_min, shm_std = time_callable(
                        lambda idx=shm_idx, t=target, w=p, ex=pool: idx.search(
                            t, num_workers=w, pool=ex
                        ),
                        trials,
                    )

                warm_s = safe_speedup(seq_mean, warm_mean)
                shm_s = safe_speedup(seq_mean, shm_mean)

                for mode, m_t, mn_t, st_t, sp in (
                    ("parallel_warm", warm_mean, warm_min, warm_std, warm_s),
                    ("parallel_shm", shm_mean, shm_min, shm_std, shm_s),
                ):
                    rows.append(
                        {
                            "operation": "search",
                            "mode": mode,
                            "size": size,
                            "workers": p,
                            "mean_time_s": round(m_t, 6),
                            "min_time_s": round(mn_t, 6),
                            "std_time_s": round(st_t, 6),
                            "speedup": round(sp, 4),
                            "efficiency": round(sp / p, 4),
                        }
                    )

                cold_note = f"Cold: {cold_mean*1000:.2f}ms (S={cold_s:.2f}x) | " if p == best_p else ""
                print(
                    f"    P={p:<2d} | {cold_note}"
                    f"Warm: {warm_mean*1000:.2f}ms (S={warm_s:.2f}x) "
                    f"| SHM: {shm_mean*1000:.2f}ms (S={shm_s:.2f}x)"
                )

    return rows


def benchmark_optimizations(
    target_size: int,
    worker_counts: list[int],
    trials: int,
) -> list[dict]:
    """Measure merge strategy, chunk granularity, and input distribution factors."""
    print(f"[4/4] Benchmarking optimization factors at N={target_size:,d}...")
    rows: list[dict] = []
    data = generate_array(target_size, distribution="random", seed=777)
    seq_mean, _, _ = time_callable(lambda: sequential_merge_sort(data), trials)
    optimal_p = min(os.cpu_count() or 4, max(worker_counts))

    # Factor 1: Merge Strategy (pairwise vs k-way heapq.merge) across workers
    for p in worker_counts:
        with ProcessPoolExecutor(max_workers=p) as pool:
            list(pool.map(len, [[]] * p))
            for strategy in ("pairwise", "kway"):
                m_t, mn_t, st_t = time_callable(
                    lambda s=strategy, w=p, ex=pool: parallel_merge_sort(
                        data, num_workers=w, merge_strategy=s, pool=ex
                    ),
                    trials,
                )
                sp = safe_speedup(seq_mean, m_t)
                rows.append(
                    {
                        "experiment": "merge_strategy",
                        "parameter": strategy,
                        "size": target_size,
                        "workers": p,
                        "mean_time_s": round(m_t, 6),
                        "min_time_s": round(mn_t, 6),
                        "std_time_s": round(st_t, 6),
                        "seq_baseline_s": round(seq_mean, 6),
                        "speedup": round(sp, 4),
                        "efficiency": round(sp / p, 4),
                    }
                )

    # Factor 2: Chunk Granularity (chunks_per_worker = 1, 2, 4, 8)
    with ProcessPoolExecutor(max_workers=optimal_p) as pool:
        list(pool.map(len, [[]] * optimal_p))
        for cpw in (1, 2, 4, 8):
            m_t, mn_t, st_t = time_callable(
                lambda c=cpw, ex=pool: parallel_merge_sort(
                    data,
                    num_workers=optimal_p,
                    merge_strategy="pairwise",
                    chunks_per_worker=c,
                    pool=ex,
                ),
                trials,
            )
            sp = safe_speedup(seq_mean, m_t)
            rows.append(
                {
                    "experiment": "chunk_granularity",
                    "parameter": f"cpw={cpw}",
                    "size": target_size,
                    "workers": optimal_p,
                    "mean_time_s": round(m_t, 6),
                    "min_time_s": round(mn_t, 6),
                    "std_time_s": round(st_t, 6),
                    "seq_baseline_s": round(seq_mean, 6),
                    "speedup": round(sp, 4),
                    "efficiency": round(sp / optimal_p, 4),
                }
            )

    # Factor 3: Input Distribution (random, sorted, reverse)
    with ProcessPoolExecutor(max_workers=optimal_p) as pool:
        list(pool.map(len, [[]] * optimal_p))
        for dist in ("random", "sorted", "reverse"):
            dist_data = generate_array(target_size, distribution=dist, seed=555)
            d_seq, _, _ = time_callable(lambda d=dist_data: sequential_merge_sort(d), trials)
            d_par, mn_t, st_t = time_callable(
                lambda d=dist_data, ex=pool: parallel_merge_sort(
                    d, num_workers=optimal_p, merge_strategy="pairwise", pool=ex
                ),
                trials,
            )
            sp = safe_speedup(d_seq, d_par)
            rows.append(
                {
                    "experiment": "distribution",
                    "parameter": dist,
                    "size": target_size,
                    "workers": optimal_p,
                    "mean_time_s": round(d_par, 6),
                    "min_time_s": round(mn_t, 6),
                    "std_time_s": round(st_t, 6),
                    "seq_baseline_s": round(d_seq, 6),
                    "speedup": round(sp, 4),
                    "efficiency": round(sp / optimal_p, 4),
                }
            )

    return rows


# ---------------------------------------------------------------------------
# CSV & Visualization Exports
# ---------------------------------------------------------------------------

def write_csv(path: Path, rows: list[dict]) -> None:
    if not rows:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def generate_charts(
    output_dir: Path,
    sort_rows: list[dict],
    search_rows: list[dict],
    opt_rows: list[dict],
) -> None:
    """Create publication-quality PNG plots in ``output_dir``."""
    plt.rcParams.update(
        {
            "figure.dpi": 150,
            "axes.grid": True,
            "grid.alpha": 0.3,
            "axes.spines.top": False,
            "axes.spines.right": False,
            "font.size": 10,
        }
    )

    sizes = sorted({r["size"] for r in sort_rows})
    workers = sorted({r["workers"] for r in sort_rows if r["mode"] != "sequential"})

    # 1. Execution Time vs Dataset Size (Sorting)
    fig, ax = plt.subplots(figsize=(8, 5))
    seq_times = [
        next(r["mean_time_s"] for r in sort_rows if r["size"] == s and r["mode"] == "sequential")
        for s in sizes
    ]
    ax.plot(sizes, seq_times, marker="o", linewidth=2.4, color="#1f2937", label="Sequential Merge Sort")

    palette = ["#2563eb", "#059669", "#d97706", "#dc2626", "#7c3aed"]
    for idx, p in enumerate(workers):
        warm_times = [
            next(
                r["mean_time_s"]
                for r in sort_rows
                if r["size"] == s and r["mode"] == "parallel_warm" and r["workers"] == p
            )
            for s in sizes
        ]
        ax.plot(
            sizes,
            warm_times,
            marker="s",
            linewidth=2.0,
            color=palette[idx % len(palette)],
            label=f"Parallel Warm (P={p})",
        )

    ax.set_title("Parallel Merge Sort: Execution Time vs. Dataset Size")
    ax.set_xlabel("Dataset Size (N elements)")
    ax.set_ylabel("Mean Execution Time (seconds)")
    ax.legend()
    fig.tight_layout()
    fig.savefig(output_dir / "sort_time_vs_size.png")
    plt.close(fig)

    # 2. Speedup vs Worker Count (Sorting)
    fig, ax = plt.subplots(figsize=(8, 5))
    for idx, s in enumerate(sizes):
        speedups = [
            next(
                r["speedup"]
                for r in sort_rows
                if r["size"] == s and r["mode"] == "parallel_warm" and r["workers"] == p
            )
            for p in workers
        ]
        ax.plot(
            workers,
            speedups,
            marker="o",
            linewidth=2.0,
            color=palette[idx % len(palette)],
            label=f"Warm Pool (N={s:,})",
        )

    max_size = max(sizes)
    cold_speedups = [
        next(
            r["speedup"]
            for r in sort_rows
            if r["size"] == max_size and r["mode"] == "parallel_cold" and r["workers"] == p
        )
        for p in workers
    ]
    ax.plot(
        workers,
        cold_speedups,
        marker="^",
        linestyle="-.",
        linewidth=1.8,
        color="#6b7280",
        label=f"Cold Pool w/ Spawn (N={max_size:,})",
    )
    ax.plot(workers, workers, linestyle="--", color="#9ca3af", label="Ideal Linear Speedup (S = P)")

    ax.set_title("Parallel Merge Sort: Speedup vs. Worker Count")
    ax.set_xlabel("Number of Worker Processes (P)")
    ax.set_ylabel("Speedup (S = T_seq / T_par)")
    ax.set_xticks(workers)
    ax.legend()
    fig.tight_layout()
    fig.savefig(output_dir / "sort_speedup_vs_workers.png")
    plt.close(fig)

    # 3. Efficiency vs Worker Count (Sorting)
    fig, ax = plt.subplots(figsize=(8, 5))
    for idx, s in enumerate(sizes):
        effs = [
            next(
                r["efficiency"]
                for r in sort_rows
                if r["size"] == s and r["mode"] == "parallel_warm" and r["workers"] == p
            )
            for p in workers
        ]
        ax.plot(
            workers,
            effs,
            marker="o",
            linewidth=2.0,
            color=palette[idx % len(palette)],
            label=f"Warm Pool (N={s:,})",
        )
    ax.axhline(1.0, linestyle="--", color="#9ca3af", label="Ideal Efficiency (E = 1.0)")
    ax.set_title("Parallel Merge Sort: Efficiency vs. Worker Count")
    ax.set_xlabel("Number of Worker Processes (P)")
    ax.set_ylabel("Efficiency (E = S / P)")
    ax.set_xticks(workers)
    ax.set_ylim(bottom=0)
    ax.legend()
    fig.tight_layout()
    fig.savefig(output_dir / "sort_efficiency_vs_workers.png")
    plt.close(fig)

    # 4. Parallel Search: Two-panel IPC & Spawn Overhead Comparison
    fig, (ax_full, ax_zoom) = plt.subplots(1, 2, figsize=(12.5, 4.8))
    search_sizes = sorted({r["size"] for r in search_rows})
    best_p = min(os.cpu_count() or 4, max(workers))
    phys_p = 2 if 2 in workers else best_p

    full_modes = [
        ("sequential_linear", 1, "Sequential Linear", "#1f2937", "o"),
        ("parallel_cold", best_p, f"Parallel Cold Pool (P={best_p})", "#dc2626", "^"),
        ("parallel_warm", best_p, f"Parallel Warm Pool (P={best_p})", "#d97706", "s"),
        ("parallel_shm", best_p, f"Parallel SharedMemory (P={best_p})", "#059669", "D"),
    ]
    for mode, w, label, color, marker in full_modes:
        times_ms = [
            next(
                r["mean_time_s"] * 1000.0
                for r in search_rows
                if r["size"] == s and r["mode"] == mode and r["workers"] == w
            )
            for s in search_sizes
        ]
        ax_full.plot(search_sizes, times_ms, marker=marker, linewidth=2.0, color=color, label=label)

    ax_full.set_title("Search Time: Full View (w/ Cold Spawn)")
    ax_full.set_xlabel("Dataset Size (N elements)")
    ax_full.set_ylabel("Mean Execution Time (ms)")
    ax_full.legend(fontsize=8.5)

    zoom_modes = [
        ("sequential_linear", 1, "Sequential Linear", "#1f2937", "o"),
        ("parallel_warm", best_p, f"Warm Pool + Pickling (P={best_p})", "#d97706", "s"),
        ("parallel_shm", phys_p, f"SharedMemory (P={phys_p})", "#2563eb", "^"),
        ("parallel_shm", best_p, f"SharedMemory (P={best_p})", "#059669", "D"),
    ]
    for mode, w, label, color, marker in zoom_modes:
        times_ms = [
            next(
                r["mean_time_s"] * 1000.0
                for r in search_rows
                if r["size"] == s and r["mode"] == mode and r["workers"] == w
            )
            for s in search_sizes
        ]
        ax_zoom.plot(search_sizes, times_ms, marker=marker, linewidth=2.0, color=color, label=label)

    ax_zoom.set_title("Search Time: Steady-State (No Cold Spawn)")
    ax_zoom.set_xlabel("Dataset Size (N elements)")
    ax_zoom.set_ylabel("Mean Execution Time (ms)")
    ax_zoom.legend(fontsize=8.5)

    fig.tight_layout()
    fig.savefig(output_dir / "search_comparison.png")
    plt.close(fig)

    # 5. Optimization Factors: Merge Strategy & Chunk Granularity
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12, 4.8))

    merge_rows = [r for r in opt_rows if r["experiment"] == "merge_strategy"]
    if merge_rows:
        opt_workers = sorted({r["workers"] for r in merge_rows})
        pair_t = [
            next(r["mean_time_s"] for r in merge_rows if r["workers"] == p and r["parameter"] == "pairwise")
            for p in opt_workers
        ]
        kway_t = [
            next(r["mean_time_s"] for r in merge_rows if r["workers"] == p and r["parameter"] == "kway")
            for p in opt_workers
        ]
        x = list(range(len(opt_workers)))
        width = 0.35
        ax1.bar([i - width / 2 for i in x], pair_t, width, label="Pairwise Tree Merge", color="#2563eb")
        ax1.bar([i + width / 2 for i in x], kway_t, width, label="K-Way Heap Merge", color="#f59e0b")
        ax1.set_xticks(x)
        ax1.set_xticklabels([f"P={p}" for p in opt_workers])
        ax1.set_title("Merge Bottleneck: Pairwise vs. K-Way")
        ax1.set_ylabel("Mean Time (seconds)")
        ax1.legend()

    chunk_rows = [r for r in opt_rows if r["experiment"] == "chunk_granularity"]
    if chunk_rows:
        labels = [r["parameter"] for r in chunk_rows]
        times = [r["mean_time_s"] for r in chunk_rows]
        speedups = [r["speedup"] for r in chunk_rows]
        l1 = ax2.plot(labels, times, marker="o", linewidth=2.2, color="#059669", label="Time (s)")
        ax2.set_title("Chunk Granularity Tuning (Warm Pool)")
        ax2.set_xlabel("Chunks per Worker")
        ax2.set_ylabel("Mean Time (seconds)", color="#059669")
        ax2_twin = ax2.twinx()
        l2 = ax2_twin.plot(labels, speedups, marker="s", linestyle="--", color="#7c3aed", label="Speedup (x)")
        ax2_twin.set_ylabel("Speedup (x)", color="#7c3aed")
        lines = l1 + l2
        ax2.legend(lines, [ln.get_label() for ln in lines], loc="center right")

    fig.tight_layout()
    fig.savefig(output_dir / "optimization_analysis.png")
    plt.close(fig)


def collect_system_info() -> dict:
    return {
        "os": platform.platform(),
        "machine": platform.machine(),
        "processor": platform.processor(),
        "python_version": platform.python_version(),
        "logical_cores": os.cpu_count(),
        "multiprocessing_start_method": "spawn" if os.name == "nt" else "fork/spawn",
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="CS-424 Topic 4: Parallel Sorting and Searching Benchmark Suite"
    )
    parser.add_argument(
        "--sizes",
        type=int,
        nargs="+",
        default=[50_000, 100_000, 250_000, 500_000],
        help="Dataset sizes to benchmark (default: 50000 100000 250000 500000).",
    )
    parser.add_argument(
        "--search-sizes",
        type=int,
        nargs="+",
        default=None,
        help="Optional separate dataset sizes for search benchmark (default: same as --sizes).",
    )
    parser.add_argument(
        "--workers",
        type=int,
        nargs="+",
        default=[1, 2, 4, 8],
        help="Worker process counts to test (default: 1 2 4 8).",
    )
    parser.add_argument(
        "--trials",
        type=int,
        default=3,
        help="Number of timed trials per configuration (default: 3).",
    )
    parser.add_argument(
        "--quick",
        action="store_true",
        help="Run a fast smoke-test benchmark (sizes: 20k 50k 100k, workers: 1 2 4, trials: 2).",
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="Only run correctness assertions and exit.",
    )
    parser.add_argument(
        "--skip-verify",
        action="store_true",
        help="Skip correctness assertions before benchmarking.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "results",
        help="Directory for CSV files and PNG charts.",
    )
    return parser.parse_args()


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(line_buffering=True)
    args = parse_args()

    if not args.skip_verify:
        run_verification_suite()
    if args.verify_only:
        return

    if args.quick:
        sizes = [20_000, 50_000, 100_000]
        search_sizes = [100_000, 250_000, 500_000]
        workers = [1, 2, 4]
        trials = 2
    else:
        sizes = sorted(args.sizes)
        search_sizes = sorted(args.search_sizes) if args.search_sizes else [250_000, 500_000, 1_000_000, 2_000_000]
        workers = sorted(args.workers)
        trials = args.trials

    output_dir: Path = args.output_dir
    output_dir.mkdir(parents=True, exist_ok=True)

    sys_info = collect_system_info()
    (output_dir / "system_info.json").write_text(
        json.dumps(sys_info, indent=2), encoding="utf-8"
    )
    print(f"System Specs: {sys_info['os']} | Python {sys_info['python_version']} | Logical Cores: {sys_info['logical_cores']}")

    sort_rows = benchmark_sorting(sizes, workers, trials)
    search_rows = benchmark_searching(search_sizes, workers, trials)
    opt_rows = benchmark_optimizations(max(sizes), workers, trials)

    write_csv(output_dir / "sort_benchmarks.csv", sort_rows)
    write_csv(output_dir / "search_benchmarks.csv", search_rows)
    write_csv(output_dir / "optimization_benchmarks.csv", opt_rows)
    generate_charts(output_dir, sort_rows, search_rows, opt_rows)

    print(f"\nBenchmark complete! Artifacts saved to: {output_dir}")


if __name__ == "__main__":
    main()

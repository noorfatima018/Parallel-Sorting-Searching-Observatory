"""JSON CLI runner for the Next.js frontend to invoke live Python experiments.

Executed from ``pdc_topic4/`` by Next.js API routes:
    python -m src.web_runner sort --size 100000 --workers 4 --distribution random --strategy pairwise --cpw 1 --pool-mode warm
    python -m src.web_runner search --size 500000 --workers 4 --target-mode absent --search-mode shm
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

if __package__ is None or __package__ == "":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src.generator import generate_array, generate_search_targets
from src.parallel_ops import (
    SharedMemorySearchIndex,
    parallel_merge_sort,
    parallel_search,
    partition_ranges,
)
from src.sequential import (
    sequential_binary_search,
    sequential_linear_search,
    sequential_merge_sort,
)


def run_sort_experiment(
    size: int,
    workers: int,
    distribution: str,
    strategy: str,
    cpw: int,
    pool_mode: str,
) -> dict:
    data = generate_array(size, distribution=distribution, seed=42 + size)  # type: ignore[arg-type]

    t0 = time.perf_counter()
    seq_res = sequential_merge_sort(data)
    t1 = time.perf_counter()
    seq_s = t1 - t0

    if pool_mode == "warm":
        with ProcessPoolExecutor(max_workers=workers) as pool:
            list(pool.map(len, [[]] * workers))
            p0 = time.perf_counter()
            par_res = parallel_merge_sort(
                data,
                num_workers=workers,
                merge_strategy=strategy,  # type: ignore[arg-type]
                chunks_per_worker=cpw,
                pool=pool,
            )
            p1 = time.perf_counter()
    else:
        p0 = time.perf_counter()
        par_res = parallel_merge_sort(
            data,
            num_workers=workers,
            merge_strategy=strategy,  # type: ignore[arg-type]
            chunks_per_worker=cpw,
        )
        p1 = time.perf_counter()

    par_s = p1 - p0
    correct = seq_res == par_res == sorted(data)
    speedup = seq_s / par_s if par_s > 0 else 0.0
    efficiency = speedup / workers if workers > 0 else 0.0

    ranges = partition_ranges(size, workers * cpw)
    chunks_info = [
        {"chunk_id": idx, "start": s, "end": e, "length": e - s}
        for idx, (s, e) in enumerate(ranges)
    ]

    return {
        "operation": "sort",
        "size": size,
        "workers": workers,
        "distribution": distribution,
        "strategy": strategy,
        "chunks_per_worker": cpw,
        "pool_mode": pool_mode,
        "seq_time_s": round(seq_s, 6),
        "par_time_s": round(par_s, 6),
        "speedup": round(speedup, 4),
        "efficiency": round(efficiency, 4),
        "correct": correct,
        "chunks": chunks_info,
        "input_preview": data[:10],
        "output_preview": par_res[:10],
    }


def run_search_experiment(
    size: int,
    workers: int,
    target_mode: str,
    search_mode: str,
    cpw: int,
) -> dict:
    data = generate_array(size, distribution="random", seed=100 + size)
    targets = generate_search_targets(data, seed=42)
    target = targets.get(target_mode, targets["absent"])

    t0 = time.perf_counter()
    seq_idx = sequential_linear_search(data, target)
    t1 = time.perf_counter()
    seq_s = t1 - t0

    sorted_data = sorted(data)
    b0 = time.perf_counter()
    bin_idx = sequential_binary_search(sorted_data, target)
    b1 = time.perf_counter()
    bin_s = b1 - b0

    if search_mode == "shm":
        with SharedMemorySearchIndex(data) as shm_idx:
            with ProcessPoolExecutor(max_workers=workers) as pool:
                list(pool.map(len, [[]] * workers))
                p0 = time.perf_counter()
                par_idx = shm_idx.search(
                    target, num_workers=workers, chunks_per_worker=cpw, pool=pool
                )
                p1 = time.perf_counter()
    elif search_mode == "warm":
        with ProcessPoolExecutor(max_workers=workers) as pool:
            list(pool.map(len, [[]] * workers))
            p0 = time.perf_counter()
            par_idx = parallel_search(
                data, target, num_workers=workers, chunks_per_worker=cpw, pool=pool
            )
            p1 = time.perf_counter()
    else:
        p0 = time.perf_counter()
        par_idx = parallel_search(
            data, target, num_workers=workers, chunks_per_worker=cpw
        )
        p1 = time.perf_counter()

    par_s = p1 - p0
    correct = seq_idx == par_idx
    speedup = seq_s / par_s if par_s > 0 else 0.0
    efficiency = speedup / workers if workers > 0 else 0.0

    ranges = partition_ranges(size, workers * cpw)
    chunks_info = [
        {
            "chunk_id": idx,
            "start": s,
            "end": e,
            "length": e - s,
            "hit": (par_idx != -1 and s <= par_idx < e),
        }
        for idx, (s, e) in enumerate(ranges)
    ]

    return {
        "operation": "search",
        "size": size,
        "workers": workers,
        "target_mode": target_mode,
        "target_value": target,
        "search_mode": search_mode,
        "chunks_per_worker": cpw,
        "seq_time_s": round(seq_s, 6),
        "par_time_s": round(par_s, 6),
        "binary_time_s": round(bin_s, 6),
        "seq_index": seq_idx,
        "par_index": par_idx,
        "binary_sorted_index": bin_idx,
        "speedup": round(speedup, 4),
        "efficiency": round(efficiency, 4),
        "correct": correct,
        "chunks": chunks_info,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="JSON runner for Next.js UI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_sort = sub.add_parser("sort")
    p_sort.add_argument("--size", type=int, default=100_000)
    p_sort.add_argument("--workers", type=int, default=4)
    p_sort.add_argument("--distribution", choices=["random", "sorted", "reverse"], default="random")
    p_sort.add_argument("--strategy", choices=["pairwise", "kway"], default="pairwise")
    p_sort.add_argument("--cpw", type=int, default=1)
    p_sort.add_argument("--pool-mode", choices=["warm", "cold"], default="warm")

    p_search = sub.add_parser("search")
    p_search.add_argument("--size", type=int, default=500_000)
    p_search.add_argument("--workers", type=int, default=4)
    p_search.add_argument(
        "--target-mode",
        choices=["present_first", "present_middle", "present_last", "present_random", "absent"],
        default="absent",
    )
    p_search.add_argument("--search-mode", choices=["shm", "warm", "cold"], default="shm")
    p_search.add_argument("--cpw", type=int, default=1)

    args = parser.parse_args()
    if args.cmd == "sort":
        result = run_sort_experiment(
            size=max(0, min(args.size, 1_000_000)),
            workers=max(1, min(args.workers, 16)),
            distribution=args.distribution,
            strategy=args.strategy,
            cpw=max(1, min(args.cpw, 8)),
            pool_mode=args.pool_mode,
        )
    else:
        result = run_search_experiment(
            size=max(0, min(args.size, 3_000_000)),
            workers=max(1, min(args.workers, 16)),
            target_mode=args.target_mode,
            search_mode=args.search_mode,
            cpw=max(1, min(args.cpw, 8)),
        )

    print(json.dumps(result))


if __name__ == "__main__":
    main()

"""Parallel sorting and searching implementations using multiprocessing.

Uses ``concurrent.futures.ProcessPoolExecutor`` with top-level picklable worker
functions so execution is fully compatible with Windows ``spawn`` semantics and
achieves genuine multi-core CPU parallelism (bypassing Python's GIL).
"""

from __future__ import annotations

import array
import heapq
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import shared_memory
from typing import Literal

from .sequential import (
    merge_two_sorted,
    sequential_linear_search,
    sequential_merge_sort,
)

MergeStrategy = Literal["pairwise", "kway"]


# ---------------------------------------------------------------------------
# Top-level worker functions (must be module-level for Windows spawn pickling)
# ---------------------------------------------------------------------------

def _sort_chunk_worker(chunk: list[int]) -> list[int]:
    """Sort a single data chunk using the identical baseline merge sort."""
    return sequential_merge_sort(chunk)


def _merge_pair_worker(pair: tuple[list[int], list[int]]) -> list[int]:
    """Merge a pair of sorted chunks into one sorted chunk."""
    return merge_two_sorted(pair[0], pair[1])


def _search_chunk_worker(args: tuple[list[int], int, int]) -> int:
    """Search for ``target`` inside ``chunk``; return global index or -1."""
    chunk, start_offset, target = args
    local_idx = sequential_linear_search(chunk, target)
    return start_offset + local_idx if local_idx != -1 else -1


def _search_chunk_all_worker(args: tuple[list[int], int, int]) -> list[int]:
    """Return all global indices where ``chunk[i] == target``."""
    chunk, start_offset, target = args
    return [start_offset + i for i, val in enumerate(chunk) if val == target]


def _search_shm_worker(args: tuple[str, int, int, int, int]) -> int:
    """Search a slice of an int64 SharedMemory buffer without pickling the array."""
    shm_name, total_len, start, end, target = args
    shm = shared_memory.SharedMemory(name=shm_name)
    raw_view = None
    typed_view = None
    try:
        raw_view = memoryview(shm.buf)
        typed_view = raw_view[: total_len * 8].cast("q")
        for idx in range(start, end):
            if typed_view[idx] == target:
                return idx
        return -1
    finally:
        if typed_view is not None:
            typed_view.release()
        if raw_view is not None:
            raw_view.release()
        shm.close()


# ---------------------------------------------------------------------------
# Data decomposition helpers
# ---------------------------------------------------------------------------

def partition_ranges(n: int, num_chunks: int) -> list[tuple[int, int]]:
    """Split ``range(n)`` into ``min(n, num_chunks)`` balanced ``(start, end)`` slices."""
    if n <= 0:
        return []
    actual_chunks = max(1, min(num_chunks, n))
    base, rem = divmod(n, actual_chunks)
    ranges: list[tuple[int, int]] = []
    offset = 0
    for i in range(actual_chunks):
        size = base + (1 if i < rem else 0)
        ranges.append((offset, offset + size))
        offset += size
    return ranges


def chunk_list(arr: list[int], num_chunks: int) -> list[tuple[list[int], int]]:
    """Decompose ``arr`` into ``(sublist, start_offset)`` chunks."""
    return [(arr[start:end], start) for start, end in partition_ranges(len(arr), num_chunks)]


# ---------------------------------------------------------------------------
# Parallel Sorting
# ---------------------------------------------------------------------------

def parallel_merge_sort(
    arr: list[int],
    num_workers: int = 4,
    merge_strategy: MergeStrategy = "pairwise",
    chunks_per_worker: int = 1,
    pool: ProcessPoolExecutor | None = None,
) -> list[int]:
    """Sort ``arr`` in ascending order across ``num_workers`` CPU processes.

    Workflow:
      1. Partition ``arr`` into ``num_workers * chunks_per_worker`` chunks.
      2. Distribute chunks across worker processes to sort locally.
      3. Merge sorted chunks using either:
         - ``"pairwise"``: binary tree reduction merging pairs in parallel
           (when >1 pair exists) down to a final 2-way merge.
         - ``"kway"``: single-process k-way heap merge via ``heapq.merge``.

    Args:
        arr: Input integer list (not mutated).
        num_workers: Number of worker processes (P >= 1).
        merge_strategy: ``"pairwise"`` or ``"kway"``.
        chunks_per_worker: Multiplier for chunk granularity (>= 1).
        pool: Optional pre-warmed ``ProcessPoolExecutor`` to amortize spawn cost.

    Returns:
        New sorted list of integers.
    """
    if num_workers < 1:
        raise ValueError(f"num_workers must be >= 1, got {num_workers}")
    if chunks_per_worker < 1:
        raise ValueError(f"chunks_per_worker must be >= 1, got {chunks_per_worker}")

    n = len(arr)
    if n <= 1:
        return arr[:]

    num_chunks = max(1, num_workers * chunks_per_worker)
    chunks = [chunk for chunk, _ in chunk_list(arr, num_chunks)]

    def _run_with_pool(executor: ProcessPoolExecutor) -> list[int]:
        sorted_chunks = list(executor.map(_sort_chunk_worker, chunks))

        if len(sorted_chunks) == 1:
            return sorted_chunks[0]

        if merge_strategy == "kway":
            return list(heapq.merge(*sorted_chunks))

        if merge_strategy == "pairwise":
            current = sorted_chunks
            while len(current) > 1:
                pairs = [
                    (current[i], current[i + 1])
                    for i in range(0, len(current) - 1, 2)
                ]
                carry = [current[-1]] if len(current) % 2 == 1 else []

                if len(pairs) == 1:
                    # Final 2-way merge is cheaper locally than IPC round-trip
                    merged_pairs = [merge_two_sorted(pairs[0][0], pairs[0][1])]
                else:
                    merged_pairs = list(executor.map(_merge_pair_worker, pairs))

                current = merged_pairs + carry
            return current[0]

        raise ValueError(f"Unknown merge_strategy: {merge_strategy}")

    if pool is not None:
        return _run_with_pool(pool)

    with ProcessPoolExecutor(max_workers=num_workers) as executor:
        return _run_with_pool(executor)


# ---------------------------------------------------------------------------
# Parallel Searching
# ---------------------------------------------------------------------------

def parallel_search(
    arr: list[int],
    target: int,
    num_workers: int = 4,
    chunks_per_worker: int = 1,
    pool: ProcessPoolExecutor | None = None,
) -> int:
    """Search ``arr`` for ``target`` across ``num_workers`` processes.

    Returns the smallest matching index (deterministic even with duplicates),
    or ``-1`` if ``target`` is absent.
    """
    if num_workers < 1:
        raise ValueError(f"num_workers must be >= 1, got {num_workers}")
    if chunks_per_worker < 1:
        raise ValueError(f"chunks_per_worker must be >= 1, got {chunks_per_worker}")

    n = len(arr)
    if n == 0:
        return -1

    num_chunks = max(1, num_workers * chunks_per_worker)
    tasks = [(chunk, offset, target) for chunk, offset in chunk_list(arr, num_chunks)]

    if pool is not None:
        results = list(pool.map(_search_chunk_worker, tasks))
    else:
        with ProcessPoolExecutor(max_workers=num_workers) as executor:
            results = list(executor.map(_search_chunk_worker, tasks))

    valid_indices = [idx for idx in results if idx != -1]
    return min(valid_indices) if valid_indices else -1


def parallel_search_all(
    arr: list[int],
    target: int,
    num_workers: int = 4,
    chunks_per_worker: int = 1,
    pool: ProcessPoolExecutor | None = None,
) -> list[int]:
    """Return all indices where ``arr[i] == target`` in ascending order."""
    if num_workers < 1:
        raise ValueError(f"num_workers must be >= 1, got {num_workers}")
    if not arr:
        return []

    num_chunks = max(1, num_workers * chunks_per_worker)
    tasks = [(chunk, offset, target) for chunk, offset in chunk_list(arr, num_chunks)]

    if pool is not None:
        chunk_matches = list(pool.map(_search_chunk_all_worker, tasks))
    else:
        with ProcessPoolExecutor(max_workers=num_workers) as executor:
            chunk_matches = list(executor.map(_search_chunk_all_worker, tasks))

    all_indices: list[int] = []
    for matches in chunk_matches:
        all_indices.extend(matches)
    return all_indices


class SharedMemorySearchIndex:
    """Zero-pickling shared-memory array view for parallel search optimization.

    Stores 64-bit signed integers in OS shared memory so worker processes read
    their assigned slice directly without copying/pickling the dataset per query.
    """

    def __init__(self, arr: list[int]) -> None:
        self.length = len(arr)
        self._shm: shared_memory.SharedMemory | None = None
        if self.length > 0:
            raw = array.array("q", arr)
            nbytes = self.length * 8
            self._shm = shared_memory.SharedMemory(create=True, size=nbytes)
            self._shm.buf[:nbytes] = raw.tobytes()

    def search(
        self,
        target: int,
        num_workers: int = 4,
        chunks_per_worker: int = 1,
        pool: ProcessPoolExecutor | None = None,
    ) -> int:
        """Search the shared buffer in parallel and return the first matching index."""
        if self.length == 0 or self._shm is None:
            return -1

        num_chunks = max(1, num_workers * chunks_per_worker)
        ranges = partition_ranges(self.length, num_chunks)
        tasks = [
            (self._shm.name, self.length, start, end, target)
            for start, end in ranges
        ]

        if pool is not None:
            results = list(pool.map(_search_shm_worker, tasks))
        else:
            with ProcessPoolExecutor(max_workers=num_workers) as executor:
                results = list(executor.map(_search_shm_worker, tasks))

        valid_indices = [idx for idx in results if idx != -1]
        return min(valid_indices) if valid_indices else -1

    def close(self) -> None:
        """Release and unlink the underlying shared memory segment."""
        if self._shm is not None:
            self._shm.close()
            try:
                self._shm.unlink()
            except FileNotFoundError:
                pass
            self._shm = None

    def __enter__(self) -> SharedMemorySearchIndex:
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()

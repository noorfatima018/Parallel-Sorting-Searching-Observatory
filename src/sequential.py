"""Sequential baseline sorting and searching implementations.

These pure-Python implementations serve two purposes:
1. Ground-truth reference outputs for correctness verification.
2. Fair single-core algorithmic baselines (T_sequential) against which
   parallel multi-process execution (T_parallel) is measured.
"""

from __future__ import annotations


def merge_two_sorted(left: list[int], right: list[int]) -> list[int]:
    """Merge two ascending-sorted lists into a single sorted list."""
    merged: list[int] = []
    append = merged.append
    i = 0
    j = 0
    len_left = len(left)
    len_right = len(right)

    while i < len_left and j < len_right:
        if left[i] <= right[j]:
            append(left[i])
            i += 1
        else:
            append(right[j])
            j += 1

    if i < len_left:
        merged.extend(left[i:])
    if j < len_right:
        merged.extend(right[j:])
    return merged


def sequential_merge_sort(arr: list[int]) -> list[int]:
    """Sort ``arr`` in ascending order using pure-Python top-down merge sort.

    Returns a new sorted list without mutating the input list.
    Time complexity: O(N log N). Space complexity: O(N).
    """
    n = len(arr)
    if n <= 1:
        return arr[:]

    mid = n // 2
    left = sequential_merge_sort(arr[:mid])
    right = sequential_merge_sort(arr[mid:])
    return merge_two_sorted(left, right)


def sequential_linear_search(arr: list[int], target: int) -> int:
    """Return the first index of ``target`` in ``arr``, or -1 if not found.

    Time complexity: O(N) worst case (target absent or at tail).
    """
    for idx, val in enumerate(arr):
        if val == target:
            return idx
    return -1


def sequential_linear_search_all(arr: list[int], target: int) -> list[int]:
    """Return all indices where ``arr[idx] == target`` in ascending order."""
    return [idx for idx, val in enumerate(arr) if val == target]


def sequential_binary_search(sorted_arr: list[int], target: int) -> int:
    """Return the leftmost index of ``target`` in a sorted list, or -1.

    Provided as an optional O(log N) baseline on pre-sorted data for
    comparison against O(N / P) parallel linear search on unsorted data.
    """
    low = 0
    high = len(sorted_arr) - 1
    found = -1

    while low <= high:
        mid = (low + high) // 2
        mid_val = sorted_arr[mid]
        if mid_val == target:
            found = mid
            high = mid - 1  # Continue left to match leftmost semantics
        elif mid_val < target:
            low = mid + 1
        else:
            high = mid - 1

    return found

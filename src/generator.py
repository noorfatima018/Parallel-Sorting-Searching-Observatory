"""Deterministic dataset and search-target generators for CS-424 Topic 4.

Provides reproducible integer arrays across multiple distributions
(random, sorted, reverse) and deterministic search targets (present at
specific positions as well as guaranteed-absent keys).
"""

from __future__ import annotations

import random
from typing import Literal

Distribution = Literal["random", "sorted", "reverse"]


def generate_array(
    size: int,
    distribution: Distribution = "random",
    seed: int = 42,
    value_min: int = 0,
    value_max: int | None = None,
) -> list[int]:
    """Generate a deterministic list of integers of length ``size``.

    Args:
        size: Number of elements to generate (must be >= 0).
        distribution: One of ``"random"``, ``"sorted"``, or ``"reverse"``.
        seed: Random seed used when ``distribution == "random"``.
        value_min: Inclusive lower bound for generated values.
        value_max: Inclusive upper bound for generated values. Defaults to
            ``max(size * 2, 100)`` so duplicates naturally occur in large runs.

    Returns:
        A list of integers of length ``size``.
    """
    if size < 0:
        raise ValueError(f"size must be non-negative, got {size}")
    if size == 0:
        return []

    if value_max is None:
        value_max = value_min + max(size * 2, 100)

    if distribution == "random":
        rng = random.Random(seed)
        return [rng.randint(value_min, value_max) for _ in range(size)]
    if distribution == "sorted":
        return list(range(value_min, value_min + size))
    if distribution == "reverse":
        return list(range(value_min + size - 1, value_min - 1, -1))

    raise ValueError(
        f"Unsupported distribution '{distribution}'. "
        "Choose from 'random', 'sorted', or 'reverse'."
    )


def generate_search_targets(
    data: list[int],
    seed: int = 42,
) -> dict[str, int]:
    """Build deterministic present and absent search keys for ``data``.

    Args:
        data: Non-empty (or empty) list of integers to inspect.
        seed: Random seed for choosing a middle/random present key.

    Returns:
        Dictionary mapping target labels (``present_first``,
        ``present_middle``, ``present_last``, ``present_random``, ``absent``)
        to integer search keys. For an empty list, returns only ``absent``.
    """
    if not data:
        return {"absent": -1}

    rng = random.Random(seed)
    n = len(data)
    absent_key = max(data) + 1

    return {
        "present_first": data[0],
        "present_middle": data[n // 2],
        "present_last": data[-1],
        "present_random": data[rng.randrange(n)],
        "absent": absent_key,
    }

"""
Tiny in-memory caches for /live. Both live inside ONE process: fine for a single
Render instance. With several instances, each would have its own cache and
limit; a shared store such as Redis would then be needed.
"""
import time
from collections import defaultdict, deque
from collections.abc import Callable, Hashable
from typing import Any

Clock = Callable[[], float]


class TTLCache:
    """Remembers a value for `ttl` seconds."""

    def __init__(self, ttl_seconds: float, clock: Clock = time.monotonic):
        # clock is injectable so tests can move time forward without sleeping.
        self.ttl = ttl_seconds
        self.clock = clock
        self._items: dict[Hashable, tuple[float, Any]] = {}

    def get(self, key: Hashable) -> Any | None:
        """The stored value, or None if absent or expired."""
        item = self._items.get(key)
        if item is None:
            return None
        expires, value = item
        if self.clock() >= expires:
            del self._items[key]
            return None
        return value

    def set(self, key: Hashable, value: Any) -> None:
        """Store a value for ttl seconds."""
        self._items[key] = (self.clock() + self.ttl, value)

    def remaining(self, key: Hashable) -> float:
        """Seconds until the entry expires (0 if absent)."""
        item = self._items.get(key)
        return max(0.0, item[0] - self.clock()) if item else 0.0


class RateLimiter:
    """Sliding window: at most `limit` hits per `window` seconds per key (client).
    Each key keeps the timestamps of its recent hits; old ones are dropped."""

    def __init__(self, limit: int, window_seconds: float, clock: Clock = time.monotonic):
        self.limit = limit
        self.window = window_seconds
        self.clock = clock
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str) -> tuple[bool, float]:
        """Record a request. Returns (allowed, seconds_until_next_allowed)."""
        now = self.clock()
        hits = self._hits[key]
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            return False, self.window - (now - hits[0])
        hits.append(now)
        return True, 0.0

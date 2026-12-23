"""
Structured logging: every log line is one JSON object, so a log service (e.g.
Render's log viewer) can filter by field instead of parsing text.
    {"time": "...", "level": "INFO", "logger": "app.request", "message": "request",
     "method": "GET", "path": "/api/v1/health", "status": 200, "duration_ms": 3.1}
"""
import json
import logging
import sys
from datetime import datetime, timezone

# Fields every LogRecord has; anything else was passed via extra={...}.
_STANDARD = set(vars(logging.LogRecord("", 0, "", 0, "", None, None))) | {"message", "asctime"}


class JsonFormatter(logging.Formatter):
    """Formats each log record as one JSON line, including fields passed via extra={...}."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        entry.update({k: v for k, v in vars(record).items() if k not in _STANDARD})
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def setup_logging(level: str = "INFO") -> None:
    """Send all logs to stdout as JSON (Render collects stdout)."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level.upper())
    # httpx logs every request URL at INFO, and WAQI's token is part of the URL.
    logging.getLogger("httpx").setLevel(logging.WARNING)

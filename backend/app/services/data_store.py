"""
Loads the analysis outputs ONCE at startup and keeps them in memory.
The backend never recomputes analysis results; it serves what analysis/ produced.
"""
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path

import pandas as pd

log = logging.getLogger(__name__)


@dataclass
class DataStore:
    aqi_daily: pd.DataFrame                  # one row per city-day, CPCB AQI + inputs
    hidden_daily: pd.DataFrame               # hidden-risk flags per city-day
    eda: dict = field(default_factory=dict)          # name -> JSON payload
    hidden_risk: dict = field(default_factory=dict)  # name -> JSON payload
    cities: list[str] = field(default_factory=list)

    def resolve_city(self, name: str) -> str | None:
        """Case-insensitive match to the canonical city name, or None."""
        lookup = {c.lower(): c for c in self.cities}
        return lookup.get(name.strip().lower())


def _read_json_dir(folder: Path) -> dict:
    return {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(folder.glob("*.json"))}


def load_store(data_dir: Path) -> DataStore:
    """Read the parquet and JSON outputs of analysis/ from data_dir."""
    aqi_daily = pd.read_parquet(data_dir / "aqi_daily.parquet")
    aqi_daily["Date"] = pd.to_datetime(aqi_daily["Date"])
    hidden = pd.read_parquet(data_dir / "hidden_risk_daily.parquet")
    store = DataStore(
        aqi_daily=aqi_daily,
        hidden_daily=hidden,
        eda=_read_json_dir(data_dir / "eda"),
        hidden_risk=_read_json_dir(data_dir / "hidden_risk"),
        cities=sorted(aqi_daily["City"].unique().tolist()),
    )
    log.info("data loaded", extra={"rows": len(aqi_daily), "cities": len(store.cities),
                                   "eda_files": len(store.eda), "hidden_risk_files": len(store.hidden_risk)})
    return store

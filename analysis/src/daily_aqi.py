"""
Build the project's daily AQI table with the CPCB method from CLEANED hourly data.

Why hourly: CO and O3 use the day's highest 8-hour mean, which a daily file
can't provide. Part 2 showed that using 24-hour means instead lowers O3's
sub-index on 96.5% of days and changes the dominant pollutant.

Run from the repo root:
    python analysis/src/daily_aqi.py
Output: data/processed/aqi_daily.parquet, one row per city per day:
    City, Date,
    PM2.5, PM10, NO2, SO2, NH3   24-hour means (>= 16 h), µg/m³
    CO_8h (mg/m³), O3_8h (µg/m³)  highest running 8-hour mean of the day
    aqi, category, dominant, n_pollutants, valid, si_<pollutant>
"""
import pandas as pd

import aqi
import cleaning

OUT_PATH = cleaning.PROCESSED_DIR / "aqi_daily.parquet"
AQI_POLLUTANTS = ["PM2.5", "PM10", "NO2", "SO2", "CO", "O3", "NH3"]


def build(hourly_clean: pd.DataFrame) -> pd.DataFrame:
    """Cleaned hourly rows -> one row per city-day with CPCB inputs, sub-indices and AQI."""
    parts = []
    for city, h in hourly_clean.groupby("City"):          # never mix cities
        daily = aqi.daily_inputs_from_hourly(h.set_index("Datetime")[AQI_POLLUTANTS])
        table = aqi.aqi_table(daily)
        parts.append(daily.join(table).assign(City=city).reset_index())
    out = pd.concat(parts, ignore_index=True)
    out = out.rename(columns={"CO": "CO_8h", "O3": "O3_8h"})   # not 24-h means!
    first = ["City", "Date"]
    return out[first + [c for c in out.columns if c not in first]]


def main() -> None:
    """Clean the hourly file, build the daily AQI table and write it."""
    raw = cleaning.load_raw_hourly()
    hourly, log = cleaning.clean_hourly(raw)
    cleaning.HOURLY_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    log.to_csv(cleaning.HOURLY_LOG_PATH, index=False)

    table = build(hourly)
    table.to_parquet(OUT_PATH, index=False)

    print(f"Hourly rows: {len(raw):,}")
    print("Hourly values set to NaN per step:")
    print(log.groupby("step", sort=False)["n_values"].sum().to_string())
    print(f"\nDaily rows: {len(table):,} | valid AQI days: {int(table['valid'].sum()):,}")
    print(f"Wrote {OUT_PATH.relative_to(cleaning.ROOT)}")
    print(f"Wrote {cleaning.HOURLY_LOG_PATH.relative_to(cleaning.ROOT)}")


if __name__ == "__main__":
    main()

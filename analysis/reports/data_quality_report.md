# Data-quality report: `city_day.csv`

Every number in this report comes from code in this repo:
`analysis/src/cleaning.py` (writes `cleaning_log.csv`) and
`analysis/notebooks/01_data_audit.ipynb` (the evidence and figures).
Rerun both and the numbers should match exactly.

## 1. Source

| | |
|---|---|
| Dataset | Kaggle *Air Quality Data in India (2015–2020)*, `rohanrao/air-quality-data-in-india`, file `city_day.csv` |
| Origin | Compiled from CPCB (Central Pollution Control Board) station data, aggregated to city-day means |
| License | CC0-1.0 |
| SHA-256 of the file used | `0D84B21C3E4878BBAD8DF362F2AB05F61AD959538DDDF5918E714077ED3C1847` |
| Size | 29,531 rows × 16 columns, 26 cities, 2015-01-01 → 2020-07-01 |
| Units | µg/m³ for all pollutants except CO (mg/m³) |

## 2. What the audit found

| Check | Result | Evidence |
|---|---|---|
| Duplicate City+Date rows | 0 | notebook §1 |
| Missing calendar days inside a city's range | 0: every city has one row per day | notebook §1 |
| Negative values | 0 | notebook §5 |
| Exact zeros | CO 2,328 (Mumbai alone 1,095), NOx 740, Benzene 3,802, Toluene 2,861, Xylene 1,747. No zeros in PM2.5, PM10, NO, NO2, NH3, SO2, O3 | notebook §5 |
| Column copy | Ahmedabad CO == NO in 65.6% of its rows (1,317), until 2020-04-10 | notebook §5, `figures/ahmedabad_co_equals_no.png` |
| Stuck sensors | Mumbai CO reads 0.0 for 548 days in a row; non-zero flatlines in other series | notebook §5 |
| Instrument ceiling | 1 value: Guwahati PM10 = 1000.00 on 2019-05-04 | notebook §5 |
| Dataset AQI > 500 | 543 rows, 412 of them Ahmedabad (driven by the copied CO) | notebook §6 |
| PM2.5 > PM10 | 256 of 17,601 days that have both | notebook §6 |
| Series that are 100% missing | 27 city-pollutant pairs, e.g. Lucknow PM10, Ahmedabad NH3, Ernakulam O3 | notebook §2, `figures/missing_heatmap_raw.png` |
| Uneven coverage | 6 cities start 2015-01-01 (Hyderabad 3 days later); Aizawl has 113 days, Ernakulam and Kochi 162 each | notebook §3, `figures/coverage_timeline.png` |

Gap lengths for the six core pollutants (raw data, daily grid):

| Pollutant | Gaps | 1-day gaps | Gaps ≤ 3 days | Missing days total | …of which in gaps ≤ 3 days | Longest gap |
|---|---|---|---|---|---|---|
| PM2.5 | 277 | 121 | 190 | 4,598 | 280 | 1,211 |
| PM10 | 275 | 107 | 179 | 11,140 | 270 | 2,009 |
| NO2 | 307 | 126 | 207 | 3,585 | 311 | 1,153 |
| SO2 | 344 | 139 | 231 | 3,854 | 356 | 1,072 |
| CO | 314 | 133 | 225 | 2,059 | 344 | 354 |
| O3 | 358 | 141 | 232 | 4,022 | 344 | 1,093 |

Most gaps are short, but most **missing days** sit in a few long gaps. Interpolation
can therefore fix many small holes without inventing much data.

## 3. Cleaning decisions

The pipeline runs in this order. Invalid values are removed **before**
interpolation, so we never interpolate from a broken reading.

| # | Rule | Values affected | Action |
|---|---|---|---|
| 0 | Rename `AQI` → `AQI_dataset`, `AQI_Bucket` → `AQI_Bucket_dataset` | all | rename |
| 1 | Negative concentration | 0 | → NaN |
| 2 | Exact zero in PM2.5, PM10, NO, NO2, NOx, NH3, CO, SO2, O3 | CO 2,328 · NOx 740 | → NaN |
| 3 | CO == NO in a city where that is true for > 50% of rows | CO 1,317 (Ahmedabad) | → NaN |
| 4 | PM at monitor full-scale (≥ 1000 µg/m³) | PM10 1 | → NaN |
| 5 | Same exact non-zero value ≥ 4 days in a row | PM2.5 30 · NO 20 · NO2 35 · NOx 193 · NH3 46 · CO 86 · O3 65 · Benzene 582 · Toluene 323 · Xylene 457 | → NaN |
| 6 | Value > 10× median of the 3 days either side | 54 (PM2.5 15, CO 10, PM10 7, NO2 7, O3 7, NH3 5, SO2 3) | **flag only**: `spike_flag` |
| 7 | PM2.5 > PM10 | 256 rows | **flag only**: `pm25_gt_pm10_flag` |
| 8 | Dataset AQI > 500 | 543 rows | **flag only**: `aqi_dataset_above_500` |
| 9 | Linear interpolation within city, gaps ≤ 3 days | 3,681 values across 12 pollutants | fill + `<pollutant>_imputed` flag |

### Why each rule

**0. Rename the dataset's AQI.** That AQI was computed from the *uncleaned*
values, including Ahmedabad's corrupt CO. Leaving it named `AQI` invites someone
(including future me) to use it as truth. Part 2 recomputes AQI from cleaned
pollutants; the dataset's version is kept only for comparison.

**1. Negatives → NaN.** A concentration can't be below zero. There are none in this
file, but the live APIs feed through the same code later, so the rule costs nothing.

**2. Exact zeros → NaN (except Benzene/Toluene/Xylene).** A city-wide *daily mean*
of exactly 0.00 for CO, NOx, PM, etc. is below any real background level in an
inhabited city, so it means "no signal", not "clean air". Mumbai's 548-day run of
CO = 0 makes that concrete. If these zeros stayed, Mumbai's CO sub-index would be
falsely perfect and could never be the "hidden" pollutant, which is exactly the
kind of error this project is about.
*Exception:* Benzene, Toluene and Xylene can be honestly below an analyser's
detection limit, so zeros there are kept. This is a judgement call, and these
three are not part of the AQI.

**3. Ahmedabad CO copied from NO → NaN.** CO and NO are different gases in different
units (mg/m³ vs µg/m³). Matching to two decimals in 1,317 rows can't be a
coincidence. It's a column-copy error upstream. The rule is generic (more than 50% of a
city's rows), so the 5 coincidental matches in Coimbatore (1) and Thiruvananthapuram (4)
are not touched. Ahmedabad's CO from 2020-04-10 onwards differs from NO and
looks plausible (median 0.56 mg/m³), so it is kept.

**4. Instrument ceiling → NaN.** A daily mean of exactly 1000.00 µg/m³ PM10 means
the monitor was clipped at its maximum. The true value is unknown (it could be
higher), so recording 1000 would be a made-up number. Only 1 value is affected.

**5. Flatlines → NaN.** Values are stored to 2 decimals. A daily mean that is
identical for 4+ days in a row means the sensor or data feed stopped updating.
The 4-day threshold is a judgement call; for the AQI pollutants it affects at most
86 values per pollutant (CO), so the choice barely changes the results. Zero runs are left
to rule 2, so the two rules can't contradict each other.

**6. Spikes are flagged, not removed.** This is the most important decision in
this part. Real pollution events (crop burning, Diwali, dust storms) produce
extreme days, and *those are the days where AQI might hide risk*. Deleting
extremes would bias the core question. Example from notebook §6: on 2020-06-03,
Amritsar and Ahmedabad (≈1,000 km apart) both had PM10 ≈ 7× their own ±7-day
median, while other cities stayed near 1×. Two unrelated sensor faults on the
same day is unlikely, though this data can't confirm the cause. So spikes stay
in, `spike_flag` marks them, and later analyses report results with and without
them.

**7. PM2.5 > PM10 is flagged, not removed.** At one monitor this is physically
impossible, since PM2.5 is a subset of PM10. But city values average several stations,
and some stations measure only one of the two, so the city means can cross.
Without station-level data we can't tell an error from an averaging artefact.

**8. AQI_dataset > 500 is flagged.** The CPCB scale ends at 500. Higher values are
extrapolations, and 412 of the 543 come from Ahmedabad's corrupt CO.

**9. Interpolate short gaps only (≤ 3 days), inside each city.**
*Why interpolate at all:* the AQI needs several pollutants on the same day. One
missing day of SO2 would otherwise remove the whole day from the analysis.
*Why the limit is 3, based on an experiment (notebook §7):* I hid real
values in artificial gaps of length L, filled them with straight lines, and
measured the error as a share of each series' median level:

| Gap length (days) | 1 | 2 | 3 | 4 | 5 | 7 | 10 |
|---|---|---|---|---|---|---|---|
| Median error | 10.5% | 12.2% | 13.0% | 14.3% | 14.9% | 15.9% | 16.8% |
| 90th-percentile error | 42.4% | 49.4% | 54.6% | 58.7% | 63.1% | 67.2% | 69.2% |

The error rises steadily and there is no sharp elbow, so the limit is a judgement call, informed
by three facts. (a) Up to 3 days the median error stays at or below 13%. (b) PM2.5
day-to-day autocorrelation (median across cities) falls from 0.83 at lag 1 to 0.69 at lag 3,
then 0.61 at lag 5: beyond ~3 days the endpoints say less about the middle. (c) Gaps
≤ 3 days are about two-thirds of all gaps, but hold only a small share of the missing days
(e.g. PM2.5: 280 of 4,598). The rule fixes many holes while inventing little data:
in the cleaned file, **1.33%** of core-pollutant values are interpolated.

*Implementation details that matter:*
- A gap is filled only if its **whole** length is ≤ 3. pandas' `interpolate(limit=3)`
  would fill the first 3 days of a 30-day gap, which is wrong. That is why `cleaning.py`
  computes gap lengths itself (tested in `analysis/tests/test_cleaning.py`).
- `limit_area="inside"`: never extrapolate before a city's first or after its last value.
- Filling happens per city (`groupby("City")`), so a city's gap is never filled
  from another city's values (also tested).
- AQI is **not** interpolated. It's derived from pollutants, so Part 2 recomputes it.

### Long gaps: kept as NaN, reported, not dropped

Gaps longer than 3 days stay empty. They are listed per city and pollutant in
`data/processed/coverage.csv` (`pct_observed`, `longest_gap_days`).
**Rows are not dropped.** Only 55.6% of raw rows have all six core pollutants
(53.8% after cleaning, because removing bad values creates new holes). Dropping
incomplete rows would throw away nearly half the data and remove whole
cities (Lucknow has no PM10 at all). Each later analysis decides what it needs,
e.g. the CPCB rule of a minimum number of pollutants for a valid AQI.

## 4. Output: `data/processed/city_day_clean.parquet`

29,531 rows (one per city per day). Columns:

- `City`, `Date`
- 12 pollutant columns (cleaned): `PM2.5, PM10, NO, NO2, NOx, NH3, CO, SO2, O3, Benzene, Toluene, Xylene`
- `AQI_dataset`, `AQI_Bucket_dataset`: **original, uncleaned**, for comparison only
- `spike_flag`, `pm25_gt_pm10_flag`, `aqi_dataset_above_500`
- 12 `<pollutant>_imputed` booleans: True where the value was interpolated

Parquet is used instead of CSV because it keeps dtypes (dates stay dates,
booleans stay booleans), is about 3× smaller here (0.9 MB vs 2.6 MB), and loads faster.

## 5. Limitations and things that could mislead

1. **The dataset's AQI is unreliable for Ahmedabad.** Never display `AQI_dataset` as truth.
2. **City value ≠ what a resident breathes.** City-day values are averages across
   stations whose number and location change over time. A new station in a
   polluted area can look like a city "getting worse".
3. **Coverage is unequal.** Comparisons across cities must use overlapping
   periods, or they mix different years and seasons.
4. **COVID-19 lockdown.** The last ~3 months (from late March 2020) are an unusual period.
   The forecasting part must not treat them as normal.
5. **Heads-up for Part 2 (AQI):** CPCB's AQI uses 8 pollutants (including NH3 and Pb),
   and uses 8-hour averages for CO and O3. This dataset only has daily means, so a
   recomputed AQI will be an approximation of the official one, and the app must say so.
   NH3 is cleaned here so Part 2 can include it.
6. **Benzene/Toluene/Xylene zeros were kept.** Long runs of exact zeros there may
   be dead analysers rather than clean air. They are not used in AQI, but
   don't analyse them without revisiting rule 2.
7. **The thresholds (4-day flatline, 10× spike, 3-day gap) are judgement calls**, made
   with the evidence above. They are named constants at the top of `cleaning.py`
   so they're easy to change and test.

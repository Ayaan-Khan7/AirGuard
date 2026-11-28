# Exploratory analysis: findings

Source of every number: `analysis/notebooks/03_eda.ipynb` → functions in
`analysis/src/eda.py` → JSON in `data/processed/eda/`. Figures: `figures/eda_*.png`.

**Data basis.** AQI and dominant pollutant come from `aqi_daily.parquet`: the CPCB
method applied to **cleaned hourly** data (`daily_aqi.py`). Hourly cleaning uses the
same impossible-value rules as Part 1. The flatline rule is 24 identical hours, and
the instrument ceiling is ≥ 999.99. 23,961 of 29,531 city-days have a valid AQI.
Concentration patterns use the cleaned daily file. Event analyses and correlations
use **observed values only** (interpolated days hidden).

## 1. Dominant pollutant

| | PM2.5 | PM10 | CO | O3 | NO2 | SO2 | NH3 |
|---|---|---|---|---|---|---|---|
| All valid days | 40.2% | 32.6% | 15.3% | 9.9% | 1.6% | 0.3% | 0.1% |
| Days with AQI > 100 (13,610) | 54.4% | 29.3% | 9.6% | 5.2% | 1.2% | 0.3% | — |

- **Particulate matter sets the AQI on most days, and on more of the bad days.**
- **CO "wins" mostly on clean days.** Median AQI on CO-dominant days is 84 (Satisfactory),
  against 190 on PM2.5-dominant days. CO's Good band ends at just 1 mg/m³ (8-h), so when
  everything is low, CO is often the pollutant nearest its limit. Ernakulam (87%
  CO-dominant), Kochi and Thiruvananthapuram show this most; those cities are 81%
  Good or Satisfactory.
- **By season** (average of cities): PM2.5 leads in winter (55%) and post-monsoon (46%).
  In the monsoon, PM washes out and CO tops 35% of days. O3 matters most pre-monsoon (18%).

## 2. Seasonal pattern

- PM2.5 is **1.8× its city's typical level in Dec–Jan** and **0.55× in Jul–Aug**,
  a 3.3× swing (median across cities). PM10, NO2 and CO follow the same U shape, more weakly.
- **O3 is the exception:** it peaks in Mar–May (≈ 1.2×), when sunshine is strong and
  the monsoon hasn't arrived.
- Poor-or-worse AQI days: **43% of Nov–Jan** vs **3% of Jul–Sep**.
- The four highest-PM2.5 cities (Delhi, Patna, Lucknow, Gurugram) are on the
  Indo-Gangetic plain. The worst city-month is Patna in December (median 243 µg/m³).

## 3. Correlations (Spearman ρ, computed within each city, median across cities)

| Pair | ρ | Why they move together |
|---|---|---|
| PM2.5–PM10 | 0.91 | PM2.5 is *part of* PM10, and both respond to the same sources and weather (low wind, low mixing height in winter). |
| NO2–NOx, NO–NOx | 0.80, 0.79 | **Definitional:** NOx = NO + NO2. Not a finding. |
| Toluene–Xylene, Benzene–Toluene, Benzene–Xylene | 0.77, 0.76, 0.74 | The "BTX" aromatics come out together in vehicle exhaust and petrol evaporation. |
| NO–NO2 | 0.57 | NO from combustion is oxidised to NO2 within minutes to hours. |
| NO–O3 | −0.09 daily, **−0.25 hourly** | Fresh NO destroys ozone (NO + O3 → NO2 + O2). Daily averages hide it: median NO peaks at 21:00, O3 at 15:00. Hourly ρ is negative in 88% of cities. |

Why within-city: pooling all cities would mix "Delhi is dirtier than Kochi" into
"pollutant A rises with pollutant B" (Simpson's paradox).

## 4a. COVID-19 lockdown (25 Mar – 31 May 2020 vs same dates 2018–19)

| | PM2.5 | PM10 | NO2 | SO2 | CO | O3 | AQI |
|---|---|---|---|---|---|---|---|
| Raw change (median) | −45% | −39% | −54% | −15% | −30% | −14% | −35% |
| **Adjusted** (median) | **−24%** | **−23%** | **−24%** | −3% | **−23%** | **+15%** | **−15%** |
| Cities | 13 | 8 | 13 | 10 | 10 | 11 | 12 |

**Adjusted** divides out how different 2020 already was *before* the lockdown
(1 Jan – 21 Mar vs 2018–19), which roughly halves the raw drop. That's why a naive
"same months last year" comparison overstates the lockdown effect. The **O3
rise** is consistent with less NO available to destroy ozone.

## 4b. Diwali (main day ± 3 vs days 4–17 before and after; 60 city-years, 2015–2019)

| | Diwali week | Day after Diwali | Placebo "day after" (no festival, 4 dates) |
|---|---|---|---|
| PM2.5 | 1.13× | **1.48×** | 0.81–1.09× |
| SO2 | 1.05× | **1.19×** | 0.95–1.01× |
| PM10 | 1.02× | 1.15× | 0.87–1.00× |
| NO2 | 0.95× | 0.89× | 0.91–1.00× |

The effect is a **one-night spike** (fireworks: PM and SO2 from sulfur). It isn't a
week-long rise, and NO2 doesn't increase.

## Things that could mislead (shown with the data in the app)

1. **Dominant ≠ dangerous.** Always show the dominant pollutant next to the AQI
   level. CO "dominant" in Kerala means a clean day, not a CO problem.
2. **Not causal.** Lockdown and Diwali comparisons do **not** control for weather
   (wind, rain, mixing height). This dataset has no weather data, so we can't say
   how much of each change weather explains. Small samples (8–13 cities; 60 city-years).
3. **Diwali date uncertainty.** Calendars differ by one day for 2015–2018. The week
   ratio is stable (PM2.5 1.09–1.17× with dates shifted ±1). The day-after ratio is not
   (1.10–1.48×), so the size of the one-day peak depends on getting the date right.
4. **Placebo noise is not zero.** Non-festival dates give "week" ratios of
   0.86–1.05× for PM2.5, so the week-level 1.13× is only modestly beyond the noise. The
   day-after spike is clearly beyond it.
5. **Uneven coverage.** Cities cover different years. Monthly profiles pool all
   available years per city, and category-by-month pools all city-days (Delhi weighs more).
6. **Season boundaries** are a convention (sources differ). They're defined in
   `eda.SEASON_OF_MONTH`.

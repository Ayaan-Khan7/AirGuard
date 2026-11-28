# Hidden risk: when the AQI category understates multi-pollutant exposure

Code: `analysis/src/hidden_risk.py` · Tests: `analysis/tests/test_hidden_risk.py` ·
Evidence: `analysis/notebooks/04_hidden_risk.ipynb` · API data: `data/processed/hidden_risk/*.json`,
`data/processed/hidden_risk_daily.parquet`. Every number below is printed by the notebook.

## 1. Why this question is fair to ask, and what it does *not* claim

CPCB defines AQI as the **maximum** sub-index on purpose. Its report (§2.5) shows
that adding sub-indices creates "ambiguity" (two pollutants at 70, both within
standards, sum to 140) and averaging creates "eclipsing" (a violation diluted by a
clean pollutant). The maximum avoids both. **This analysis does not say the AQI is
computed wrongly.** It measures the information the single number leaves out: how
often *other* pollutants are also near or above their limits.

## 2. Definitions and how they were chosen

| Choice | Value | Justification |
|---|---|---|
| "Limit" | sub-index 100 | CPCB maps sub-index 100 to the national standard (INAQS), and 50 to half of it (report §3.3). |
| "Near the limit" | rounded sub-index ≥ 80 | In the Satisfactory band the sub-index ≈ 100 × concentration ÷ standard, so 80 = **79.7–81.6% of the standard** for all 7 pollutants (e.g. PM2.5 48 µg/m³, NO2 64 µg/m³, CO 1.63 mg/m³). One rule, no per-pollutant tuning. |
| Pollutant groups | PM2.5 and PM10 = **one** group "PM" | PM2.5 is part of PM10 (within-city Spearman 0.91, Part 3). Counting both would call one particle problem "two pollutants". **Fixed before seeing the results.** |
| Hidden-risk day | category Satisfactory or Moderate **and** ≥ 2 groups at ≥ 80 | Your definition. Note: a Satisfactory day has every sub-index ≤ 100, so there only "near" can apply. |
| Population | valid AQI **and** all 5 core groups (PM, NO2, SO2, CO, O3) measured: **19,441 of 23,961** valid days | A city that measures fewer pollutants has fewer chances to show 2+ high ones and would look safer for the wrong reason. |
| Small samples | < 100 Satisfactory/Moderate days → `small_sample` flag | Ahmedabad (46; its CO was removed as corrupt), Shillong (79), Aizawl (24). |

## 3. Composite score

`composite_p = ( mean over the 5 core groups of SIᵢᵖ ) ^ (1/p)`, which is a power mean.

* p = 1: plain average (all groups weigh the same)
* p = 2, 4: higher sub-indices weigh more
* p → ∞: the maximum, **which is exactly the official AQI**

So the AQI and the composites belong to one family, and `p` is the weighting
assumption made visible. Canada's AQHI is a real-world additive multi-pollutant
index, but its weights come from mortality time-series. **We have no health data, so
no value of p is "correct"** (see Limitations).

## 4. Key findings

1. **On 22.4% of days, two or more pollutant groups exceed the national standard
   at the same time** (18.1% two, 4.3% three or more; 19,441 complete days). The AQI
   reports one of them. Highest: Patna 58.6% of days, Delhi 49.6%, Brajrajnagar 45.4%.

2. **1 in 2 "Moderate" days is a hidden-risk day.** 3,325 of 6,639 Moderate days
   (50.1%) have a second group at ≥ 80% of its standard, against 461 of 6,838
   Satisfactory days (6.7%). Across both categories it's **3,786 days = 28.1%**. In the
   strictest version (no "near" judgement at all), **1,585 days (8.2% of all days)**
   were labelled Moderate while **2+ groups were above the national standard**.
   Mostly PM+CO (801) and PM+O3 (517).

3. **The partner pollutant is CO or O3, rarely NO2 or SO2.** PM is involved in 96.7%
   of hidden-risk days, CO in 59.5%, O3 in 57.3%, NO2 in 9.4%, SO2 in 0.9%. The top
   combinations are PM+CO (36.3%), PM+O3 (35.3%) and PM+CO+O3 (15.9%). O3 matters
   because Part 3 found it rarely *dominant* (9.9% of days), so the AQI headline almost
   never names it. Winter has the highest share of hidden-risk days (38.9% of
   Satisfactory/Moderate days); monsoon the lowest (16.4%).

4. **Averaging sub-indices does not change which cities are worst, but hidden risk
   does.** For 13 cities with complete 2019 data, ranking by a composite agrees closely
   with ranking by official AQI (rank correlation 0.94 for p = 1, 0.97 for p = 2,
   0.995 for p = 4). Ranking by **share of hidden-risk days** barely agrees (0.26):
   **Jaipur moves from 8th to 1st** (40.0% of days) and **Bengaluru from 13th, the
   cleanest by AQI, to 3rd** (25.5%). Both are driven by **PM+O3** (48.0% and 41.7% of
   their hidden-risk days). **Robust to CO:** ignoring CO entirely, Jaipur is still
   1st and Bengaluru 3rd (rank correlation with AQI 0.03).

5. **The headline percentage depends on the definition; report a range.** At
   threshold 80, the share of Satisfactory/Moderate days flagged is **17.1%**
   (ignoring CO), **28.1%** (chosen definition) or **40.0%** (PM2.5 and PM10 counted
   separately). Across thresholds 70–101 it spans 5.4–51.4%. The *pattern* (which
   cities, which seasons, which pairs) is stable; the exact *level* is not.

## 5. Limitations

1. **Not a health model.** "Hidden risk" means "several pollutants near or above
   their regulatory standards at once". It does **not** mean a measured increase in
   illness or death. Whether combined exposures add up, multiply or overlap in the
   body isn't something this data can answer.
2. **No health outcome data.** We can't validate the 80 threshold, the composite
   or any weighting against hospital admissions or mortality. Indices that are
   validated that way (e.g. Canada's AQHI) use local epidemiological studies we
   don't have.
3. **Composite weights are assumptions.** Equal weights across groups, the choice of
   p, and grouping PM2.5 with PM10 are all judgement calls. The composite exists to
   show what happens to rankings under different assumptions, not to replace the AQI.
4. **Thresholds are conventions.** Standards are regulatory compromises, and
   "≥ 80% of the standard" is our choice. Sensitivity: finding 5.
5. **CO data quality.** CO is involved in 59.5% of hidden-risk days, and Parts 1–3
   found CO is the least reliable sensor (zeros, a copied column). Without CO the
   headline falls from 28.1% to 17.1%.
6. **City averages, not personal exposure.** Values average monitoring stations.
   People near roads or industry can face very different mixes.
7. **Different averaging windows.** PM/NO2/SO2 use 24-h means, CO/O3 the highest 8-h
   mean, as CPCB specifies. "High together" means "high on the same day", not
   necessarily at the same hour.
8. **Coverage.** City rankings use 2019 only (13 cities with ≥ 70% complete days).
   Other tables pool all available years, which differ by city (2015–2020).

## 6. JSON for the API (`data/processed/hidden_risk/`)

| File | Contents |
|---|---|
| `summary.json` | overall %, by category, exceedance distribution, group involvement, threshold table, sensitivity grid |
| `by_city.json`, `by_season.json`, `by_city_season.json` | hidden-risk counts and % (with `small_sample`) |
| `combinations.json` | pollutant combinations on hidden-risk days, overall and top 5 per city |
| `exceedance_by_city.json` | % of days with 0 / 1 / 2 / 3+ groups above the standard |
| `rankings.json` | 2019 city scores and ranks (AQI, composites, hidden share) and rank agreement |

Every file has `meta.definition`, so the app can show exactly how "hidden risk" was defined.

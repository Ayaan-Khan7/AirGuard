# AQI validation report: my CPCB AQI vs the dataset's `AQI` column

Code: `analysis/src/aqi.py` · Tests: `analysis/tests/test_aqi.py` ·
Evidence: `analysis/notebooks/02_aqi_validation.ipynb`. Every number below is printed by that notebook.

## 1. Sources for the method

| What | Source |
|---|---|
| Breakpoints, averaging periods, sub-index formula, max-operator, validity rule (≥ 3 pollutants incl. PM2.5 or PM10), 16-hour minimum | CPCB, *National Air Quality Index*, CUPS/82/2014-15 (Table 3.11, §2.2, §3.7) — `cpcb.gov.in/upload/national-air-quality-index/FINAL-REPORT_AQI_.pdf` |
| Upper ends of the Severe band (e.g. PM2.5 251–380); a worked example with cached results | CPCB AQI calculator spreadsheet — `app.cpcbccr.com/ccr_docs/AQI-Calculator.xls` |
| CO/O3: running 8-hour averages through the day, highest one used | Report case studies (§3.6) compute running 8-h averages and report the maximum |

## 2. Decisions where the sources are silent or disagree

| Issue | Decision | Why |
|---|---|---|
| Report's Severe band is open-ended ("250+") | Use the calculator's upper ends, **cap at 500** | The scale is defined as 0–500; values past the top have no defined meaning. The dataset doesn't cap (max daily AQI 2049, hourly 3133). |
| Holes between rounded breakpoints (PM2.5 30 → 31) | Interpolate across the hole using the published breakpoints on either side (the report's B_LO ≤ C ≤ B_HI definition) | CPCB's spreadsheet instead extends the lower band through the hole, which makes the index *drop* (PM2.5 30.99 → 51.65, then 31 → 51). Our version is continuous and never decreases. The two agree everywhere except inside holes. There, the largest differences are CO 4.4, PM2.5 2.4, O3 1.5 and Pb 23.8 (a 0.1 µg/m³ hole next to a very steep band); others < 1. |
| Minimum data for an 8-hour average | ≥ 6 of 8 hours | Not specified by CPCB; 6/8 is close to the 16/24 rule for daily means. |
| Ties for dominant pollutant | Compare rounded sub-indices; break ties in fixed order PM2.5, PM10, NO2, SO2, CO, O3, NH3, Pb | Deterministic, and decimals that are never shown can't decide the answer. |
| Rounding | Round half up (100.5 → 101) | Python's `round()` rounds half to even (100.5 → 100 = a different category). |

My implementation reproduces CPCB's own calculator example exactly
(AQI 183, Moderate, PM2.5; sub-indices 183/140/56/67/60). That example is a test.

## 3. Comparison with the dataset's AQI

| | A: CPCB from hourly data | B: CPCB from cleaned daily file |
|---|---|---|
| Days both valid | 24,019 | 24,806 |
| Valid only in dataset | 831 | 44 |
| Valid only in mine | 17 | 1,126 |
| **MAE** | **24.4** | **37.7** |
| Median absolute difference | 12 | 15 |
| Mean (mine − dataset) | −10.6 | −24.1 |
| % exactly equal | 3.0% | 1.9% |
| **% same category** | **77.1%** | **68.1%** |

A is the correct CPCB method (8-hour values need hourly data). B uses the Part 1
daily file, where CO and O3 exist only as 24-hour means.

Category mismatches in A (`figures/aqi_category_confusion.png`) are almost all
one category apart. My category is lower on 3,504 days and higher on 2,007,
so overall **the dataset's AQI runs higher than CPCB's.**

## 4. Why they differ

I couldn't read the dataset author's code (it needs a Kaggle login), so these
are **hypotheses that I tested against the data**:

1. **The daily AQI is the average of 24 hourly AQIs.** True on 100.0% of
   24,850 days. CPCB instead averages each *pollutant* over the day and then
   takes the sub-index. An average of hourly maxima is at least as large as the maximum of
   daily averages, and each hourly value also uses a window reaching into the previous day.
2. **Hourly AQI recipe.** 24-row rolling means (≥ 16) for PM2.5, PM10, SO2, NH3 and
   **NOx (not NO2)**; for CO and O3 the **maximum raw hourly value** in the last 8 hours
   (not an 8-hour mean); breakpoint ends joined without holes; the Severe line
   **extended past 500**; CO's Severe band ending at 51 (not 50). This reproduces
   the dataset's hourly AQI in **99.9–100% of hours in all 15 single-station cities**.
3. **Station aggregation.** In multi-station cities the match drops (Patna 86%,
   Mumbai 50%, Bengaluru 9%, Delhi with 38 stations 5%). The city AQI looks like an
   aggregate of station AQIs, which can't be rebuilt from city-average concentrations.
   This explains why even the best replica has a daily MAE of 7.1.

How much each difference matters (each row adds one change to the row above;
`figures/aqi_mismatch_ladder.png`):

| Step | MAE vs dataset | Mean (mine − dataset) | % same category |
|---|---|---|---|
| 0 Replica of dataset method | 7.1 | −1.1 | 91.4% |
| 1 + CPCB breakpoints, cap at 500 | 14.7 | −8.9 | 89.9% |
| 2 + NO2 instead of NOx | 15.2 | −9.2 | 89.2% |
| 3 + CO/O3 as running 8-h **mean** | 22.6 | −19.2 | 78.5% |
| 4 + daily averages, not mean of hourly AQI (= A) | 24.4 | −10.6 | 77.1% |

The largest single change is step 3: "max of raw hourly CO/O3" vs "8-hour mean".

The 831 days valid only in the dataset come from CPCB's rule of **≥ 16 hours in the
calendar day**. The dataset's rolling windows borrow hours from the previous day.

## 5. A vs B: what using the daily file costs

| | |
|---|---|
| Days both valid | 24,014 |
| MAE B vs A | 16.1 |
| Mean (B − A) | −13.5 |
| Same category | 87.0% |
| O3 sub-index lower in B | 96.5% of days |

A 24-hour mean of O3 or CO is lower than the day's highest 8-hour mean, so **B
systematically understates O3 and CO**. Days dominated by CO or O3 in A often
become PM-dominated in B. Caveat: 1,139 of A's CO-dominant days are Ahmedabad, and
its hourly CO is also a copy of NO (93.9% of rows), so A's raw hourly data
inherits that bug. Part 1 only cleaned the daily file.

## 6. What could mislead users

1. **The dataset's AQI is not the CPCB AQI.** It averages hourly AQIs, uses NOx,
   extends Severe past 500 and uses raw hourly maxima for CO/O3. Never show it as "official".
2. **An AQI from daily means understates CO and O3.** For this project's question
   ("does AQI hide risk?"), that would hide the very pollutants we care about. Later parts should
   compute CO/O3 8-hour values from **cleaned hourly** data.
3. **Our AQI is still an approximation of the published one.** City values average
   stations, and CPCB publishes station-level AQI. The app should label it
   "computed with the CPCB method from city-average data".
4. **Live data:** WAQI publishes its own index, which (to be verified in the live-data
   part) follows the US EPA scale, not CPCB's. The app must compute CPCB AQI from raw
   concentrations, not relabel WAQI's number.

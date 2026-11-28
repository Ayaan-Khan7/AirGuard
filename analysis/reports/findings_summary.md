# AQI Insight: findings on one page

**Question.** India's AQI reports only the worst pollutant (the maximum sub-index). How often does that
single number hide a second pollutant that is also near or above its national standard?

**Data.** Kaggle *Air Quality Data in India* (CPCB data, CC0): 29,531 city-days, 26 cities, 2015-01-01 to
2020-07-01. AQI recomputed with the CPCB method from cleaned **hourly** data (needed for the 8-hour
CO/O3 rule): 23,961 valid AQI days. My implementation reproduces CPCB's calculator example exactly.

**Definition.** A *hidden-risk day* is Satisfactory or Moderate, with **≥ 2 pollutant groups at a rounded
sub-index ≥ 80** (≈ 80% of the national standard). PM2.5 and PM10 count as one group, decided before
seeing results. Only days with all 5 core groups measured are counted (19,441 days).

## Findings

| # | Finding | Number |
|---|---|---|
| 1 | Days with ≥ 2 groups **above** the national standard | **22.4%** of complete days (Patna 58.6%, Delhi 49.6%) |
| 2 | "Moderate" days hiding a second group near its limit | **50.1%** (3,325 of 6,639); Satisfactory 6.7% |
| 3 | All Satisfactory/Moderate days that are hidden-risk days | **28.1%** (3,786 of 13,477) |
| 4 | Partner pollutant on hidden-risk days | CO 59.5%, O3 57.3%, NO2 9.4%, SO2 0.9% |
| 5 | Season | highest in winter (38.9%), lowest in monsoon (16.4%) |
| 6 | City ranking, 2019 (13 cities) | composites agree with AQI (ρ 0.94–0.995), **hidden-risk share doesn't (ρ 0.26)**: Jaipur 8th → 1st, Bengaluru 13th (cleanest) → 3rd |

**Why it matters.** Ozone sets the AQI on only 9.9% of days, so the headline almost never names it,
yet it's the partner on more than half of hidden-risk days. A city can look clean by AQI while often
having two pollutants near their limits.

## Supporting results

* **Forecasting.** For next-day AQI, persistence ("tomorrow = today") had MAE 29.33. No model beat it:
  the best (random forest predicting the change) was 0.9% worse on MAE, but 7.6% better on RMSE (fewer large
  misses). A random split would have made XGBoost look 14.4% better (leakage), so the app shows persistence.
* **COVID-19 lockdown.** PM2.5 fell 45% versus 2018–19, but only **24% after adjusting** for 2020 already
  being cleaner before the lockdown. O3 rose 15%.
* **Diwali.** It's a one-night spike, not a week-long rise: PM2.5 is 1.48× on the day after, against at most 1.09× on placebo dates.
* **Data quality.** Ahmedabad's CO is a copy of NO (1,317 rows), and Mumbai's CO reads 0 for 548 days. Both were
  removed with documented rules; extremes were flagged, not deleted.

## Limits

This isn't a health model, and there's no outcome data to validate the threshold. The headline ranges from 17.1%
(ignoring CO) to 40.0% (PM2.5 and PM10 separate), and thresholds 70–101 give 5.4–51.4%; the *pattern* is stable, the
level isn't. CO, involved in 59.5% of cases, is the least reliable sensor. Values are city averages, the data ends in 2020,
and there's no weather data, so the event results are associations.

*Sources: notebooks 02–05; detailed reports in this folder (aqi_validation, data_quality, eda_findings,
hidden_risk, forecasting).*

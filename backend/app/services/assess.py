"""
Turn a set of pollutant concentrations into CPCB sub-indices, AQI, dominant
pollutant and the hidden-risk flag. ALL logic comes from analysis/src:
  aqi.py          -> sub-indices, AQI, category, dominant, validity
  hidden_risk.py  -> the hidden-risk definition from Part 4
Nothing is re-implemented here.
"""
import pandas as pd

import aqi
import hidden_risk


def assess(concentrations: dict[str, float], city_aqi: int | None = None) -> dict:
    """concentrations: {"PM2.5": 85, "CO": 1.4, ...}, already averaged, CPCB units.
    city_aqi: CPCB's AQI for a whole city, when known. It is the mean of the stations' AQIs,
    which can't be recomputed from city-average concentrations, so it replaces the result here."""
    row = pd.DataFrame([{p: concentrations.get(p) for p in aqi.POLLUTANTS}], dtype=float)
    table = aqi.aqi_table(row)                      # vectorised CPCB calculation
    result = aqi.compute_aqi(concentrations)        # scalar version: gives the reason text
    if city_aqi is not None:
        result.aqi, result.category = city_aqi, aqi.category(city_aqi)
        table = table.assign(aqi=city_aqi, category=result.category)
    flags = hidden_risk.add_flags(table.assign(City="-", Date=pd.Timestamp("2000-01-01"))).iloc[0]

    sub_indices = [
        {"pollutant": p, "concentration": concentrations[p], "unit": aqi.UNITS[p],
         "averaging_hours": aqi.AVERAGING_HOURS[p],
         "sub_index": round(v, 1), "sub_index_rounded": aqi.round_half_up(v)}
        for p, v in result.sub_indices.items()
    ]
    return {
        "aqi": result.aqi, "category": result.category, "dominant": result.dominant,
        "valid": result.valid, "reason": result.reason or None,
        "sub_indices": sub_indices,
        "hidden_risk": {
            "flag": bool(flags["hidden_risk"]),
            "n_groups_near_limit": int(flags["n_near"]),
            "n_groups_above_limit": int(flags["n_exceed"]),
            "groups_near_limit": [g for g in flags["near_combo"].split("+") if g],
            "definition": hidden_risk.DEFINITION["text"],
        },
    }

"""
Unit conversions for live data.

WAQI reports each pollutant as a US EPA AQI value ("iaqi"), NOT a concentration
(verified: in a live response, iaqi.pm25 equals the overall aqi). To use the CPCB
method we turn the EPA value back into a concentration with the SAME breakpoint
table WAQI used (same straight-line formula, run backwards), then convert gas units.

WAQI does NOT use the current EPA tables. For PM2.5 it still uses the 2012 table
(index 50 = 12 µg/m³, not 9) and for ozone the 2008 one (index 100 = 0.075 ppm, not
0.070). Undoing them with the 2024 tables made PM2.5 look up to a third too low.

Source: WAQI's own calculator, https://aqicn.org/calculator/ (checked 2026-12-24).
If WAQI moves to the 2024 tables, this must change with it.
"""

# (index_low, index_high, conc_low, conc_high) in EPA's native units, as used by WAQI.
WAQI_BREAKPOINTS = {
    "pm25": ("ug/m3", [(0, 50, 0.0, 12.0), (51, 100, 12.1, 35.4), (101, 150, 35.5, 55.4),
                        (151, 200, 55.5, 150.4), (201, 300, 150.5, 250.4), (301, 400, 250.5, 350.4),
                        (401, 500, 350.5, 500.4)]),
    "pm10": ("ug/m3", [(0, 50, 0, 54), (51, 100, 55, 154), (101, 150, 155, 254),
                        (151, 200, 255, 354), (201, 300, 355, 424), (301, 400, 425, 504),
                        (401, 500, 505, 604)]),
    "o3":   ("ppm",   [(0, 50, 0.000, 0.059), (51, 100, 0.060, 0.075), (101, 150, 0.076, 0.095),
                        (151, 200, 0.096, 0.115), (201, 300, 0.116, 0.374)]),   # 8-h O3 ends at 300
    "co":   ("ppm",   [(0, 50, 0.0, 4.4), (51, 100, 4.5, 9.4), (101, 150, 9.5, 12.4),
                        (151, 200, 12.5, 15.4), (201, 300, 15.5, 30.4), (301, 500, 30.5, 50.4)]),
    "so2":  ("ppb",   [(0, 50, 0, 35), (51, 100, 36, 75), (101, 150, 76, 185),
                        (151, 200, 186, 304), (201, 300, 305, 604), (301, 500, 605, 1004)]),
    "no2":  ("ppb",   [(0, 50, 0, 53), (51, 100, 54, 100), (101, 150, 101, 360),
                        (151, 200, 361, 649), (201, 300, 650, 1249), (301, 500, 1250, 2049)]),
}

# Molecular weights (g/mol), used to convert ppb/ppm into mass per volume.
MOLECULAR_WEIGHT = {"no2": 46.0055, "so2": 64.066, "o3": 47.997, "co": 28.010}
MOLAR_VOLUME_L = 24.45   # litres per mole of air at 25 °C and 1 atm

# Our names (CPCB module) <-> provider names
CPCB_NAME = {"pm25": "PM2.5", "pm10": "PM10", "no2": "NO2", "so2": "SO2", "co": "CO", "o3": "O3"}


def epa_index_to_concentration(pollutant: str, index: float) -> float | None:
    """Run the EPA formula backwards. None if the pollutant is unknown or the index
    is negative. An index above the table gives the table's highest concentration:
    dropping it would hide the pollutant exactly when pollution is worst."""
    if pollutant not in WAQI_BREAKPOINTS or index is None or index < 0:
        return None
    _, rows = WAQI_BREAKPOINTS[pollutant]
    for i_lo, i_hi, c_lo, c_hi in rows:
        # Published index bands have 1-point holes (50 -> 51); treat each band as
        # running up to the next band's start so values like 50.5 still map.
        if index < i_hi + 1:          # strict: 51 belongs to the 51-100 band
            index_in_band = min(index, i_hi)
            return c_lo + (index_in_band - i_lo) * (c_hi - c_lo) / (i_hi - i_lo)
    return rows[-1][3]


def to_cpcb_units(pollutant: str, value: float, unit: str) -> float | None:
    """Convert a concentration into the unit the CPCB module expects:
    µg/m³ for everything except CO, which is mg/m³.
    ppb -> µg/m³ : value × MW / 24.45      (25 °C, 1 atm)
    ppm -> µg/m³ : value × MW / 24.45 × 1000"""
    unit = unit.replace("µ", "u").replace("³", "3").lower()
    mw = MOLECULAR_WEIGHT.get(pollutant)
    if unit == "ug/m3":
        ugm3 = value
    elif unit == "mg/m3":
        ugm3 = value * 1000
    elif unit == "ppb" and mw:
        ugm3 = value * mw / MOLAR_VOLUME_L
    elif unit == "ppm" and mw:
        ugm3 = value * mw / MOLAR_VOLUME_L * 1000
    else:
        return None
    return ugm3 / 1000 if pollutant == "co" else ugm3

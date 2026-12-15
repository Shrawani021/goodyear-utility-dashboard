# Leak & Fault Detection Rules

The BoilerWatch Rule Engine (`backend/app/engine/rules.py`) evaluates incoming telemetry streams and periodic batch checks:

1. **Static Thresholds** (`steam_pressure_bar`, `drum_level_pct`, `flue_gas_temp_c`, `efficiency_pct`, `acoustic_db`) with warning/critical min/max, `duration_seconds` debounce, and `hysteresis`.
2. **Rate-of-Change**: Detects rapid steam pressure drop (`bar/min`) while firing (tube rupture / major steam leak).
3. **Mass-Balance Leak**: Evaluates `(feedwater_flow - steam_flow - blowdown_flow) / feedwater_flow > 8%` for water/steam loss.
4. **Acoustic Leak Index**: High-frequency acoustic emission (`acoustic_db`) threshold.
5. **Flue Gas Combustion Anomaly**: Elevated `flue_gas_temp_c` combined with high `co_ppm`.
6. **Sensor Offline**: Celery beat marks boilers `offline` and raises `sensor_offline` if `last_seen_at` exceeds `STALE_AFTER_SECONDS`.
7. **Schedule Deviation / Unplanned Trip**: Celery beat compares live running state against active `boiler_schedules` in plant-local timezone.

## Threshold Inheritance
Most specific wins: **Individual Boiler** > **Boiler Type** > **Plant** > **Global**.
Only the **Owner** can publish thresholds; **Plant Managers** can submit proposals for Owner approval.

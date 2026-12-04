Makes table change column ignores the selected period

On `/cars/makes`, the period menu (This month / Year to date / Last 12 months) changes the counts and shares, but not the "Change" column. That column always shows the year-to-date change, whatever period is selected.

Both builders in `apps/web/src/app/(main)/(dashboard)/cars/makes/components/make-rows.ts` recompute `count` for the selected period but pass the year-to-date `yoyChange` through unchanged:

- `buildTotalsFromStats()` returns `yoyChange: stat.yoyChange` for every period.
- `buildTotalsFromFuelRows()` always works the change out from the current year to date against the previous year to date.

Expected behaviour: the change matches the selected period.

- This month: against the same month a year earlier.
- Year to date: against the same months a year earlier (as now).
- Last 12 months: against the 12 months before that.

If a period's change isn't available (no registrations in the prior period), the change is `null` rather than a year-to-date figure.

Interface:

- Export `priorWindow(latestMonth: string, range: Range): { start: string; end: string }` from `make-rows.ts`, returning the prior period as `YYYY-MM` months. For `"2025-03"`: `"month"` gives `2024-03` to `2024-03`, `"ytd"` gives `2024-01` to `2024-03`, and `"12m"` gives `2023-04` to `2024-03`.
- `buildTotalsFromStats(stats, range, monthCountByMake, priorCountByMake = {})` takes a fourth argument, each make's registrations over `priorWindow()`. The `"ytd"` range keeps the query's `yoyChange`; the `"month"` and `"12m"` ranges measure the percentage change of `count` against `priorCountByMake`.
- The page data loader should fetch those prior-period counts and pass them in.

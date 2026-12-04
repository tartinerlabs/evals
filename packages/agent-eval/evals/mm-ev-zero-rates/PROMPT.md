EV charging pages treat $0.00 per-kWh rates as the cheapest chargers.

The EV charging feed contains per-kWh rates of $0.00. These are placeholders in the feed, not free chargers, but they currently win every "cheapest" figure.

Leave per-kWh rates of $0.00 (or less) out of:

- the cheapest AC and DC rates and the median per-kWh rate from `deriveChargingStats()` in `apps/web/src/app/(main)/(dashboard)/cars/electric-vehicles/charging/components/price-stats.ts`;
- each location's minimum per-kWh price in `groupLocations()` in `apps/web/src/queries/ev-charging/locations.ts`;
- the price rankings from `getEvChargingPriceRankings()` in `apps/web/src/queries/ev-charging/price-rankings.ts`.

For example, with one AC connector at $0.00 and another at $0.50, the cheapest AC rate and the median are both $0.50, and the cheapest ranking lists only the $0.50 location.

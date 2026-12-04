import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { beforeAll, expect, test } from "vitest";

// Hidden tests from the upstream fix (697d845bb356b887c9271d4f764136233b94f862), run with the package's own
// vitest config, unit project only (browser tests need Playwright).
const PKG = "apps/web";
const files: Record<string, string> = {
  "apps/web/src/app/(main)/(dashboard)/cars/electric-vehicles/charging/components/price-stats.test.ts": "import {\n  deriveChargingStats,\n  formatPerKwh,\n} from \"@web/app/(main)/(dashboard)/cars/electric-vehicles/charging/components/price-stats\";\nimport type { ConnectorRecord } from \"@web/lib/ev-charging\";\n\nconst connector = (\n  overrides: Partial<ConnectorRecord> & Pick<ConnectorRecord, \"evCpId\">,\n): ConnectorRecord => ({\n  locationId: \"L1\",\n  chargerId: null,\n  stationName: null,\n  address: null,\n  postalCode: null,\n  longitude: null,\n  latitude: null,\n  operator: \"Op A\",\n  operationHours: null,\n  position: null,\n  plugType: null,\n  powerRating: \"AC\",\n  chargingSpeedKw: null,\n  price: 0.7,\n  priceType: \"$/kWh\",\n  status: \"available\",\n  ...overrides,\n});\n\ndescribe(\"deriveChargingStats\", () => {\n  it(\"should count connectors, locations, DC sites and operators\", () => {\n    const stats = deriveChargingStats([\n      connector({ evCpId: \"A\" }),\n      connector({\n        evCpId: \"B\",\n        locationId: \"L2\",\n        powerRating: \"DC\",\n        price: 0.5,\n      }),\n      connector({\n        evCpId: \"C\",\n        locationId: \"L3\",\n        operator: \"Op B\",\n        price: 0.9,\n      }),\n    ]);\n\n    expect(stats).toEqual({\n      connectors: 3,\n      locations: 3,\n      dcLocations: 1,\n      operators: 2,\n      cheapestAc: 0.7,\n      cheapestDc: 0.5,\n      medianPerKwh: 0.7,\n    });\n  });\n\n  it(\"should ignore hourly tariffs and return nulls without prices\", () => {\n    const stats = deriveChargingStats([\n      connector({ evCpId: \"A\", price: 2, priceType: \"$/h\" }),\n    ]);\n\n    expect(stats.cheapestAc).toBeNull();\n    expect(stats.medianPerKwh).toBeNull();\n  });\n\n  it(\"should leave $0.00 rates out of the cheapest and median figures\", () => {\n    const stats = deriveChargingStats([\n      connector({ evCpId: \"A\", price: 0 }),\n      connector({ evCpId: \"B\", locationId: \"L2\", price: 0.5 }),\n    ]);\n\n    expect(stats.cheapestAc).toBe(0.5);\n    expect(stats.medianPerKwh).toBe(0.5);\n  });\n\n  it(\"should average the two middle values for an even count\", () => {\n    const stats = deriveChargingStats([\n      connector({ evCpId: \"A\", price: 0.4 }),\n      connector({ evCpId: \"B\", locationId: \"L2\", price: 0.8 }),\n    ]);\n\n    expect(stats.medianPerKwh).toBeCloseTo(0.6);\n  });\n});\n\ndescribe(\"formatPerKwh\", () => {\n  it(\"should format to two decimals and handle missing prices\", () => {\n    expect(formatPerKwh(0.4)).toBe(\"$0.40/kWh\");\n    expect(formatPerKwh(null)).toBe(\"not advertised\");\n  });\n});\n",
  "apps/web/src/queries/ev-charging/price-rankings.test.ts": "vi.mock(\"@web/queries/ev-charging/snapshot\", () => ({\n  getEvChargingSnapshot: vi.fn(),\n}));\n\nimport \"@web/queries/test-utils\";\nimport { connector } from \"@web/queries/ev-charging/fixtures\";\nimport { getEvChargingPriceRankings } from \"@web/queries/ev-charging/price-rankings\";\nimport { getEvChargingSnapshot } from \"@web/queries/ev-charging/snapshot\";\n\nconst records = [\n  connector({ evCpId: \"A\", locationId: \"L1\", stationName: \"Beta\", price: 0.7 }),\n  connector({ evCpId: \"B\", locationId: \"L1\", price: 0.65 }),\n  connector({\n    evCpId: \"C\",\n    locationId: \"L2\",\n    stationName: \"Alpha\",\n    price: 0.7,\n  }),\n  connector({\n    evCpId: \"D\",\n    locationId: \"L3\",\n    stationName: \"Fast\",\n    powerRating: \"DC\",\n    chargingSpeedKw: 120,\n    price: 0.5,\n  }),\n  connector({\n    evCpId: \"E\",\n    locationId: \"L3\",\n    powerRating: \"DC\",\n    chargingSpeedKw: 50,\n    price: 0.55,\n  }),\n  connector({\n    evCpId: \"F\",\n    locationId: \"L4\",\n    stationName: \"Hourly\",\n    price: 3,\n    priceType: \"$/h\",\n  }),\n  connector({\n    evCpId: \"G\",\n    locationId: \"L5\",\n    stationName: \"East\",\n    postalCode: \"520618\",\n    price: 0.9,\n  }),\n  connector({ evCpId: \"H\", locationId: \"L6\", price: null }),\n];\n\ndescribe(\"getEvChargingPriceRankings\", () => {\n  beforeEach(() => {\n    vi.mocked(getEvChargingSnapshot).mockResolvedValue({\n      observedAt: null,\n      records,\n    });\n  });\n\n  it(\"should rank AC locations cheapest first by their lowest price, ties by name\", async () => {\n    const rows = await getEvChargingPriceRankings({\n      powerRating: \"AC\",\n      order: \"cheapest\",\n    });\n\n    expect(rows.map((row) => [row.locationId, row.pricePerKwh])).toEqual([\n      [\"L1\", 0.65],\n      [\"L2\", 0.7],\n      [\"L5\", 0.9],\n    ]);\n    expect(rows[0]).toMatchObject({ connectors: 2, speedKw: 7.4 });\n  });\n\n  it(\"should rank priciest first using each location's highest price\", async () => {\n    const rows = await getEvChargingPriceRankings({\n      powerRating: \"AC\",\n      order: \"priciest\",\n      limit: 2,\n    });\n\n    expect(rows.map((row) => [row.locationId, row.pricePerKwh])).toEqual([\n      [\"L5\", 0.9],\n      [\"L2\", 0.7],\n    ]);\n  });\n\n  it(\"should only count connectors of the requested rating\", async () => {\n    const rows = await getEvChargingPriceRankings({\n      powerRating: \"DC\",\n      order: \"cheapest\",\n    });\n\n    expect(rows).toHaveLength(1);\n    expect(rows[0]).toMatchObject({\n      locationId: \"L3\",\n      pricePerKwh: 0.5,\n      speedKw: 120,\n      connectors: 2,\n    });\n  });\n\n  it(\"should filter by district\", async () => {\n    const rows = await getEvChargingPriceRankings({\n      powerRating: \"AC\",\n      order: \"cheapest\",\n      district: \"tampines-pasir-ris\",\n    });\n\n    expect(rows.map((row) => row.locationId)).toEqual([\"L5\"]);\n  });\n\n  it(\"should leave out $0.00 rates, which are placeholders in the feed\", async () => {\n    vi.mocked(getEvChargingSnapshot).mockResolvedValueOnce({\n      observedAt: null,\n      records: [\n        connector({ evCpId: \"A\", locationId: \"L1\", price: 0 }),\n        connector({ evCpId: \"B\", locationId: \"L2\", price: 0.6 }),\n      ],\n    });\n\n    const rows = await getEvChargingPriceRankings({\n      powerRating: \"AC\",\n      order: \"cheapest\",\n    });\n\n    expect(rows.map((row) => row.locationId)).toEqual([\"L2\"]);\n  });\n\n  it(\"should tolerate connectors without a speed\", async () => {\n    vi.mocked(getEvChargingSnapshot).mockResolvedValueOnce({\n      observedAt: null,\n      records: [connector({ evCpId: \"A\", chargingSpeedKw: null })],\n    });\n\n    const [row] = await getEvChargingPriceRankings({\n      powerRating: \"AC\",\n      order: \"cheapest\",\n    });\n\n    expect(row.speedKw).toBeNull();\n  });\n});\n"
};
const hidden = new Set(Object.keys(files).map((path) => relative(PKG, path)));
const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };

function run(command: string, cwd = "."): string {
  return execSync(command, { cwd, encoding: "utf8", env, stdio: "pipe", timeout: 600_000 });
}

// Per-test results of the unit project, keyed "<file> > <full name>".
function unitResults(): Map<string, string> {
  const out = `/tmp/vitest-${process.pid}-${Date.now()}.json`;
  try {
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false --reporter=json --outputFile=${out}`, PKG);
  } catch {}
  const report = JSON.parse(readFileSync(out, "utf8")) as {
    testResults: { name: string; assertionResults: { fullName: string; status: string }[] }[];
  };
  const results = new Map<string, string>();
  for (const file of report.testResults) {
    const path = relative(resolve(PKG), file.name);
    for (const test of file.assertionResults) results.set(`${path} > ${test.fullName}`, test.status);
  }
  return results;
}

// Pass-to-pass baseline: which unit tests pass on the untouched starter in
// this sandbox. Tests that cannot pass here (no Redis, unlicensed packages)
// are then not held against the agent.
let baseline = new Map<string, string>();
beforeAll(() => {
  // __agent_eval__/ is gitignored, and naming an ignored path makes git stash fail.
  const ours = ["EVAL.ts", "vitest.config.ts"].map((path) => `':(exclude)${path}'`).join(" ");
  const dirty = run(`git status --porcelain -- . ${ours}`).trim() !== "";
  if (dirty) run(`git stash push --include-untracked -q -- . ${ours}`);
  try {
    baseline = unitResults();
  } finally {
    if (dirty) run("git stash pop -q");
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}, 900_000);

test("upstream fix tests pass (fail-to-pass)", () => {
  try {
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false ${"\"src/app/(main)/(dashboard)/cars/electric-vehicles/charging/components/price-stats.test.ts\" \"src/queries/ev-charging/price-rankings.test.ts\""}`, PKG);
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string };
    throw new Error(`${e.stdout ?? ""}\n${e.stderr ?? ""}`.slice(-6000));
  }
}, 600_000);

test("tests that passed before still pass (pass-to-pass)", () => {
  expect(baseline.size).toBeGreaterThan(0);
  const after = unitResults();
  const broken = [...baseline]
    .filter(([key, status]) => status === "passed" && !hidden.has(key.split(" > ")[0]))
    .map(([key]) => key)
    .filter((key) => after.get(key) !== "passed");
  expect(broken).toEqual([]);
}, 600_000);

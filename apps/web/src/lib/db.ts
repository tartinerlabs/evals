import type { Record } from "@tartinerlabs/evals-runner/config.ts";
import { runs } from "@tartinerlabs/evals-runner/schema.ts";
import { asc, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { cacheLife, cacheTag } from "next/cache";

// Prompt-stripped attempt records pushed by `pnpm eval:push`. Remote-cached so
// entries survive deploys; eval:push expires the "runs" tag via /revalidate.
export async function records(experimentRunIds?: string[]): Promise<Record[]> {
  "use cache: remote";
  cacheLife("max");
  cacheTag("runs");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const rows = await drizzle({ connection: url, casing: "snake_case" })
    .select({ record: runs.record })
    .from(runs)
    .where(
      experimentRunIds
        ? inArray(runs.experimentRunId, experimentRunIds)
        : undefined,
    )
    .orderBy(asc(runs.startedAt));
  return rows.map(({ record }) => record);
}

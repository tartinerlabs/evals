import type { Record } from "@tartinerlabs/evals-runner/config.ts";
import { runs } from "@tartinerlabs/evals-runner/schema.ts";
import { asc, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { io } from "next/cache";

// Prompt-stripped attempt records pushed by `pnpm eval:push`.
export async function records(experimentRunIds?: string[]): Promise<Record[]> {
  await io();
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

export const percent = (rate: number | undefined) =>
  rate === undefined ? "unavailable" : `${(rate * 100).toFixed(1)}%`;

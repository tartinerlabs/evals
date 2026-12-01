import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { Record } from "./config.ts";

// One row per attempt, pushed by `pnpm eval:push`. `record` is the full
// attempt with prompt text replaced by hashes (see `strip()` in history.ts).
export const runs = pgTable(
  "runs",
  {
    id: uuid().primaryKey(),
    experimentRunId: uuid().notNull(),
    experimentId: text().notNull(),
    taskId: text().notNull(),
    setupId: text().notNull(),
    model: text().notNull(),
    status: text().notNull(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    record: jsonb().$type<Record>().notNull(),
  },
  (table) => [
    index().on(table.experimentRunId),
    index().on(table.startedAt.desc()),
  ],
);

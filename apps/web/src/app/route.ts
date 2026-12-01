import { protocol } from "@tartinerlabs/evals-runner/history.ts";
import { report } from "@tartinerlabs/evals-runner/report.ts";
import { records } from "@/lib/db";

// Same page as `pnpm eval:report`, built from the records in Neon.
export async function GET() {
  return new Response(report(await records(), protocol), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

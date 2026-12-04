import type { ExperimentConfig } from "@vercel/agent-eval";
import { base, mine } from "../lib/shared.ts";

export default { ...base, setup: mine } satisfies ExperimentConfig;

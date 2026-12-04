import type { RunCompleteHook } from "@vercel/agent-eval";

type Generation = {
  total_cost: number;
  is_byok?: boolean;
  market_cost?: number;
  upstream_inference_cost?: number;
};

// Same lookup as the runner's claude.local.ts: each assistant message ID in a
// Claude Code transcript is an AI Gateway generation ID. The cost is the billed
// cost, or the market (list) cost for BYOK requests, which the gateway bills at $0.
async function lookup(id: string, token: string): Promise<Generation> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const response = await fetch(
      `https://ai-gateway.vercel.sh/v1/generation?id=${id}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.ok)
      return ((await response.json()) as { data: Generation }).data;
    if (response.status !== 404)
      throw new Error(`generation lookup failed: ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`generation not found: ${id}`);
}

export const gatewayCost: RunCompleteHook = async ({ runData }) => {
  const token = process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN;
  const ids = new Set<string>();
  for (const line of (runData.transcript ?? "").split("\n")) {
    try {
      const id = JSON.parse(line)?.message?.id;
      if (typeof id === "string" && id.startsWith("gen_")) ids.add(id);
    } catch {}
  }
  if (!token || ids.size === 0) return;
  try {
    const generations = await Promise.all(
      [...ids].map((id) => lookup(id, token)),
    );
    const usd = generations.reduce(
      (total, g) =>
        total +
        (g.is_byok
          ? (g.market_cost ?? g.upstream_inference_cost ?? 0)
          : g.total_cost),
      0,
    );
    const kind = generations.some((g) => g.is_byok) ? "estimated" : "actual";
    return {
      ...runData,
      result: {
        ...runData.result,
        gatewayCost: { usd, kind, generations: generations.length },
      },
    };
  } catch (error) {
    console.error(`gateway cost lookup failed: ${String(error)}`);
  }
};

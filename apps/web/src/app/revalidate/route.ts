import { revalidateTag } from "next/cache";

// Called by `pnpm eval:push` after writing to Neon, so new results show up on
// the next request instead of waiting out the cached records().
export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("Unauthorized", { status: 401 });
  revalidateTag("runs", { expire: 0 });
  return Response.json({ revalidated: true });
}

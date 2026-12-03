import { app } from "../../../../server/composition-root.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const { kind } = await ctx.params;
  const run = app().runDemo(kind, new URL(req.url).origin);
  if (!run) return Response.json({ error: "unknown_demo" }, { status: 404 });
  const result = await run;
  return Response.json(result, { status: result.status === 200 ? 200 : 502 });
}

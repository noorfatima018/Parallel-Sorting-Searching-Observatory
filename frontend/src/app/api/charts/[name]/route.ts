import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";

const ALLOWED_CHARTS = new Set([
  "sort_time_vs_size.png",
  "sort_speedup_vs_workers.png",
  "sort_efficiency_vs_workers.png",
  "search_comparison.png",
  "optimization_analysis.png",
]);

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ name: string }> }
) {
  const { name } = await context.params;
  if (!ALLOWED_CHARTS.has(name)) {
    return NextResponse.json({ error: "Chart not found" }, { status: 404 });
  }

  try {
    const imgPath = path.resolve(process.cwd(), "..", "results", name);
    const buffer = await fs.readFile(imgPath);
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Chart file unavailable" }, { status: 404 });
  }
}

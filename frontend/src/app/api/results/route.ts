import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";

const NUMERIC_FIELDS = new Set([
  "size",
  "workers",
  "chunks_per_worker",
  "mean_time_s",
  "min_time_s",
  "std_time_s",
  "seq_baseline_s",
  "speedup",
  "efficiency",
]);

function parseCsv(content: string): Record<string, string | number>[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const values = line.split(",");
    const row: Record<string, string | number> = {};
    headers.forEach((h, idx) => {
      const raw = values[idx] ?? "";
      row[h] = NUMERIC_FIELDS.has(h) ? Number(raw) : raw;
    });
    return row;
  });
}

async function readIfExists(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch {
    return null;
  }
}

export async function GET() {
  const resultsDir = path.resolve(process.cwd(), "..", "results");

  const [sysRaw, sortRaw, searchRaw, optRaw] = await Promise.all([
    readIfExists(path.join(resultsDir, "system_info.json")),
    readIfExists(path.join(resultsDir, "sort_benchmarks.csv")),
    readIfExists(path.join(resultsDir, "search_benchmarks.csv")),
    readIfExists(path.join(resultsDir, "optimization_benchmarks.csv")),
  ]);

  return NextResponse.json({
    systemInfo: sysRaw ? JSON.parse(sysRaw) : null,
    sortBenchmarks: sortRaw ? parseCsv(sortRaw) : [],
    searchBenchmarks: searchRaw ? parseCsv(searchRaw) : [],
    optimizationBenchmarks: optRaw ? parseCsv(optRaw) : [],
  });
}

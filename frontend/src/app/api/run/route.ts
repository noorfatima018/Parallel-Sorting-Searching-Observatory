import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import path from "node:path";

const ALLOWED_DISTRIBUTIONS = new Set(["random", "sorted", "reverse"]);
const ALLOWED_STRATEGIES = new Set(["pairwise", "kway"]);
const ALLOWED_POOL_MODES = new Set(["warm", "cold"]);
const ALLOWED_TARGET_MODES = new Set([
  "present_first",
  "present_middle",
  "present_last",
  "present_random",
  "absent",
]);
const ALLOWED_SEARCH_MODES = new Set(["shm", "warm", "cold"]);

function runPythonRunner(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("python", args, { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";

    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error("Experiment timed out after 60 seconds."));
    }, 60_000);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(stderr.trim() || `Python exited with code ${code}`));
      }
    });
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const projectRoot = path.resolve(process.cwd(), "..");
    const workers = Math.min(16, Math.max(1, Math.trunc(Number(body.workers) || 4)));
    const cpw = Math.min(8, Math.max(1, Math.trunc(Number(body.cpw) || 1)));

    let args: string[];
    if (body.operation === "sort") {
      const size = Math.min(1_000_000, Math.max(100, Math.trunc(Number(body.size) || 100_000)));
      const distribution = ALLOWED_DISTRIBUTIONS.has(body.distribution)
        ? body.distribution
        : "random";
      const strategy = ALLOWED_STRATEGIES.has(body.strategy) ? body.strategy : "pairwise";
      const poolMode = ALLOWED_POOL_MODES.has(body.poolMode) ? body.poolMode : "warm";

      args = [
        "-m",
        "src.web_runner",
        "sort",
        "--size",
        String(size),
        "--workers",
        String(workers),
        "--distribution",
        distribution,
        "--strategy",
        strategy,
        "--cpw",
        String(cpw),
        "--pool-mode",
        poolMode,
      ];
    } else if (body.operation === "search") {
      const size = Math.min(3_000_000, Math.max(100, Math.trunc(Number(body.size) || 500_000)));
      const targetMode = ALLOWED_TARGET_MODES.has(body.targetMode)
        ? body.targetMode
        : "absent";
      const searchMode = ALLOWED_SEARCH_MODES.has(body.searchMode)
        ? body.searchMode
        : "shm";

      args = [
        "-m",
        "src.web_runner",
        "search",
        "--size",
        String(size),
        "--workers",
        String(workers),
        "--target-mode",
        targetMode,
        "--search-mode",
        searchMode,
        "--cpw",
        String(cpw),
      ];
    } else {
      return NextResponse.json({ error: "Invalid operation." }, { status: 400 });
    }

    const rawJson = await runPythonRunner(args, projectRoot);
    return NextResponse.json(JSON.parse(rawJson));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to run experiment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import path from "node:path";

export async function POST() {
  const projectRoot = path.resolve(process.cwd(), "..");
  const startedAt = Date.now();

  return new Promise<NextResponse>((resolve) => {
    const child = spawn("python", ["-m", "src.benchmark", "--verify-only"], {
      cwd: projectRoot,
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";

    const timeout = setTimeout(() => {
      child.kill();
      resolve(
        NextResponse.json(
          { passed: false, durationMs: Date.now() - startedAt, output: "Verification timed out." },
          { status: 504 }
        )
      );
    }, 60_000);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      resolve(
        NextResponse.json({
          passed: code === 0,
          durationMs: Date.now() - startedAt,
          output: (stdout + "\n" + stderr).trim(),
        })
      );
    });
  });
}

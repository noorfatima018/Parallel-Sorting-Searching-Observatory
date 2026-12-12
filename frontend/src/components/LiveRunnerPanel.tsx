"use client";

import React, { useState } from "react";
import type { LiveExperimentResult } from "@/lib/types";

export default function LiveRunnerPanel() {
  const [operation, setOperation] = useState<"sort" | "search">("sort");
  const [size, setSize] = useState<number>(100_000);
  const [workers, setWorkers] = useState<number>(4);
  const [cpw, setCpw] = useState<number>(1);

  const [distribution, setDistribution] = useState<"random" | "sorted" | "reverse">("random");
  const [strategy, setStrategy] = useState<"pairwise" | "kway">("pairwise");
  const [poolMode, setPoolMode] = useState<"warm" | "cold">("warm");

  const [targetMode, setTargetMode] = useState<
    "absent" | "present_first" | "present_middle" | "present_last" | "present_random"
  >("absent");
  const [searchMode, setSearchMode] = useState<"shm" | "warm" | "cold">("shm");

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LiveExperimentResult | null>(null);
  const [history, setHistory] = useState<LiveExperimentResult[]>([]);

  const [verifying, setVerifying] = useState(false);
  const [verifyReport, setVerifyReport] = useState<{
    passed: boolean;
    durationMs: number;
    output: string;
  } | null>(null);

  async function handleRunExperiment() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          operation === "sort"
            ? { operation, size, workers, cpw, distribution, strategy, poolMode }
            : { operation, size, workers, cpw, targetMode, searchMode }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Execution failed");
      }
      setResult(data);
      setHistory((prev) => [data, ...prev].slice(0, 8));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRunning(false);
    }
  }

  async function handleRunVerify() {
    setVerifying(true);
    try {
      const res = await fetch("/api/verify", { method: "POST" });
      const data = await res.json();
      setVerifyReport(data);
    } catch (err) {
      setVerifyReport({
        passed: false,
        durationMs: 0,
        output: err instanceof Error ? err.message : "Verification request failed",
      });
    } finally {
      setVerifying(false);
    }
  }

  const sizeOptions =
    operation === "sort"
      ? [20_000, 50_000, 100_000, 250_000, 500_000]
      : [100_000, 250_000, 500_000, 1_000_000, 2_000_000];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Configuration Card */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Live Multi-Core Runner
            </h3>
            <div className="flex rounded-lg bg-slate-100 p-1 border border-slate-200">
              {(["sort", "search"] as const).map((op) => (
                <button
                  key={op}
                  onClick={() => {
                    setOperation(op);
                    setSize(op === "sort" ? 100_000 : 500_000);
                  }}
                  className={`rounded-md px-3 py-1 text-xs font-semibold capitalize transition ${
                    operation === op
                      ? "bg-sky-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {op}
                </button>
              ))}
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Executes real Python <code className="text-sky-700 font-semibold">ProcessPoolExecutor</code>{" "}
            workers on your CPU and compares against the sequential baseline in real time.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Dataset Size (N)
              </label>
              <select
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {sizeOptions.map((s) => (
                  <option key={s} value={s}>
                    {s.toLocaleString()}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Worker Processes (P)
              </label>
              <select
                value={workers}
                onChange={(e) => setWorkers(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {[1, 2, 4, 8].map((w) => (
                  <option key={w} value={w}>
                    {w} {w === 1 ? "Worker" : "Workers"}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Chunks per Worker
              </label>
              <select
                value={cpw}
                onChange={(e) => setCpw(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {[1, 2, 4].map((c) => (
                  <option key={c} value={c}>
                    {c}x ({workers * c} chunks)
                  </option>
                ))}
              </select>
            </div>

            {operation === "sort" ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Distribution
                  </label>
                  <select
                    value={distribution}
                    onChange={(e) =>
                      setDistribution(e.target.value as "random" | "sorted" | "reverse")
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="random">Random</option>
                    <option value="sorted">Sorted</option>
                    <option value="reverse">Reverse Sorted</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Merge Strategy
                  </label>
                  <select
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value as "pairwise" | "kway")}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="pairwise">Pairwise Tree Merge</option>
                    <option value="kway">K-Way Heap Merge</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Pool Lifecycle
                  </label>
                  <select
                    value={poolMode}
                    onChange={(e) => setPoolMode(e.target.value as "warm" | "cold")}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="warm">Warm Pool (Amortized)</option>
                    <option value="cold">Cold Pool (w/ Spawn)</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Search Mode (IPC)
                  </label>
                  <select
                    value={searchMode}
                    onChange={(e) => setSearchMode(e.target.value as "shm" | "warm" | "cold")}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="shm">SharedMemory (Zero-Pickle)</option>
                    <option value="warm">Warm Pool (Pickled)</option>
                    <option value="cold">Cold Pool (w/ Spawn)</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Target Key Location
                  </label>
                  <select
                    value={targetMode}
                    onChange={(e) =>
                      setTargetMode(
                        e.target.value as
                          | "absent"
                          | "present_first"
                          | "present_middle"
                          | "present_last"
                          | "present_random"
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    <option value="absent">Absent (Worst-Case Full Scan)</option>
                    <option value="present_first">Present at Head (Index 0)</option>
                    <option value="present_middle">Present at Middle (N / 2)</option>
                    <option value="present_last">Present at Tail (N - 1)</option>
                    <option value="present_random">Present at Random Index</option>
                  </select>
                </div>
              </>
            )}
          </div>

          <button
            onClick={handleRunExperiment}
            disabled={running}
            className="w-full rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-sky-700 disabled:opacity-50"
          >
            {running
              ? "Running Python Worker Processes..."
              : `Run Live Parallel ${operation === "sort" ? "Sort" : "Search"}`}
          </button>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Automated Verification Suite Runner */}
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Edge-Case Correctness Suite
              </span>
              <button
                onClick={handleRunVerify}
                disabled={verifying}
                className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
              >
                {verifying ? "Verifying..." : "Run --verify-only"}
              </button>
            </div>
            {verifyReport && (
              <div
                className={`rounded-lg border p-3 text-xs font-mono ${
                  verifyReport.passed
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-800"
                }`}
              >
                <div className="font-semibold mb-1">
                  {verifyReport.passed ? "PASS" : "FAIL"} (
                  {(verifyReport.durationMs / 1000).toFixed(2)}s)
                </div>
                <pre className="whitespace-pre-wrap text-[11px]">{verifyReport.output}</pre>
              </div>
            )}
          </div>
        </div>

        {/* Live Result Output */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Execution Telemetry &amp; Decomposition
            </h3>
            {result && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                  result.correct
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-rose-50 text-rose-700 border-rose-200"
                }`}
              >
                {result.correct ? "Assertion Parity: PASS" : "Assertion Parity: FAIL"}
              </span>
            )}
          </div>

          {!result ? (
            <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500">
              Choose parameters on the left and click Run to see live multi-core timing and chunk splits.
            </div>
          ) : (
            <div className="space-y-5">
              {/* 4 Metric Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Sequential Time</div>
                  <div className="mt-1 text-lg font-bold font-mono text-slate-900">
                    {result.seq_time_s < 0.1
                      ? `${(result.seq_time_s * 1000).toFixed(2)} ms`
                      : `${result.seq_time_s.toFixed(4)} s`}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Parallel (P={result.workers})</div>
                  <div className="mt-1 text-lg font-bold font-mono text-sky-600">
                    {result.par_time_s < 0.1
                      ? `${(result.par_time_s * 1000).toFixed(2)} ms`
                      : `${result.par_time_s.toFixed(4)} s`}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Speedup (S)</div>
                  <div
                    className={`mt-1 text-lg font-bold font-mono ${
                      result.speedup >= 1 ? "text-emerald-600" : "text-amber-600"
                    }`}
                  >
                    {result.speedup.toFixed(2)}x
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Efficiency (E)</div>
                  <div className="mt-1 text-lg font-bold font-mono text-violet-600">
                    {(result.efficiency * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Time Comparison Bars */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Wall-Clock Comparison
                </div>
                {(() => {
                  const maxT = Math.max(result.seq_time_s, result.par_time_s, 0.0001);
                  return (
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center gap-3">
                        <span className="w-24 text-slate-600">Sequential</span>
                        <div className="flex-1 h-4 rounded bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-slate-700"
                            style={{ width: `${(result.seq_time_s / maxT) * 100}%` }}
                          />
                        </div>
                        <span className="w-20 text-right font-mono text-slate-800">
                          {(result.seq_time_s * 1000).toFixed(1)} ms
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="w-24 font-medium text-sky-600">
                          Parallel P={result.workers}
                        </span>
                        <div className="flex-1 h-4 rounded bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-sky-600"
                            style={{ width: `${(result.par_time_s / maxT) * 100}%` }}
                          />
                        </div>
                        <span className="w-20 text-right font-mono text-sky-700">
                          {(result.par_time_s * 1000).toFixed(1)} ms
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Data Decomposition Chunks */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Worker Data Decomposition ({result.chunks.length} balanced chunks)
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {result.chunks.map((c) => (
                    <div
                      key={c.chunk_id}
                      className={`rounded-lg border p-2 text-[11px] font-mono ${
                        c.hit
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                          : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      <div className="flex justify-between font-semibold">
                        <span>Chunk #{c.chunk_id}</span>
                        {c.hit && <span className="text-emerald-700">HIT</span>}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        [{c.start.toLocaleString()}..{c.end.toLocaleString()})
                      </div>
                      <div className="text-slate-500">{c.length.toLocaleString()} items</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Operation Specific Details */}
              {result.operation === "sort" ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-slate-500 mb-1">Input Preview (first 10)</div>
                    <div className="font-mono text-slate-800">
                      [{result.input_preview.join(", ")}]
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-slate-500 mb-1">Sorted Output Preview (first 10)</div>
                    <div className="font-mono text-emerald-700">
                      [{result.output_preview.join(", ")}]
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                  <div>
                    <div className="text-slate-500 font-sans">Target Key</div>
                    <div className="text-slate-900">{result.target_value}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Seq Index</div>
                    <div className="text-slate-900">{result.seq_index}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Parallel Index</div>
                    <div className="text-sky-600 font-semibold">{result.par_index}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 font-sans">Binary (Sorted)</div>
                    <div className="text-emerald-600">
                      {(result.binary_time_s * 1000).toFixed(4)} ms
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live Run History */}
      {history.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h4 className="text-sm font-semibold text-slate-900 mb-3">
            Session Live Run History
          </h4>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4">Op</th>
                  <th className="py-2 pr-4">N</th>
                  <th className="py-2 pr-4">Workers</th>
                  <th className="py-2 pr-4">Mode</th>
                  <th className="py-2 pr-4">T_seq</th>
                  <th className="py-2 pr-4">T_par</th>
                  <th className="py-2 pr-4">Speedup</th>
                  <th className="py-2 pr-4">Efficiency</th>
                  <th className="py-2">Verified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {history.map((h, i) => (
                  <tr key={i} className="text-slate-800">
                    <td className="py-2 pr-4 font-sans capitalize">{h.operation}</td>
                    <td className="py-2 pr-4">{h.size.toLocaleString()}</td>
                    <td className="py-2 pr-4">P={h.workers}</td>
                    <td className="py-2 pr-4 font-sans text-slate-500">
                      {h.operation === "sort"
                        ? `${h.strategy} (${h.pool_mode})`
                        : `${h.search_mode} (${h.target_mode})`}
                    </td>
                    <td className="py-2 pr-4">{(h.seq_time_s * 1000).toFixed(1)} ms</td>
                    <td className="py-2 pr-4 text-sky-600">
                      {(h.par_time_s * 1000).toFixed(1)} ms
                    </td>
                    <td className="py-2 pr-4 font-semibold text-emerald-600">
                      {h.speedup.toFixed(2)}x
                    </td>
                    <td className="py-2 pr-4">{(h.efficiency * 100).toFixed(1)}%</td>
                    <td className="py-2 font-semibold text-emerald-700">
                      {h.correct ? "PASS" : "FAIL"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

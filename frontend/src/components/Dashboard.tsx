"use client";

import React, { useEffect, useState } from "react";
import type { BenchmarkResultsPayload } from "@/lib/types";
import InteractiveCharts from "./InteractiveCharts";
import LiveRunnerPanel from "./LiveRunnerPanel";

type TabId = "overview" | "live" | "tables" | "figures";

const REPORT_FIGURES = [
  {
    file: "sort_time_vs_size.png",
    title: "Execution Time vs. Dataset Size",
    caption: "Sequential vs. Parallel Warm (P=1, 2, 4, 8)",
  },
  {
    file: "sort_speedup_vs_workers.png",
    title: "Speedup vs. Worker Count",
    caption: "Warm Pool scaling & Cold Spawn vs. Ideal S=P",
  },
  {
    file: "sort_efficiency_vs_workers.png",
    title: "Efficiency vs. Worker Count",
    caption: "Parallel Efficiency E = S / P across dataset sizes",
  },
  {
    file: "search_comparison.png",
    title: "Parallel Search: IPC & Spawn Overhead",
    caption: "Cold Spawn vs. Warm Pickling vs. Zero-Copy SharedMemory",
  },
  {
    file: "optimization_analysis.png",
    title: "Optimization Factors",
    caption: "Pairwise vs. K-Way merge & chunk granularity sweep",
  },
];

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [data, setData] = useState<BenchmarkResultsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tableFilter, setTableFilter] = useState<"sort" | "search" | "opt">("sort");

  async function loadResults() {
    setLoading(true);
    try {
      const res = await fetch("/api/results", { cache: "no-store" });
      const json = await res.json();
      setData(json);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    fetch("/api/results", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (active) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const sortRows = data?.sortBenchmarks ?? [];
  const searchRows = data?.searchBenchmarks ?? [];
  const optRows = data?.optimizationBenchmarks ?? [];
  const sys = data?.systemInfo;

  const peakSort = sortRows
    .filter((r) => r.mode === "parallel_warm")
    .reduce((best, r) => (r.speedup > (best?.speedup ?? 0) ? r : best), sortRows[0]);

  const peakSearchShm = searchRows
    .filter((r) => r.mode === "parallel_shm")
    .reduce((best, r) => (r.speedup > (best?.speedup ?? 0) ? r : best), searchRows[0]);

  const sort500kP4 = sortRows.find(
    (r) => r.size === 500_000 && r.mode === "parallel_warm" && r.workers === 4
  );
  const sort500kColdP4 = sortRows.find(
    (r) => r.size === 500_000 && r.mode === "parallel_cold" && r.workers === 4
  );

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 border border-sky-200">
                CS-424 · Topic 4
              </span>
              <span className="text-xs text-slate-500">
                Parallel &amp; Distributed Computing
              </span>
            </div>
            <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              Parallel Sorting &amp; Searching Observatory
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sys && (
              <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 font-mono">
                <span>Python {sys.python_version}</span>
                <span className="text-slate-300">|</span>
                <span>{sys.logical_cores} Logical Cores</span>
                <span className="text-slate-300">|</span>
                <span>{sys.multiprocessing_start_method}</span>
              </div>
            )}
            <button
              onClick={loadResults}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              Refresh CSVs
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl gap-1 px-4 sm:px-6 overflow-x-auto">
          {(
            [
              ["overview", "Overview & Charts"],
              ["live", "Live Execution Lab"],
              ["tables", "Benchmark CSV Tables"],
              ["figures", "Report PNG Figures"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                activeTab === id
                  ? "border-sky-600 text-sky-600"
                  : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {/* KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Peak Sort Speedup</div>
            <div className="mt-1 text-2xl font-bold font-mono text-emerald-600">
              {peakSort ? `${peakSort.speedup.toFixed(2)}x` : "—"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {peakSort
                ? `N=${peakSort.size.toLocaleString()}, P=${peakSort.workers} (E=${peakSort.efficiency.toFixed(2)})`
                : "No data"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">500k Sort (P=4 Warm)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-sky-600">
              {sort500kP4 ? `${sort500kP4.mean_time_s.toFixed(3)}s` : "—"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {sort500kP4
                ? `Speedup ${sort500kP4.speedup.toFixed(2)}x · Efficiency ${(sort500kP4.efficiency * 100).toFixed(0)}%`
                : "No data"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Peak Search Speedup (SHM)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-violet-600">
              {peakSearchShm ? `${peakSearchShm.speedup.toFixed(2)}x` : "—"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {peakSearchShm
                ? `N=${peakSearchShm.size.toLocaleString()}, P=${peakSearchShm.workers} (${(peakSearchShm.mean_time_s * 1000).toFixed(1)} ms)`
                : "No data"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">Cold Spawn Penalty (P=4)</div>
            <div className="mt-1 text-2xl font-bold font-mono text-amber-600">
              {sort500kColdP4 && sort500kP4
                ? `+${(sort500kColdP4.mean_time_s - sort500kP4.mean_time_s).toFixed(2)}s`
                : "—"}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Windows spawn latency amortized by warm pools
            </div>
          </div>
        </section>

        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-12 text-center text-sm text-slate-500">
            Loading benchmark telemetry from results/...
          </div>
        ) : activeTab === "overview" ? (
          <InteractiveCharts
            sortRows={sortRows}
            searchRows={searchRows}
            optRows={optRows}
          />
        ) : activeTab === "live" ? (
          <LiveRunnerPanel />
        ) : activeTab === "tables" ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Generated Benchmark CSV Datasets
              </h2>
              <div className="flex gap-2">
                {(
                  [
                    ["sort", "sort_benchmarks.csv"],
                    ["search", "search_benchmarks.csv"],
                    ["opt", "optimization_benchmarks.csv"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    onClick={() => setTableFilter(k)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-mono transition ${
                      tableFilter === k
                        ? "bg-sky-600 text-white font-semibold"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              {tableFilter === "sort" && (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Mode</th>
                      <th className="py-2 pr-4">Size</th>
                      <th className="py-2 pr-4">Workers</th>
                      <th className="py-2 pr-4">Mean (s)</th>
                      <th className="py-2 pr-4">Min (s)</th>
                      <th className="py-2 pr-4">Std (s)</th>
                      <th className="py-2 pr-4">Speedup</th>
                      <th className="py-2">Efficiency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {sortRows.map((r, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="py-2 pr-4 font-sans text-slate-800">{r.mode}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.size.toLocaleString()}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.workers}</td>
                        <td className="py-2 pr-4 text-slate-900">{r.mean_time_s.toFixed(4)}</td>
                        <td className="py-2 pr-4 text-slate-500">{r.min_time_s.toFixed(4)}</td>
                        <td className="py-2 pr-4 text-slate-500">{r.std_time_s.toFixed(4)}</td>
                        <td className="py-2 pr-4 font-semibold text-emerald-600">
                          {r.speedup.toFixed(2)}x
                        </td>
                        <td className="py-2 text-sky-600">{r.efficiency.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tableFilter === "search" && (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Mode</th>
                      <th className="py-2 pr-4">Size</th>
                      <th className="py-2 pr-4">Workers</th>
                      <th className="py-2 pr-4">Mean (ms)</th>
                      <th className="py-2 pr-4">Min (ms)</th>
                      <th className="py-2 pr-4">Speedup</th>
                      <th className="py-2">Efficiency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {searchRows.map((r, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="py-2 pr-4 font-sans text-slate-800">{r.mode}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.size.toLocaleString()}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.workers}</td>
                        <td className="py-2 pr-4 text-slate-900">
                          {(r.mean_time_s * 1000).toFixed(3)}
                        </td>
                        <td className="py-2 pr-4 text-slate-500">
                          {(r.min_time_s * 1000).toFixed(3)}
                        </td>
                        <td className="py-2 pr-4 font-semibold text-emerald-600">
                          {r.speedup.toFixed(2)}x
                        </td>
                        <td className="py-2 text-sky-600">{r.efficiency.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {tableFilter === "opt" && (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4">Experiment</th>
                      <th className="py-2 pr-4">Parameter</th>
                      <th className="py-2 pr-4">Workers</th>
                      <th className="py-2 pr-4">Seq Baseline (s)</th>
                      <th className="py-2 pr-4">Parallel Mean (s)</th>
                      <th className="py-2 pr-4">Speedup</th>
                      <th className="py-2">Efficiency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {optRows.map((r, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="py-2 pr-4 font-sans text-slate-800">{r.experiment}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.parameter}</td>
                        <td className="py-2 pr-4 text-slate-700">{r.workers}</td>
                        <td className="py-2 pr-4 text-slate-500">{r.seq_baseline_s.toFixed(4)}</td>
                        <td className="py-2 pr-4 text-slate-900">{r.mean_time_s.toFixed(4)}</td>
                        <td className="py-2 pr-4 font-semibold text-emerald-600">
                          {r.speedup.toFixed(2)}x
                        </td>
                        <td className="py-2 text-sky-600">{r.efficiency.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {REPORT_FIGURES.map((fig) => (
              <div
                key={fig.file}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{fig.title}</h3>
                  <p className="text-xs text-slate-500">{fig.caption}</p>
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-100 bg-white p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/charts/${fig.file}`}
                    alt={fig.title}
                    className="w-full h-auto"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

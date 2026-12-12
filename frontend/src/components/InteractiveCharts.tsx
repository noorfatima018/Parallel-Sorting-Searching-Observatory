"use client";

import React, { useState } from "react";
import type {
  OptimizationBenchmarkRow,
  SearchBenchmarkRow,
  SortBenchmarkRow,
} from "@/lib/types";

interface InteractiveChartsProps {
  sortRows: SortBenchmarkRow[];
  searchRows: SearchBenchmarkRow[];
  optRows: OptimizationBenchmarkRow[];
}

interface Series {
  label: string;
  color: string;
  dashed?: boolean;
  points: { x: number; y: number }[];
}

function SvgLineChart({
  title,
  subtitle,
  xLabel,
  yLabel,
  series,
  formatX = (v) => String(v),
  formatY = (v) => v.toFixed(2),
}: {
  title: string;
  subtitle: string;
  xLabel: string;
  yLabel: string;
  series: Series[];
  formatX?: (v: number) => string;
  formatY?: (v: number) => string;
}) {
  const [hovered, setHovered] = useState<{
    label: string;
    x: number;
    y: number;
    px: number;
    py: number;
    color: string;
  } | null>(null);

  const allPoints = series.flatMap((s) => s.points);
  if (allPoints.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500 shadow-xs">
        No chart data available.
      </div>
    );
  }

  const width = 560;
  const height = 290;
  const pad = { top: 20, right: 20, bottom: 42, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const xs = Array.from(new Set(allPoints.map((p) => p.x))).sort((a, b) => a - b);
  const minX = xs[0];
  const maxX = xs[xs.length - 1] === minX ? minX + 1 : xs[xs.length - 1];
  const maxYRaw = Math.max(...allPoints.map((p) => p.y), 0.1);
  const maxY = maxYRaw * 1.12;

  const toPx = (x: number) => pad.left + ((x - minX) / (maxX - minX)) * plotW;
  const toPy = (y: number) => pad.top + plotH - (y / maxY) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxY * t);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible">
          {yTicks.map((tick, i) => {
            const y = toPy(tick);
            return (
              <g key={i}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={width - pad.right}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {formatY(tick)}
                </text>
              </g>
            );
          })}

          {xs.map((xVal) => {
            const px = toPx(xVal);
            return (
              <g key={xVal}>
                <line
                  x1={px}
                  y1={pad.top}
                  x2={px}
                  y2={height - pad.bottom}
                  stroke="#f1f5f9"
                />
                <text
                  x={px}
                  y={height - pad.bottom + 16}
                  textAnchor="middle"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {formatX(xVal)}
                </text>
              </g>
            );
          })}

          <line
            x1={pad.left}
            y1={height - pad.bottom}
            x2={width - pad.right}
            y2={height - pad.bottom}
            stroke="#94a3b8"
          />
          <line
            x1={pad.left}
            y1={pad.top}
            x2={pad.left}
            y2={height - pad.bottom}
            stroke="#94a3b8"
          />

          {series.map((s) => {
            const sortedPts = [...s.points].sort((a, b) => a.x - b.x);
            const pathD = sortedPts
              .map((pt, i) => `${i === 0 ? "M" : "L"} ${toPx(pt.x)} ${toPy(pt.y)}`)
              .join(" ");

            return (
              <g key={s.label}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.dashed ? 1.8 : 2.4}
                  strokeDasharray={s.dashed ? "5 4" : undefined}
                />
                {!s.dashed &&
                  sortedPts.map((pt) => {
                    const px = toPx(pt.x);
                    const py = toPy(pt.y);
                    return (
                      <circle
                        key={`${s.label}-${pt.x}`}
                        cx={px}
                        cy={py}
                        r={4.2}
                        fill={s.color}
                        stroke="#ffffff"
                        strokeWidth={1.5}
                        className="cursor-pointer transition-transform hover:scale-125"
                        onMouseEnter={() =>
                          setHovered({
                            label: s.label,
                            x: pt.x,
                            y: pt.y,
                            px,
                            py,
                            color: s.color,
                          })
                        }
                        onMouseLeave={() => setHovered(null)}
                      />
                    );
                  })}
              </g>
            );
          })}

          <text
            x={pad.left + plotW / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-600 text-[11px]"
          >
            {xLabel}
          </text>
          <text
            x={14}
            y={pad.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
            className="fill-slate-600 text-[11px]"
          >
            {yLabel}
          </text>

          {hovered && (
            <g
              transform={`translate(${Math.min(hovered.px + 10, width - 165)}, ${Math.max(
                hovered.py - 40,
                12
              )})`}
            >
              <rect
                width={156}
                height={38}
                rx={6}
                fill="#ffffff"
                stroke={hovered.color}
                strokeWidth={1.2}
              />
              <text x={8} y={15} className="fill-slate-900 text-[10px] font-semibold">
                {hovered.label}
              </text>
              <text x={8} y={29} className="fill-slate-600 text-[10px] font-mono">
                {formatX(hovered.x)} → {formatY(hovered.y)}
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="mt-3 flex flex-wrap gap-3">
        {series.map((s) => (
          <div key={s.label} className="flex items-center gap-1.5 text-xs text-slate-700">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: s.color }}
            />
            <span>{s.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function InteractiveCharts({
  sortRows,
  searchRows,
  optRows,
}: InteractiveChartsProps) {
  const [workerMetric, setWorkerMetric] = useState<"speedup" | "efficiency">("speedup");
  const [showColdSearch, setShowColdSearch] = useState(false);

  const sortSizes = Array.from(new Set(sortRows.map((r) => r.size))).sort((a, b) => a - b);
  const sortWorkers = Array.from(
    new Set(sortRows.filter((r) => r.mode !== "sequential").map((r) => r.workers))
  ).sort((a, b) => a - b);

  const colors = ["#0284c7", "#059669", "#d97706", "#dc2626", "#7c3aed"];

  const sortTimeSeries: Series[] = [
    {
      label: "Sequential",
      color: "#0f172a",
      points: sortRows
        .filter((r) => r.mode === "sequential")
        .map((r) => ({ x: r.size, y: r.mean_time_s })),
    },
    ...sortWorkers.map((p, idx) => ({
      label: `Parallel Warm (P=${p})`,
      color: colors[idx % colors.length],
      points: sortRows
        .filter((r) => r.mode === "parallel_warm" && r.workers === p)
        .map((r) => ({ x: r.size, y: r.mean_time_s })),
    })),
  ];

  const workerScalingSeries: Series[] = [
    ...sortSizes.map((sz, idx) => ({
      label: `Warm N=${(sz / 1000).toFixed(0)}k`,
      color: colors[idx % colors.length],
      points: sortRows
        .filter((r) => r.size === sz && r.mode === "parallel_warm")
        .map((r) => ({
          x: r.workers,
          y: workerMetric === "speedup" ? r.speedup : r.efficiency,
        })),
    })),
    {
      label:
        workerMetric === "speedup" ? "Ideal Linear (S=P)" : "Ideal Efficiency (E=1.0)",
      color: "#94a3b8",
      dashed: true,
      points: sortWorkers.map((p) => ({
        x: p,
        y: workerMetric === "speedup" ? p : 1.0,
      })),
    },
  ];

  const searchModes: {
    mode: SearchBenchmarkRow["mode"];
    workers: number;
    label: string;
    color: string;
  }[] = [
    { mode: "sequential_linear", workers: 1, label: "Sequential Linear", color: "#0f172a" },
    { mode: "parallel_warm", workers: 4, label: "Warm Pickling (P=4)", color: "#d97706" },
    { mode: "parallel_shm", workers: 2, label: "SharedMemory (P=2)", color: "#0284c7" },
    { mode: "parallel_shm", workers: 4, label: "SharedMemory (P=4)", color: "#059669" },
  ];
  if (showColdSearch) {
    searchModes.push({
      mode: "parallel_cold",
      workers: 4,
      label: "Cold Spawn (P=4)",
      color: "#dc2626",
    });
  }

  const searchSeries: Series[] = searchModes.map((cfg) => ({
    label: cfg.label,
    color: cfg.color,
    points: searchRows
      .filter((r) => r.mode === cfg.mode && r.workers === cfg.workers)
      .map((r) => ({ x: r.size, y: r.mean_time_s * 1000 })),
  }));

  const mergeRows = optRows.filter((r) => r.experiment === "merge_strategy");
  const chunkRows = optRows.filter((r) => r.experiment === "chunk_granularity");
  const distRows = optRows.filter((r) => r.experiment === "distribution");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <SvgLineChart
          title="Parallel Merge Sort: Execution Time vs. Dataset Size"
          subtitle="Pure-Python baseline vs. warm ProcessPoolExecutor (pairwise tree merge)"
          xLabel="Dataset Size (N)"
          yLabel="Mean Time (s)"
          series={sortTimeSeries}
          formatX={(v) => `${(v / 1000).toFixed(0)}k`}
          formatY={(v) => `${v.toFixed(2)}s`}
        />

        <div className="space-y-2">
          <div className="flex items-center justify-end gap-2">
            <span className="text-xs text-slate-500">Metric:</span>
            {(["speedup", "efficiency"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setWorkerMetric(m)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition ${
                  workerMetric === m
                    ? "bg-sky-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <SvgLineChart
            title={
              workerMetric === "speedup"
                ? "Sort Speedup (S = T_seq / T_par) vs. Workers"
                : "Sort Efficiency (E = S / P) vs. Workers"
            }
            subtitle="Shows scaling up to physical/logical cores and P=8 oversubscription drop"
            xLabel="Worker Processes (P)"
            yLabel={workerMetric === "speedup" ? "Speedup (x)" : "Efficiency"}
            series={workerScalingSeries}
            formatX={(v) => `P=${v}`}
            formatY={(v) => (workerMetric === "speedup" ? `${v.toFixed(2)}x` : v.toFixed(2))}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center justify-end gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={showColdSearch}
                onChange={(e) => setShowColdSearch(e.target.checked)}
                className="rounded border-slate-300 bg-white accent-sky-600"
              />
              Include Cold Spawn (~2,200 ms)
            </label>
          </div>
          <SvgLineChart
            title="Parallel Search: IPC Serialization vs. SharedMemory"
            subtitle="Worst-case absent scan; SharedMemory eliminates per-query list pickling"
            xLabel="Dataset Size (N)"
            yLabel="Mean Time (ms)"
            series={searchSeries}
            formatX={(v) =>
              v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${(v / 1000).toFixed(0)}k`
            }
            formatY={(v) => `${v.toFixed(0)}ms`}
          />
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Optimization Factors (N = 500,000)
            </h3>
            <p className="text-xs text-slate-500">
              Empirical comparison of merge topology, chunk granularity, and input ordering
            </p>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              1. Merge Strategy: Pairwise vs. K-Way Heap
            </h4>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[1, 2, 4, 8].map((p) => {
                const pw = mergeRows.find((r) => r.workers === p && r.parameter === "pairwise");
                const kw = mergeRows.find((r) => r.workers === p && r.parameter === "kway");
                if (!pw || !kw) return null;
                return (
                  <div
                    key={p}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                  >
                    <div className="font-semibold text-slate-800 mb-1">P = {p}</div>
                    <div className="flex justify-between text-sky-600 font-mono">
                      <span>Pair:</span>
                      <span>{pw.mean_time_s.toFixed(2)}s</span>
                    </div>
                    <div className="flex justify-between text-amber-600 font-mono">
                      <span>K-Way:</span>
                      <span>{kw.mean_time_s.toFixed(2)}s</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Chunk Granularity (P = 4 Warm Pool)
            </h4>
            <div className="space-y-1.5">
              {chunkRows.map((row) => {
                const maxT = Math.max(...chunkRows.map((c) => c.mean_time_s), 1);
                const pct = (row.mean_time_s / maxT) * 100;
                return (
                  <div key={row.parameter} className="flex items-center gap-3 text-xs">
                    <span className="w-14 font-mono text-slate-700">{row.parameter}</span>
                    <div className="flex-1 h-3 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-28 text-right font-mono text-slate-700">
                      {row.mean_time_s.toFixed(3)}s ({row.speedup.toFixed(2)}x)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              3. Input Distribution (P = 4)
            </h4>
            <div className="grid grid-cols-3 gap-2">
              {distRows.map((row) => (
                <div
                  key={row.parameter}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                >
                  <div className="capitalize font-semibold text-slate-800">{row.parameter}</div>
                  <div className="mt-1 font-mono font-semibold text-emerald-600">
                    {row.speedup.toFixed(2)}x
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {row.mean_time_s.toFixed(2)}s vs {row.seq_baseline_s.toFixed(2)}s
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

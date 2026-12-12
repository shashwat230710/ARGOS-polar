import { useEffect, useState } from 'react';
import { CheckSquare, Copy, Database, Download, Server, Square } from 'lucide-react';
import {
  DATA_SOURCES,
  POSTGIS_SCHEMA_SQL,
  TWELVE_WEEK_CALENDAR,
  WEEK1_TASKS,
} from '../lib/polarData';

export interface BackendStatusPayload {
  status: string;
  releaseTag: string;
  timestamp: string;
  credentialsConfigured: Record<string, boolean>;
  feeds: {
    id: string;
    name: string;
    status: string;
    latencyMs: number;
    contractOk: boolean;
  }[];
  clipCache: {
    engine: string;
    entries: number;
    maxEntries: number;
    hits: number;
    misses: number;
    hitRatePct: number;
    keys: string[];
  };
  postgisTables: string[];
}

interface DataAndPlanViewProps {
  statusData: BackendStatusPayload | null;
  statusLoading: boolean;
  onRefreshStatus: () => void;
}

const STORAGE_KEY = 'argos_week1_task_state_v1';

export function DataAndPlanView({
  statusData,
  statusLoading,
  onRefreshStatus,
}: DataAndPlanViewProps) {
  const [completedIds, setCompletedIds] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Record<string, boolean>;
    } catch {
      // ignore storage failure
    }
    const defaults: Record<string, boolean> = {};
    for (const t of WEEK1_TASKS) defaults[t.id] = t.defaultDone;
    return defaults;
  });

  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');
  const [copiedSchema, setCopiedSchema] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(completedIds));
    } catch {
      // ignore
    }
  }, [completedIds]);

  const toggleTask = (id: string) => {
    setCompletedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const doneCount = WEEK1_TASKS.filter((t) => completedIds[t.id]).length;
  const filteredTasks =
    dayFilter === 'all' ? WEEK1_TASKS : WEEK1_TASKS.filter((t) => t.day === dayFilter);

  const exportDataSourcesMd = () => {
    const header =
      '# ARGOS Data Sources & Provenance (Week 1 · Day 6)\n\n| Feed | Provider | Version | CRS | Resolution | Latency | License | Status |\n|---|---|---|---|---|---|---|---|\n';
    const rows = DATA_SOURCES.map(
      (s) =>
        `| ${s.name} | ${s.provider} | ${s.version} | ${s.crs} | ${s.spatialRes} | ${s.latency} | ${s.license} | ${s.week1Status} |`
    ).join('\n');
    const blob = new Blob([header + rows + '\n'], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DATA_SOURCES.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(POSTGIS_SCHEMA_SQL);
      setCopiedSchema(true);
      setTimeout(() => setCopiedSchema(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-6 p-4 lg:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E8F0FA]">
            System Status, Data Provenance & Week 1–12 Mission Plan
          </h1>
          <p className="mt-1 font-mono text-xs text-[#8DA3BE]">
            Live API feed verification · Clip cache telemetry · DATA_SOURCES.md registry · PostGIS schema v0
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefreshStatus}
            disabled={statusLoading}
            className="rounded-md border border-[#24344C] bg-[#0D1523] px-3 py-2 text-xs font-medium text-[#E8F0FA] hover:border-sky-400"
          >
            {statusLoading ? 'Checking Feeds...' : 'Re-check API Status'}
          </button>
          <button
            type="button"
            onClick={exportDataSourcesMd}
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-2 text-xs font-semibold text-[#04101D] hover:bg-sky-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export DATA_SOURCES.md</span>
          </button>
        </div>
      </div>

      {/* Live /api/v1/status & Clip Cache Overview */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#E8F0FA]">
              <Server className="h-4 w-4 text-sky-400" />
              <span>Live Feed & Endpoint Verification (/api/v1/status)</span>
            </h2>
            <span className="font-mono text-xs text-emerald-400">
              {statusData ? `${statusData.status.toUpperCase()} · ${statusData.releaseTag}` : 'Loading...'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#1D2A3D] text-[11px] text-[#7C93B0]">
                  <th className="py-2 pr-3 font-medium">Feed</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 text-right font-medium">Latency</th>
                  <th className="py-2 pl-3 text-right font-medium">Contract</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#162131]">
                {(statusData?.feeds ?? []).map((f) => (
                  <tr key={f.id}>
                    <td className="py-2.5 pr-3 font-sans text-xs text-[#E8F0FA]">{f.name}</td>
                    <td className="py-2.5 px-3 text-sky-300">{f.status}</td>
                    <td className="py-2.5 px-3 text-right text-[#9CB0C9]">{f.latencyMs} ms</td>
                    <td className="py-2.5 pl-3 text-right text-emerald-400">
                      {f.contractOk ? 'PASS' : 'FAIL'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Clip Cache & Credentials Summary */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-[#E8F0FA]">
            <Database className="h-4 w-4 text-sky-400" />
            <span>SAR Clip Cache (Keyed by Area & Scene)</span>
          </h2>

          {statusData ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-[#7C93B0]">Cached Clips</div>
                  <div className="text-lg font-semibold text-[#E8F0FA]">
                    {statusData.clipCache.entries} / {statusData.clipCache.maxEntries}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7C93B0]">Hits / Misses</div>
                  <div className="text-lg font-semibold text-[#E8F0FA]">
                    {statusData.clipCache.hits} / {statusData.clipCache.misses}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7C93B0]">Hit Rate</div>
                  <div className="text-lg font-semibold text-sky-300">
                    {statusData.clipCache.hitRatePct}%
                  </div>
                </div>
              </div>

              <div className="border-t border-[#1D2A3D] pt-2.5">
                <div className="mb-1.5 text-[11px] text-[#7C93B0]">Active Cache Keys</div>
                {statusData.clipCache.keys.length === 0 ? (
                  <p className="font-mono text-[11px] text-[#6C829E]">
                    No clips cached yet. Load a scene clip from Mission Map.
                  </p>
                ) : (
                  <ul className="max-h-24 space-y-1 overflow-y-auto font-mono text-[11px] text-[#9CB0C9]">
                    {statusData.clipCache.keys.map((k) => (
                      <li key={k} className="truncate">
                        {k}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : (
            <div className="h-28 animate-pulse rounded bg-[#101927]" />
          )}
        </div>
      </div>

      {/* DATA_SOURCES.md Provenance Table (Day 6 [A]) */}
      <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#E8F0FA]">
            Data Sources Registry (DATA_SOURCES.md)
          </h2>
          <span className="font-mono text-xs text-[#7C93B0]">
            {DATA_SOURCES.length} operational & training feeds
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#1D2A3D] font-mono text-[11px] text-[#7C93B0]">
                <th className="py-2 pr-3 font-medium">Dataset</th>
                <th className="py-2 px-3 font-medium">Version</th>
                <th className="py-2 px-3 font-medium">CRS</th>
                <th className="py-2 px-3 font-medium">Resolution</th>
                <th className="py-2 px-3 font-medium">Latency</th>
                <th className="py-2 px-3 font-medium">License</th>
                <th className="py-2 pl-3 text-right font-medium">Week 1 State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#162131]">
              {DATA_SOURCES.map((src) => (
                <tr key={src.id} className="hover:bg-[#101A28]">
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-[#E8F0FA]">{src.name}</div>
                    <div className="text-[11px] text-[#7C93B0]">{src.provider}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#9CB0C9]">{src.version}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#9CB0C9]">{src.crs}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#9CB0C9]">{src.spatialRes}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#9CB0C9]">{src.latency}</td>
                  <td className="py-2.5 px-3 text-[11px] text-[#9CB0C9]">{src.license}</td>
                  <td
                    className={`py-2.5 pl-3 text-right font-mono text-[11px] font-medium ${
                      src.week1Status === 'Deferred (Day 13)'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                  >
                    {src.week1Status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Week 1 Day-by-Day Tracker + PostGIS Schema v0 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#E8F0FA]">
                Week 1 Day-Wise Deliverables (Days 1–6)
              </h2>
              <p className="mt-0.5 font-mono text-xs text-[#8DA3BE] tabular-nums">
                {doneCount} / {WEEK1_TASKS.length} deliverables complete
              </p>
            </div>

            <div className="flex items-center gap-1 rounded border border-[#1D2A3D] bg-[#070B12] p-0.5 font-mono text-[11px]">
              {(['all', 1, 2, 3, 4, 5, 6] as const).map((d) => (
                <button
                  key={String(d)}
                  type="button"
                  onClick={() => setDayFilter(d)}
                  className={`rounded px-2 py-1 transition-colors ${
                    dayFilter === d ? 'bg-[#172840] text-sky-300' : 'text-[#7C93B0] hover:text-white'
                  }`}
                >
                  {d === 'all' ? 'All' : `D${d}`}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            {filteredTasks.map((task) => {
              const checked = Boolean(completedIds[task.id]);
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  className="flex w-full items-start gap-2.5 rounded border border-[#162131] bg-[#070B12] px-3 py-2 text-left transition-colors hover:border-[#2C3F59]"
                >
                  {checked ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#6C829E]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs ${
                        checked ? 'text-[#C8D8EC]' : 'text-[#E8F0FA]'
                      }`}
                    >
                      {task.title}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#7C93B0]">
                      Day {task.day} · Role {task.role} · {task.deliverable}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* PostGIS Schema v0 DDL Viewer (Day 2 [F]) */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E8F0FA]">PostGIS Schema v0 (Day 2 DDL)</h2>
            <button
              type="button"
              onClick={copySql}
              className="inline-flex items-center gap-1 rounded border border-[#24344C] bg-[#070B12] px-2.5 py-1 text-xs text-[#C8D8EC] hover:border-sky-400"
            >
              <Copy className="h-3 w-3" />
              <span>{copiedSchema ? 'Copied' : 'Copy SQL'}</span>
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded border border-[#1D2A3D] bg-[#070B12] p-3 font-mono text-[11px] leading-relaxed text-[#9CB0C9]">
            {POSTGIS_SCHEMA_SQL}
          </pre>
        </div>
      </div>

      {/* 12-Week Master Program Calendar (from 00_overview.md) */}
      <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
        <h2 className="mb-3 text-sm font-semibold text-[#E8F0FA]">
          ARGOS 12-Week Completion Roadmap (Track A MVP & Track B Science)
        </h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {TWELVE_WEEK_CALENDAR.map((m) => {
            const isCurrent = m.week === 1;
            return (
              <div
                key={m.week}
                className={`rounded border p-3 ${
                  isCurrent
                    ? 'border-sky-500/70 bg-[#101E30]'
                    : 'border-[#1D2A3D] bg-[#070B12]'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className={isCurrent ? 'font-semibold text-sky-300' : 'text-[#8DA3BE]'}>
                    Week {m.week} · Days {m.days}
                  </span>
                  <span className="text-[#6C829E]">{isCurrent ? 'Active' : m.track}</span>
                </div>
                <div className="mt-1 text-xs font-semibold text-[#E8F0FA]">{m.focus}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#8DA3BE]">{m.milestone}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

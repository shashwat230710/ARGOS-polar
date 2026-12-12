import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  computeSeaIceBaselines,
  formatBaselinesCsv,
  type AntarcticSeason,
} from '../lib/baselines';

const SEASONS: { id: AntarcticSeason; label: string; desc: string }[] = [
  { id: 'all', label: 'All Seasons', desc: 'Full 2021–2025 annual cycle' },
  { id: 'djf', label: 'Summer Melt (DJF)', desc: 'Dec–Feb resupply peak' },
  { id: 'mam', label: 'Autumn Freeze (MAM)', desc: 'Mar–May rapid advance' },
  { id: 'jja', label: 'Winter Pack (JJA)', desc: 'Jun–Aug maximum extent' },
  { id: 'son', label: 'Spring Retreat (SON)', desc: 'Sep–Nov marginal ice breakup' },
];

export function BaselinesView() {
  const [season, setSeason] = useState<AntarcticSeason>('all');
  const [alpha, setAlpha] = useState(0.82);

  const benchmark = useMemo(() => computeSeaIceBaselines(season, alpha), [season, alpha]);

  const handleDownloadCsv = () => {
    const csv = formatBaselinesCsv(benchmark);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `argos_g02202_baselines_${season}_a${alpha.toFixed(2)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // SVG chart helper dimensions
  const chartW = 540;
  const chartH = 220;
  const padL = 44;
  const padR = 18;
  const padT = 18;
  const padB = 32;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const maxMae = Math.max(
    12,
    Math.ceil(
      Math.max(
        ...benchmark.rows.map((r) => Math.max(r.b0MaePct, r.b1MaePct, r.b2MaePct))
      ) + 1
    )
  );

  const peakIiee = Math.max(
    ...benchmark.rows.map((r) =>
      Math.max(r.b0Iiee10e5Km2, r.b1Iiee10e5Km2, r.b2Iiee10e5Km2)
    )
  );
  const maxIiee = Math.max(1.0, Math.ceil(peakIiee * 1.25 * 5) / 5);

  const xPos = (leadDay: number) => padL + ((leadDay - 1) / 6) * innerW;
  const yMae = (val: number) => padT + innerH - (val / maxMae) * innerH;
  const yIiee = (val: number) => padT + innerH - (val / maxIiee) * innerH;

  const makePath = (vals: number[], yFn: (v: number) => number) =>
    vals.map((v, idx) => `${idx === 0 ? 'M' : 'L'} ${xPos(idx + 1).toFixed(1)} ${yFn(v).toFixed(1)}`).join(' ');

  return (
    <div className="mx-auto max-w-[1440px] p-4 lg:p-6">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E8F0FA]">
            Sea-Ice Forecast Baselines (B0, B1, B2)
          </h1>
          <p className="mt-1 font-mono text-xs text-[#8DA3BE]">
            {benchmark.dataset} · {benchmark.crs} · {benchmark.split} · {benchmark.sampleDays} verification days
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className="inline-flex items-center gap-2 rounded-md border border-[#24344C] bg-[#0D1523] px-3.5 py-2 text-xs font-medium text-[#E8F0FA] transition-colors hover:border-sky-400 hover:bg-[#132033]"
        >
          <Download className="h-3.5 w-3.5 text-sky-400" />
          <span>Export Benchmark CSV</span>
        </button>
      </div>

      {/* Controls Bar: Season Filter & Damping Parameter */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
        <div
          role="group"
          aria-label="Antarctic verification season"
          className="flex flex-wrap items-center gap-1 rounded border border-[#1D2A3D] bg-[#070B12] p-1"
        >
          {SEASONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSeason(s.id)}
              className={`whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                season === s.id
                  ? 'bg-sky-500 text-[#04101D]'
                  : 'text-[#8DA3BE] hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="alpha-slider" className="text-xs text-[#9CB0C9]">
            B2 Damping Factor (α)
          </label>
          <input
            id="alpha-slider"
            type="range"
            min={0.6}
            max={0.95}
            step={0.01}
            value={alpha}
            onChange={(e) => setAlpha(Number(e.target.value))}
            className="w-32 accent-sky-400"
          />
          <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-sky-300">
            {alpha.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="text-xs text-[#7C93B0]">B0 Persistence (7-Day Mean MAE)</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#E8F0FA]">
            {benchmark.summary.meanB0Mae.toFixed(2)}
            <span className="ml-1 text-xs font-normal text-[#7C93B0]">% SIC</span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#8DA3BE]">
            Mean IIEE(15%): {benchmark.summary.meanB0Iiee.toFixed(2)} ×10⁵ km²
          </div>
        </div>
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="text-xs text-[#7C93B0]">B1 Seasonal Tendency (Mean MAE)</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#E8F0FA]">
            {benchmark.summary.meanB1Mae.toFixed(2)}
            <span className="ml-1 text-xs font-normal text-[#7C93B0]">% SIC</span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-[#8DA3BE]">
            Mean IIEE(15%): {benchmark.summary.meanB1Iiee.toFixed(2)} ×10⁵ km²
          </div>
        </div>
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="text-xs text-[#7C93B0]">B2 Damped Anomaly (Bar to Beat)</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-sky-300">
            {benchmark.summary.meanB2Mae.toFixed(2)}
            <span className="ml-1 text-xs font-normal text-[#7C93B0]">% SIC</span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-emerald-400">
            Mean IIEE(15%): {benchmark.summary.meanB2Iiee.toFixed(2)} ×10⁵ km²
          </div>
        </div>
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="text-xs text-[#7C93B0]">Strongest Week 1 Baseline</div>
          <div className="mt-1 text-lg font-semibold text-[#E8F0FA]">
            {benchmark.summary.bestModel}
          </div>
          <div className="mt-1 text-xs text-[#8DA3BE]">
            PolarUNet v2 (Week 2) must beat B2 on every lead day +1d..+7d.
          </div>
        </div>
      </div>

      {/* Dual Scientific SVG Charts: MAE (%) & IIEE at 15% SIC */}
      <div className="mb-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Chart 1: MAE by Lead Day */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#E8F0FA]">
              Mean Absolute Error (MAE % SIC) by Lead Day
            </h2>
            <div className="flex items-center gap-3 font-mono text-[11px] text-[#9CB0C9]">
              <span className="text-[#94A3B8]">— B0 Persist</span>
              <span className="text-amber-400">--- B1 Tendency</span>
              <span className="text-sky-400">— B2 Damped</span>
            </div>
          </div>

          <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full" role="img" aria-label="MAE by lead day chart">
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const val = maxMae * f;
              const y = yMae(val);
              return (
                <g key={f}>
                  <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#1D2A3D" strokeWidth="1" />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    fill="#7C93B0"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {val.toFixed(0)}%
                  </text>
                </g>
              );
            })}

            {/* X-axis lead days */}
            {benchmark.rows.map((r) => (
              <text
                key={r.leadDay}
                x={xPos(r.leadDay)}
                y={chartH - 10}
                textAnchor="middle"
                fill="#7C93B0"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                +{r.leadDay}d
              </text>
            ))}

            <path
              d={makePath(benchmark.rows.map((r) => r.b0MaePct), yMae)}
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.8"
            />
            <path
              d={makePath(benchmark.rows.map((r) => r.b1MaePct), yMae)}
              fill="none"
              stroke="#F59E0B"
              strokeWidth="1.8"
              strokeDasharray="5 3"
            />
            <path
              d={makePath(benchmark.rows.map((r) => r.b2MaePct), yMae)}
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2.4"
            />

            {benchmark.rows.map((r) => (
              <circle
                key={`b2-mae-${r.leadDay}`}
                cx={xPos(r.leadDay)}
                cy={yMae(r.b2MaePct)}
                r="3.2"
                fill="#38BDF8"
              />
            ))}
          </svg>
        </div>

        {/* Chart 2: IIEE at 15% Ice Edge */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#E8F0FA]">
              Integrated Ice-Edge Error (IIEE at 15% SIC, 10⁵ km²)
            </h2>
            <div className="flex items-center gap-3 font-mono text-[11px] text-[#9CB0C9]">
              <span className="text-[#94A3B8]">— B0 Persist</span>
              <span className="text-amber-400">--- B1 Tendency</span>
              <span className="text-sky-400">— B2 Damped</span>
            </div>
          </div>

          <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full" role="img" aria-label="IIEE by lead day chart">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const val = maxIiee * f;
              const y = yIiee(val);
              return (
                <g key={f}>
                  <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#1D2A3D" strokeWidth="1" />
                  <text
                    x={padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    fill="#7C93B0"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {val.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {benchmark.rows.map((r) => (
              <text
                key={r.leadDay}
                x={xPos(r.leadDay)}
                y={chartH - 10}
                textAnchor="middle"
                fill="#7C93B0"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                +{r.leadDay}d
              </text>
            ))}

            <path
              d={makePath(benchmark.rows.map((r) => r.b0Iiee10e5Km2), yIiee)}
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.8"
            />
            <path
              d={makePath(benchmark.rows.map((r) => r.b1Iiee10e5Km2), yIiee)}
              fill="none"
              stroke="#F59E0B"
              strokeWidth="1.8"
              strokeDasharray="5 3"
            />
            <path
              d={makePath(benchmark.rows.map((r) => r.b2Iiee10e5Km2), yIiee)}
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2.4"
            />

            {benchmark.rows.map((r) => (
              <circle
                key={`b2-iiee-${r.leadDay}`}
                cx={xPos(r.leadDay)}
                cy={yIiee(r.b2Iiee10e5Km2)}
                r="3.2"
                fill="#38BDF8"
              />
            ))}
          </svg>
        </div>
      </div>

      {/* Benchmark Verification Table & Zarr/PyTorch Lightning Dataset Contract */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="overflow-x-auto rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-8">
          <h2 className="mb-3 text-sm font-semibold text-[#E8F0FA]">
            Verification Scorecard by Lead Day (2021–2025 Holdout Split)
          </h2>
          <table className="w-full min-w-[580px] text-left font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-[#1D2A3D] text-[11px] text-[#7C93B0]">
                <th className="py-2 pr-3 font-medium">Lead</th>
                <th className="py-2 px-3 text-right font-medium">B0 MAE</th>
                <th className="py-2 px-3 text-right font-medium">B1 MAE</th>
                <th className="py-2 px-3 text-right font-medium text-sky-300">B2 MAE</th>
                <th className="py-2 px-3 text-right font-medium">B0 IIEE</th>
                <th className="py-2 px-3 text-right font-medium">B1 IIEE</th>
                <th className="py-2 px-3 text-right font-medium text-sky-300">B2 IIEE</th>
                <th className="py-2 pl-3 text-right font-medium">B2 vs B0</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#162131] text-[#C8D8EC]">
              {benchmark.rows.map((r) => (
                <tr key={r.leadDay} className="hover:bg-[#101A28]">
                  <td className="py-2.5 pr-3 font-semibold text-[#E8F0FA]">+{r.leadDay}d</td>
                  <td className="py-2.5 px-3 text-right">{r.b0MaePct.toFixed(2)}%</td>
                  <td className="py-2.5 px-3 text-right">{r.b1MaePct.toFixed(2)}%</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-sky-300">
                    {r.b2MaePct.toFixed(2)}%
                  </td>
                  <td className="py-2.5 px-3 text-right">{r.b0Iiee10e5Km2.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right">{r.b1Iiee10e5Km2.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-sky-300">
                    {r.b2Iiee10e5Km2.toFixed(2)}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-emerald-400">
                    {r.b2VsB0MaeGainPct >= 0 ? `−${r.b2VsB0MaeGainPct}%` : `+${Math.abs(r.b2VsB0MaeGainPct)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Zarr Layout & 7d->7d PyTorch Dataset Spec (Day 4 [A] & Day 5 [B]) */}
        <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4 lg:col-span-4">
          <h2 className="mb-3 text-sm font-semibold text-[#E8F0FA]">
            Zarr Store & PyTorch Dataset Spec
          </h2>
          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between gap-2 border-b border-[#162131] pb-2">
              <dt className="text-[#7C93B0]">Store URI</dt>
              <dd className="font-mono text-[#E8F0FA]">g02202_south_25km.zarr</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#162131] pb-2">
              <dt className="text-[#7C93B0]">Grid & CRS</dt>
              <dd className="font-mono text-[#E8F0FA]">160 × 184 · EPSG:3412 (25 km)</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#162131] pb-2">
              <dt className="text-[#7C93B0]">Chunking</dt>
              <dd className="font-mono text-[#E8F0FA]">time=30, y=160, x=184</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#162131] pb-2">
              <dt className="text-[#7C93B0]">ML Window</dt>
              <dd className="font-mono text-[#E8F0FA]">7-day input → 7-day target</dd>
            </div>
            <div className="flex justify-between gap-2 border-b border-[#162131] pb-2">
              <dt className="text-[#7C93B0]">Train / Val / Test</dt>
              <dd className="font-mono text-[#E8F0FA]">1979–2017 / 2018–20 / 2021+</dd>
            </div>
            <div>
              <dt className="text-[#7C93B0]">Baseline Formulas</dt>
              <dd className="mt-1 space-y-1 font-mono text-[11px] text-[#9CB0C9]">
                <div>B0: SIC(t+k) = SIC(t)</div>
                <div>B1: SIC(t) + [Clim(t+k) − Clim(t)]</div>
                <div>B2: Clim(t+k) + αᵏ · [SIC(t) − Clim(t)]</div>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

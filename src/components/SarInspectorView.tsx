import { useEffect, useMemo, useRef, useState } from 'react';
import { Grid3X3, Layers, SlidersHorizontal, Target } from 'lucide-react';
import type { AreaOfInterest, SatelliteScene } from '../lib/polarData';
import {
  generateCalibratedSarClip,
  type CandidateIcebergTarget,
  type SarChannelView,
  type SarClipData,
  type SpeckleFilterMode,
} from '../lib/sarProcessing';

interface SarInspectorViewProps {
  aoi: AreaOfInterest;
  scene: SatelliteScene | null;
  filterMode: SpeckleFilterMode;
  onChangeFilterMode: (mode: SpeckleFilterMode) => void;
  landBufferKm: number;
  onChangeLandBufferKm: (km: number) => void;
  cacheStatus: 'HIT' | 'MISS' | null;
}

function renderClipToPixels(
  clip: SarClipData,
  channel: SarChannelView,
  showLandMask: boolean
): Uint8ClampedArray {
  const len = clip.width * clip.height;
  const rgba = new Uint8ClampedArray(len * 4);

  for (let i = 0; i < len; i++) {
    const p = i * 4;
    const isLand = clip.landMask[i] === 1;
    const isBuf = clip.bufferedLandMask[i] === 1;

    if (showLandMask && isLand) {
      rgba[p] = 28;
      rgba[p + 1] = 39;
      rgba[p + 2] = 54;
      rgba[p + 3] = 255;
      continue;
    }
    if (showLandMask && isBuf) {
      rgba[p] = 196;
      rgba[p + 1] = 128;
      rgba[p + 2] = 28;
      rgba[p + 3] = 255;
      continue;
    }

    if (channel === 'hh') {
      const n = Math.max(0, Math.min(1, (clip.hhDb[i] + 28) / 26));
      const v = Math.round(n * 255);
      rgba[p] = Math.round(v * 0.9);
      rgba[p + 1] = Math.round(v * 0.97);
      rgba[p + 2] = Math.min(255, Math.round(v * 1.06));
      rgba[p + 3] = 255;
    } else if (channel === 'hv') {
      const n = Math.max(0, Math.min(1, (clip.hvDb[i] + 32) / 24));
      const v = Math.round(n * 255);
      rgba[p] = Math.round(v * 0.85);
      rgba[p + 1] = Math.min(255, Math.round(v * 1.04));
      rgba[p + 2] = Math.min(255, Math.round(v * 1.12));
      rgba[p + 3] = 255;
    } else if (channel === 'ratio') {
      const n = Math.max(0, Math.min(1, (clip.ratioDb[i] - 2) / 14));
      rgba[p] = Math.round(20 + n * 220);
      rgba[p + 1] = Math.round(40 + (1 - Math.abs(n - 0.5) * 2) * 185);
      rgba[p + 2] = Math.round(210 - n * 165);
      rgba[p + 3] = 255;
    } else if (channel === 'rgb_stack') {
      // 3-channel ML input stack: R = HH dB, G = HV dB, B = HH/HV Ratio
      const r = Math.max(0, Math.min(1, (clip.hhDb[i] + 26) / 22));
      const g = Math.max(0, Math.min(1, (clip.hvDb[i] + 31) / 22));
      const b = Math.max(0, Math.min(1, (clip.ratioDb[i] - 3) / 12));
      rgba[p] = Math.round(r * 255);
      rgba[p + 1] = Math.round(g * 255);
      rgba[p + 2] = Math.round(b * 255);
      rgba[p + 3] = 255;
    } else {
      // Incidence angle ramp (19° to 46°)
      const n = Math.max(0, Math.min(1, (clip.incidenceDeg[i] - 19) / 27));
      rgba[p] = Math.round(18 + n * 48);
      rgba[p + 1] = Math.round(52 + n * 145);
      rgba[p + 2] = Math.round(98 + n * 145);
      rgba[p + 3] = 255;
    }
  }
  return rgba;
}

export function SarInspectorView({
  aoi,
  scene,
  filterMode,
  onChangeFilterMode,
  landBufferKm,
  onChangeLandBufferKm,
  cacheStatus,
}: SarInspectorViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [channel, setChannel] = useState<SarChannelView>('hh');
  const [splitCompare, setSplitCompare] = useState(true);
  const [splitPos, setSplitPos] = useState(50); // percentage
  const [showTiling, setShowTiling] = useState(true);
  const [showLandMask, setShowLandMask] = useState(true);
  const [showTargets, setShowTargets] = useState(true);
  const [contrastThresholdDb, setContrastThresholdDb] = useState(5.0);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);

  const activeSceneId = scene?.id ?? 'S1A_EW_GRDM_20250114_PRYDZ_01';

  // Compute raw reference clip + filtered clip locally for instant split-curtain comparison
  const rawClip = useMemo(
    () => generateCalibratedSarClip(activeSceneId, aoi.id, 'raw', landBufferKm, 128, 128),
    [activeSceneId, aoi.id, landBufferKm]
  );

  const activeClip = useMemo(
    () =>
      filterMode === 'raw'
        ? rawClip
        : generateCalibratedSarClip(activeSceneId, aoi.id, filterMode, landBufferKm, 128, 128),
    [activeSceneId, aoi.id, filterMode, landBufferKm, rawClip]
  );

  const visibleTargets = useMemo(
    () => activeClip.targets.filter((t) => t.contrastDb >= contrastThresholdDb),
    [activeClip.targets, contrastThresholdDb]
  );

  const selectedTarget: CandidateIcebergTarget | null = useMemo(
    () =>
      activeClip.targets.find((t) => t.id === selectedTargetId) ??
      visibleTargets[0] ??
      activeClip.targets[0] ??
      null,
    [activeClip.targets, visibleTargets, selectedTargetId]
  );

  // Render interactive SAR canvas with split-curtain, 512x512 tiles, and 20 target reticles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const displaySize = 512;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = displaySize * dpr;
    canvas.height = displaySize * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // Offscreen processed clip
    const offProc = document.createElement('canvas');
    offProc.width = activeClip.width;
    offProc.height = activeClip.height;
    const pCtx = offProc.getContext('2d')!;
    const pImg = pCtx.createImageData(activeClip.width, activeClip.height);
    pImg.data.set(renderClipToPixels(activeClip, channel, showLandMask));
    pCtx.putImageData(pImg, 0, 0);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(offProc, 0, 0, displaySize, displaySize);

    // Split curtain: left half shows Raw unfiltered dB for direct speckle comparison
    if (splitCompare && filterMode !== 'raw') {
      const offRaw = document.createElement('canvas');
      offRaw.width = rawClip.width;
      offRaw.height = rawClip.height;
      const rCtx = offRaw.getContext('2d')!;
      const rImg = rCtx.createImageData(rawClip.width, rawClip.height);
      rImg.data.set(renderClipToPixels(rawClip, channel, showLandMask));
      rCtx.putImageData(rImg, 0, 0);

      const cutX = Math.round((splitPos / 100) * displaySize);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cutX, displaySize);
      ctx.clip();
      ctx.drawImage(offRaw, 0, 0, displaySize, displaySize);
      ctx.restore();

      // Curtain hairline
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cutX, 0);
      ctx.lineTo(cutX, displaySize);
      ctx.stroke();

      ctx.fillStyle = 'rgba(7, 11, 18, 0.85)';
      ctx.fillRect(8, 8, 96, 20);
      ctx.fillRect(Math.min(displaySize - 118, cutX + 8), 8, 110, 20);
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#E8F0FA';
      ctx.fillText('RAW SIGMA0 dB', 14, 21);
      ctx.fillStyle = '#38BDF8';
      ctx.fillText(
        filterMode === 'lee3x3' ? 'LEE 3x3 FILTER' : 'MEDIAN 3x3',
        Math.min(displaySize - 112, cutX + 14),
        21
      );
    }

    // 512x512 Tiling Grid with 64-pixel overlap bands
    if (showTiling) {
      const scale = displaySize / activeClip.width;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.font = '9px "IBM Plex Mono", monospace';
      ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';

      for (const tile of activeClip.tiles) {
        const x = tile.x0 * scale;
        const y = tile.y0 * scale;
        const w = (tile.x1 - tile.x0) * scale;
        const h = (tile.y1 - tile.y0) * scale;
        ctx.strokeRect(x, y, w, h);
        ctx.fillText(tile.id, x + 4, y + 11);
      }
      ctx.restore();
    }

    // 20 Candidate Bright Iceberg Target Reticles
    if (showTargets) {
      const scale = displaySize / activeClip.width;
      for (const t of visibleTargets) {
        const cx = t.px * scale;
        const cy = t.py * scale;
        const isSel = selectedTarget?.id === t.id;

        ctx.save();
        ctx.strokeStyle = isSel ? '#38BDF8' : '#F59E0B';
        ctx.lineWidth = isSel ? 2 : 1.25;
        const r = isSel ? 11 : 7;
        ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);

        if (isSel) {
          ctx.beginPath();
          ctx.moveTo(cx - 16, cy);
          ctx.lineTo(cx - r - 2, cy);
          ctx.moveTo(cx + r + 2, cy);
          ctx.lineTo(cx + 16, cy);
          ctx.moveTo(cx, cy - 16);
          ctx.lineTo(cx, cy - r - 2);
          ctx.moveTo(cx, cy + r + 2);
          ctx.lineTo(cx, cy + 16);
          ctx.stroke();
        }

        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.fillStyle = isSel ? '#7DD3FC' : '#FCD34D';
        ctx.fillText(t.id, cx + r + 3, cy + 3);
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    activeClip,
    rawClip,
    channel,
    splitCompare,
    splitPos,
    filterMode,
    showTiling,
    showLandMask,
    showTargets,
    visibleTargets,
    selectedTarget,
  ]);

  const maxHistCount = Math.max(1, ...activeClip.histogram.map((b) => b.count));

  return (
    <div className="mx-auto max-w-[1440px] p-4 lg:p-6">
      {/* Header Row */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[#1D2A3D] pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E8F0FA]">
            SAR Preprocessing & Candidate Iceberg Workbench
          </h1>
          <p className="mt-1 font-mono text-xs text-[#8DA3BE]">
            {activeSceneId} · {aoi.name} · 40 m EW GRD · 2048×2048 scene ({activeClip.tiles.length} tiles at 512×512 / 64 px overlap)
            {cacheStatus ? ` · Cache ${cacheStatus}` : ''}
          </p>
        </div>

        {/* Speckle Filter Selector */}
        <div
          role="group"
          aria-label="Speckle filter comparison"
          className="flex items-center gap-1 rounded-md border border-[#1D2A3D] bg-[#0B111C] p-1"
        >
          {(
            [
              ['raw', 'Raw σ0 dB'],
              ['lee3x3', 'Lee 3×3 Filter'],
              ['median3x3', 'Median 3×3 Filter'],
            ] as [SpeckleFilterMode, string][]
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeFilterMode(mode)}
              className={`whitespace-nowrap rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                filterMode === mode
                  ? 'bg-sky-500 text-[#04101D]'
                  : 'text-[#8DA3BE] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Signal Calibration KPI Strip */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: 'ENL (Looks)',
            value: activeClip.metrics.enl.toFixed(2),
            delta:
              filterMode !== 'raw'
                ? `+${(activeClip.metrics.enl - rawClip.metrics.enl).toFixed(2)} vs raw`
                : 'Unfiltered 3-look',
          },
          {
            label: 'Speckle Index',
            value: activeClip.metrics.speckleIndex.toFixed(3),
            delta:
              filterMode !== 'raw'
                ? `${(((activeClip.metrics.speckleIndex - rawClip.metrics.speckleIndex) / rawClip.metrics.speckleIndex) * 100).toFixed(0)}% noise`
                : 'Baseline std/mean',
          },
          {
            label: 'Mean Ocean HH',
            value: `${activeClip.metrics.meanOceanHhDb} dB`,
            delta: 'Open water leads',
          },
          {
            label: 'Mean Sea-Ice HH',
            value: `${activeClip.metrics.meanIceHhDb} dB`,
            delta: 'First-year clutter',
          },
          {
            label: 'Target Contrast',
            value: `+${activeClip.metrics.meanTargetContrastDb} dB`,
            delta: '20 bright targets',
          },
          {
            label: 'Coastal Mask',
            value: `${activeClip.metrics.bufferedCoveragePct}%`,
            delta: `${landBufferKm} km buffer (${activeClip.metrics.landCoveragePct}% land)`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-3"
          >
            <div className="text-[11px] font-medium text-[#7C93B0]">{kpi.label}</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E8F0FA]">
              {kpi.value}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#8DA3BE]">{kpi.delta}</div>
          </div>
        ))}
      </div>

      {/* Main Asymmetric Split: Left Controls + Center SAR Canvas + Right 20-Target Catalog */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* SAR Visualizer & Processing Controls (7 cols) */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
            {/* Channel & Overlay Toolbar */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 rounded border border-[#1D2A3D] bg-[#070B12] p-1">
                {(
                  [
                    ['hh', 'HH (dB)'],
                    ['hv', 'HV (dB)'],
                    ['ratio', 'HH/HV Ratio'],
                    ['rgb_stack', '3-Ch ML Stack'],
                    ['incidence', 'Incidence °'],
                  ] as [SarChannelView, string][]
                ).map(([ch, label]) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      channel === ch
                        ? 'bg-[#172840] text-sky-300'
                        : 'text-[#8DA3BE] hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-[#C8D8EC]">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showTiling}
                    onChange={() => setShowTiling((v) => !v)}
                    className="accent-sky-400"
                  />
                  <Grid3X3 className="h-3.5 w-3.5 text-sky-400" />
                  <span>512×512 Tiles</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showLandMask}
                    onChange={() => setShowLandMask((v) => !v)}
                    className="accent-sky-400"
                  />
                  <Layers className="h-3.5 w-3.5 text-amber-400" />
                  <span>Land Mask</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={showTargets}
                    onChange={() => setShowTargets((v) => !v)}
                    className="accent-sky-400"
                  />
                  <Target className="h-3.5 w-3.5 text-amber-400" />
                  <span>Targets</span>
                </label>
              </div>
            </div>

            {/* Canvas Container */}
            <div className="flex justify-center overflow-hidden rounded border border-[#1D2A3D] bg-[#070B12]">
              <canvas
                ref={canvasRef}
                data-testid="sar-inspector-canvas"
                className="aspect-square w-full max-w-[512px] cursor-crosshair"
              />
            </div>

            {/* Split-Curtain & Land Buffer Controls */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between text-xs text-[#9CB0C9]">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={splitCompare}
                      disabled={filterMode === 'raw'}
                      onChange={() => setSplitCompare((v) => !v)}
                      className="accent-sky-400"
                    />
                    <span>Split Compare (Raw vs {filterMode})</span>
                  </label>
                  <span className="font-mono tabular-nums">{splitPos}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={splitPos}
                  disabled={!splitCompare || filterMode === 'raw'}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  aria-label="Split curtain position"
                  className="mt-1.5 w-full accent-sky-400 disabled:opacity-40"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-[#9CB0C9]">
                  <span className="inline-flex items-center gap-1">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                    <span>Coastal Land Buffer</span>
                  </span>
                  <span className="font-mono tabular-nums">{landBufferKm.toFixed(1)} km</span>
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {[0, 1, 2].map((km) => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => onChangeLandBufferKm(km)}
                      className={`rounded border py-1 font-mono text-xs transition-colors ${
                        landBufferKm === km
                          ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                          : 'border-[#1D2A3D] bg-[#070B12] text-[#8DA3BE] hover:text-white'
                      }`}
                    >
                      {km === 0 ? '0 km' : `${km} km`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Calibrated Backscatter Histogram (dB) */}
          <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                Calibrated HH Backscatter Distribution (σ0 dB)
              </h2>
              <span className="font-mono text-xs text-[#7C93B0]">Ocean −22 dB · Ice −13 dB · Bergs &gt; −6 dB</span>
            </div>
            <div className="flex h-28 items-end gap-1 pt-2">
              {activeClip.histogram.map((bin) => {
                const hPct = Math.max(2, (bin.count / maxHistCount) * 100);
                const isBright = bin.binDb >= -7.5;
                return (
                  <div
                    key={bin.binDb}
                    title={`${bin.binDb} dB: ${bin.count} px`}
                    className="group relative flex flex-1 flex-col items-center justify-end"
                    style={{ height: '100%' }}
                  >
                    <div
                      className={`w-full rounded-t-xs transition-colors ${
                        isBright
                          ? 'bg-amber-400/80 group-hover:bg-amber-300'
                          : 'bg-sky-500/60 group-hover:bg-sky-400'
                      }`}
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1.5 flex justify-between font-mono text-[10px] tabular-nums text-[#6C829E]">
              <span>−30 dB</span>
              <span>−22.5 dB</span>
              <span>−15 dB</span>
              <span>−7.5 dB</span>
              <span>0 dB</span>
            </div>
          </div>
        </div>

        {/* Right Column: Selected Target Telemetry + 20 Candidate Bright Bergs Table (5 cols) */}
        <div className="space-y-4 lg:col-span-5">
          {selectedTarget && (
            <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                  Selected Candidate Target · {selectedTarget.id}
                </h2>
                <span className="font-mono text-xs text-sky-300">Tile {selectedTarget.tileId}</span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-3 font-mono text-xs tabular-nums">
                <div>
                  <div className="text-[#6C829E]">Peak HH</div>
                  <div className="text-sm font-semibold text-[#E8F0FA]">
                    {selectedTarget.peakHhDb} dB
                  </div>
                </div>
                <div>
                  <div className="text-[#6C829E]">Peak HV</div>
                  <div className="text-sm font-semibold text-[#E8F0FA]">
                    {selectedTarget.peakHvDb} dB
                  </div>
                </div>
                <div>
                  <div className="text-[#6C829E]">Contrast ΔdB</div>
                  <div className="text-sm font-semibold text-amber-300">
                    +{selectedTarget.contrastDb} dB
                  </div>
                </div>
                <div>
                  <div className="text-[#6C829E]">Est. Length</div>
                  <div className="text-sm font-semibold text-[#E8F0FA]">
                    {selectedTarget.estLengthM} m
                  </div>
                </div>
                <div>
                  <div className="text-[#6C829E]">Coordinates</div>
                  <div className="text-sm font-semibold text-[#E8F0FA]">
                    {selectedTarget.lat.toFixed(2)}, {selectedTarget.lon.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[#6C829E]">Confidence</div>
                  <div className="text-sm font-semibold text-emerald-400">
                    {Math.round(selectedTarget.confidence * 100)}%
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 20 Candidate Icebergs Catalog (Day 5 [C]) */}
          <div className="rounded-md border border-[#1D2A3D] bg-[#0D1420] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold tracking-wider text-[#9CB0C9] uppercase">
                  Candidate Bright Iceberg Targets ({visibleTargets.length} / {activeClip.targets.length})
                </h2>
                <p className="mt-0.5 text-[11px] text-[#7C93B0]">
                  Click any target to inspect reticle & 512×512 tile location
                </p>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px] text-[#9CB0C9]">
                <label htmlFor="tcr-slider">Min ΔdB</label>
                <input
                  id="tcr-slider"
                  type="range"
                  min={2}
                  max={14}
                  step={0.5}
                  value={contrastThresholdDb}
                  onChange={(e) => setContrastThresholdDb(Number(e.target.value))}
                  className="w-20 accent-amber-400"
                />
                <span className="w-10 text-right tabular-nums">+{contrastThresholdDb.toFixed(1)}</span>
              </div>
            </div>

            <div className="max-h-[430px] overflow-y-auto border-t border-[#1D2A3D]">
              <table className="w-full text-left font-mono text-xs tabular-nums">
                <thead className="sticky top-0 bg-[#0B111C] text-[11px] text-[#7C93B0]">
                  <tr className="border-b border-[#1D2A3D]">
                    <th className="py-2 pr-2 font-medium">ID</th>
                    <th className="py-2 px-2 font-medium">Tile</th>
                    <th className="py-2 px-2 text-right font-medium">HH dB</th>
                    <th className="py-2 px-2 text-right font-medium">ΔdB</th>
                    <th className="py-2 pl-2 text-right font-medium">Length</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#162131]">
                  {visibleTargets.map((t) => {
                    const isSel = selectedTarget?.id === t.id;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setSelectedTargetId(t.id)}
                        className={`cursor-pointer transition-colors ${
                          isSel
                            ? 'bg-[#13253B] text-white'
                            : 'text-[#C8D8EC] hover:bg-[#101A28]'
                        }`}
                      >
                        <td className="py-2 pr-2 font-semibold text-amber-300">{t.id}</td>
                        <td className="py-2 px-2 text-[#8DA3BE]">{t.tileId}</td>
                        <td className="py-2 px-2 text-right">{t.peakHhDb.toFixed(1)}</td>
                        <td className="py-2 px-2 text-right text-sky-300">
                          +{t.contrastDb.toFixed(1)}
                        </td>
                        <td className="py-2 pl-2 text-right">{t.estLengthM} m</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

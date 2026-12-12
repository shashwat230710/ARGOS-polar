import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, LocateFixed, Minus, Plus, RotateCcw } from 'lucide-react';
import {
  ANTARCTIC_COASTLINE_POLY,
  POLAR_STATIONS,
  projectPolar,
  sampleSicField,
  SVALBARD_COASTLINE_POLY,
  USNIC_TABULAR_BERGS,
  type AreaOfInterest,
  type SatelliteScene,
} from '../lib/polarData';
import type { SarClipData } from '../lib/sarProcessing';
import type { RoutePlanResult } from '../lib/routingEngine';

export interface MapLayerState {
  gibsBasemap: boolean;
  sicField: boolean;
  sicOpacity: number;
  sicContours: boolean;
  sarClipOverlay: boolean;
  sarOpacity: number;
  sceneFootprints: boolean;
  landBuffer: boolean;
  tabularBergs: boolean;
  sarTargets: boolean;
  stations: boolean;
  windCurrents: boolean;
  routePath: boolean;
}

interface PolarMapCanvasProps {
  aoi: AreaOfInterest;
  layers: MapLayerState;
  scenes: SatelliteScene[];
  selectedSceneId: string;
  onSelectScene: (sceneId: string) => void;
  sarClip: SarClipData | null;
  routePlan: RoutePlanResult | null;
  dayOffset: number;
  windSpeedMs: number;
  windDirDeg: number;
  currentUo: number;
  currentVo: number;
  pickDestinationMode: boolean;
  onPickDestination: (lon: number, lat: number) => void;
}

interface ViewBox {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

function getInitialViewBox(aoi: AreaOfInterest): ViewBox {
  if (aoi.region === 'Arctic') {
    return { minLon: -2, maxLon: 22, minLat: 74.8, maxLat: 81.4 };
  }
  // Full East Antarctic operational corridor with comfortable HUD breathing room
  return { minLon: 0, maxLon: 90, minLat: -73.4, maxLat: -56.4 };
}

function getAoiZoomBox(aoi: AreaOfInterest): ViewBox {
  const [minLon, minLat, maxLon, maxLat] = aoi.bbox;
  const padLon = (maxLon - minLon) * 0.25;
  const padLat = (maxLat - minLat) * 0.28;
  return {
    minLon: minLon - padLon,
    maxLon: maxLon + padLon,
    minLat: minLat - padLat,
    maxLat: maxLat + padLat,
  };
}

function sicToRgba(sic: number, alpha: number): [number, number, number, number] {
  if (sic < 0.08) return [0, 0, 0, 0];
  // Scientific polar sea-ice ramp: deep ice-slate -> cyan-blue -> glacial ice white
  const t = Math.max(0, Math.min(1, (sic - 0.08) / 0.92));
  let r: number;
  let g: number;
  let b: number;
  if (t < 0.35) {
    const u = t / 0.35;
    r = 16 + u * 22;
    g = 62 + u * 70;
    b = 112 + u * 78;
  } else if (t < 0.72) {
    const u = (t - 0.35) / 0.37;
    r = 38 + u * 94;
    g = 132 + u * 70;
    b = 190 + u * 44;
  } else {
    const u = (t - 0.72) / 0.28;
    r = 132 + u * 108;
    g = 202 + u * 45;
    b = 234 + u * 20;
  }
  return [Math.round(r), Math.round(g), Math.round(b), Math.round(alpha * 255)];
}

export function PolarMapCanvas({
  aoi,
  layers,
  scenes,
  selectedSceneId,
  onSelectScene,
  sarClip,
  routePlan,
  dayOffset,
  windSpeedMs,
  windDirDeg,
  currentUo,
  currentVo,
  pickDestinationMode,
  onPickDestination,
}: PolarMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 820, height: 580 });
  const [viewBox, setViewBox] = useState<ViewBox>(() => getInitialViewBox(aoi));
  const [cursorInfo, setCursorInfo] = useState<{
    lon: number;
    lat: number;
    xKm: number;
    yKm: number;
    sicPct: number;
  } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startBox: ViewBox;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    startBox: viewBox,
  });

  // Load optional NASA GIBS EPSG:3031 tile preview softly (never blocks or breaks if offline)
  const [gibsTileImg, setGibsTileImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!layers.gibsBasemap || aoi.region !== 'Antarctic') {
      setGibsTileImg(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setGibsTileImg(img);
    img.onerror = () => setGibsTileImg(null);
    img.src =
      'https://gibs.earthdata.nasa.gov/wmts/epsg3031/best/BlueMarble_ShadedRelief_Bathymetry/default/500m/0/0/0.jpeg';
  }, [layers.gibsBasemap, aoi.region]);

  // Reset view when switching between Antarctic and Arctic regions
  useEffect(() => {
    setViewBox(getInitialViewBox(aoi));
  }, [aoi.region]);

  // Observe container resize for crisp retina rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(320, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Pre-build offscreen SAR dB bitmap whenever sarClip changes
  const sarOffscreen = useMemo(() => {
    if (!sarClip || typeof document === 'undefined') return null;
    const off = document.createElement('canvas');
    off.width = sarClip.width;
    off.height = sarClip.height;
    const ctx = off.getContext('2d');
    if (!ctx) return null;
    const imgData = ctx.createImageData(sarClip.width, sarClip.height);
    for (let i = 0; i < sarClip.hhDb.length; i++) {
      const db = sarClip.hhDb[i];
      const norm = Math.max(0, Math.min(1, (db + 28) / 26));
      const v = Math.round(norm * 255);
      const isBuf = sarClip.bufferedLandMask[i] === 1;
      const isLand = sarClip.landMask[i] === 1;
      const p = i * 4;
      if (isLand) {
        imgData.data[p] = 36;
        imgData.data[p + 1] = 48;
        imgData.data[p + 2] = 64;
        imgData.data[p + 3] = 220;
      } else if (isBuf) {
        imgData.data[p] = 180;
        imgData.data[p + 1] = 120;
        imgData.data[p + 2] = 32;
        imgData.data[p + 3] = 175;
      } else {
        // High-contrast calibrated SAR grayscale with subtle polar-blue tint
        imgData.data[p] = Math.round(v * 0.88);
        imgData.data[p + 1] = Math.round(v * 0.96);
        imgData.data[p + 2] = Math.min(255, Math.round(v * 1.08));
        imgData.data[p + 3] = 240;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return off;
  }, [sarClip]);

  const lonToX = useCallback(
    (lon: number) => ((lon - viewBox.minLon) / (viewBox.maxLon - viewBox.minLon)) * size.width,
    [viewBox, size.width]
  );

  const latToY = useCallback(
    (lat: number) => ((viewBox.maxLat - lat) / (viewBox.maxLat - viewBox.minLat)) * size.height,
    [viewBox, size.height]
  );

  const xToLon = useCallback(
    (x: number) => viewBox.minLon + (x / size.width) * (viewBox.maxLon - viewBox.minLon),
    [viewBox, size.width]
  );

  const yToLat = useCallback(
    (y: number) => viewBox.maxLat - (y / size.height) * (viewBox.maxLat - viewBox.minLat),
    [viewBox, size.height]
  );

  // Main high-DPI Canvas render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Deep polar bathymetric ocean backdrop
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, size.height);
    oceanGrad.addColorStop(0, '#071322');
    oceanGrad.addColorStop(0.65, '#091A2E');
    oceanGrad.addColorStop(1, '#0B2036');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, size.width, size.height);

    // Optional NASA GIBS EPSG:3031 WMTS imagery blend
    if (layers.gibsBasemap && gibsTileImg) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.drawImage(gibsTileImg, 0, 0, size.width, size.height);
      ctx.restore();
    }

    // 2. NSIDC G02202 25 km Sea-Ice Concentration Field
    if (layers.sicField) {
      const gridW = 110;
      const gridH = 74;
      const off = document.createElement('canvas');
      off.width = gridW;
      off.height = gridH;
      const octx = off.getContext('2d');
      if (octx) {
        const img = octx.createImageData(gridW, gridH);
        const sicSamples = new Float32Array(gridW * gridH);
        for (let r = 0; r < gridH; r++) {
          const lat = viewBox.maxLat - (r / (gridH - 1)) * (viewBox.maxLat - viewBox.minLat);
          for (let c = 0; c < gridW; c++) {
            const lon = viewBox.minLon + (c / (gridW - 1)) * (viewBox.maxLon - viewBox.minLon);
            const sic = sampleSicField(lon, lat, dayOffset, aoi.region);
            sicSamples[r * gridW + c] = sic;
            const [cr, cg, cb, ca] = sicToRgba(sic, layers.sicOpacity);
            const p = (r * gridW + c) * 4;
            img.data[p] = cr;
            img.data[p + 1] = cg;
            img.data[p + 2] = cb;
            img.data[p + 3] = ca;
          }
        }
        octx.putImageData(img, 0, 0);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, 0, 0, size.width, size.height);
        ctx.restore();

        // 15% MIZ & 40% Pack Ice smooth Marching Squares isolines
        if (layers.sicContours) {
          const drawContour = (threshold: number, stroke: string, dash: number[]) => {
            ctx.save();
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.4;
            ctx.setLineDash(dash);
            ctx.beginPath();
            const dx = size.width / (gridW - 1);
            const dy = size.height / (gridH - 1);

            for (let r = 0; r < gridH - 1; r++) {
              for (let c = 0; c < gridW - 1; c++) {
                const v0 = sicSamples[r * gridW + c];
                const v1 = sicSamples[r * gridW + c + 1];
                const v2 = sicSamples[(r + 1) * gridW + c + 1];
                const v3 = sicSamples[(r + 1) * gridW + c];
                const x = c * dx;
                const y = r * dy;

                const pts: [number, number][] = [];
                const interp = (a: number, b: number) =>
                  Math.max(0, Math.min(1, (threshold - a) / (b - a + 1e-9)));

                if ((v0 < threshold) !== (v1 < threshold)) {
                  pts.push([x + interp(v0, v1) * dx, y]);
                }
                if ((v1 < threshold) !== (v2 < threshold)) {
                  pts.push([x + dx, y + interp(v1, v2) * dy]);
                }
                if ((v3 < threshold) !== (v2 < threshold)) {
                  pts.push([x + interp(v3, v2) * dx, y + dy]);
                }
                if ((v0 < threshold) !== (v3 < threshold)) {
                  pts.push([x, y + interp(v0, v3) * dy]);
                }

                if (pts.length >= 2) {
                  ctx.moveTo(pts[0][0], pts[0][1]);
                  ctx.lineTo(pts[1][0], pts[1][1]);
                  if (pts.length === 4) {
                    ctx.moveTo(pts[2][0], pts[2][1]);
                    ctx.lineTo(pts[3][0], pts[3][1]);
                  }
                }
              }
            }
            ctx.stroke();
            ctx.restore();
          };
          drawContour(0.15, 'rgba(56, 189, 248, 0.72)', [5, 4]);
          drawContour(0.4, 'rgba(245, 158, 11, 0.78)', []);
        }
      }
    }

    // 3. Polar Graticule (Longitude & Latitude hairlines)
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 178, 212, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(148, 178, 212, 0.55)';

    const lonStep = viewBox.maxLon - viewBox.minLon > 30 ? 10 : 4;
    const firstLon = Math.ceil(viewBox.minLon / lonStep) * lonStep;
    for (let lon = firstLon; lon <= viewBox.maxLon; lon += lonStep) {
      const x = lonToX(lon);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.height);
      ctx.stroke();
      ctx.fillText(`${Math.abs(lon)}°${lon >= 0 ? 'E' : 'W'}`, x + 4, 14);
    }

    const latStep = viewBox.maxLat - viewBox.minLat > 8 ? 2 : 1;
    const firstLat = Math.ceil(viewBox.minLat / latStep) * latStep;
    for (let lat = firstLat; lat <= viewBox.maxLat; lat += latStep) {
      const y = latToY(lat);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size.width, y);
      ctx.stroke();
      ctx.fillText(`${Math.abs(lat)}°${lat < 0 ? 'S' : 'N'}`, 8, y - 4);
    }
    ctx.restore();

    // 4. Calibrated Sentinel-1 SAR dB Clip projected inside AOI bounding box
    if (layers.sarClipOverlay && sarClip && sarOffscreen) {
      const [bMinLon, bMinLat, bMaxLon, bMaxLat] = sarClip.bbox;
      const x0 = lonToX(bMinLon);
      const y0 = latToY(bMaxLat);
      const w = lonToX(bMaxLon) - x0;
      const h = latToY(bMinLat) - y0;

      ctx.save();
      ctx.globalAlpha = layers.sarOpacity;
      ctx.drawImage(sarOffscreen, x0, y0, w, h);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x0, y0, w, h);

      // Clean map label for active calibrated SAR clip
      ctx.fillStyle = 'rgba(7, 11, 18, 0.85)';
      ctx.fillRect(x0, Math.max(20, y0 - 18), 220, 17);
      ctx.fillStyle = '#7DD3FC';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(
        `S1 EW GRD · ${sarClip.filterMode.toUpperCase()} · dB`,
        x0 + 6,
        Math.max(32, y0 - 6)
      );
      ctx.restore();
    }

    // 5. Continental Antarctica / Svalbard Coastline & 2 km Buffer Mask
    const coastPoly = aoi.region === 'Arctic' ? SVALBARD_COASTLINE_POLY : ANTARCTIC_COASTLINE_POLY;
    ctx.save();
    ctx.beginPath();
    coastPoly.forEach(([lon, lat], i) => {
      const x = lonToX(lon);
      const y = latToY(lat);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();

    if (layers.landBuffer) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.52)';
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#182433';
    ctx.fill();
    ctx.strokeStyle = '#7C93B0';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // 6. Sentinel-1 Scene Footprints (from /api/v1/satellite/scenes)
    if (layers.sceneFootprints) {
      for (const scene of scenes) {
        const isSelected = scene.id === selectedSceneId;
        ctx.save();
        ctx.beginPath();
        scene.footprint.forEach(([lon, lat], idx) => {
          const x = lonToX(lon);
          const y = latToY(lat);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = isSelected
          ? 'rgba(14, 165, 233, 0.14)'
          : 'rgba(148, 163, 184, 0.05)';
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#38BDF8' : 'rgba(148, 163, 184, 0.5)';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.setLineDash(isSelected ? [] : [5, 4]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Wind & Ocean Current Vector Grid
    if (layers.windCurrents) {
      ctx.save();
      const windRad = ((windDirDeg + 180) * Math.PI) / 180;
      const wLen = Math.min(24, Math.max(10, windSpeedMs * 1.4));
      const cAngle = Math.atan2(-currentVo, currentUo);
      const cLen = Math.min(20, Math.max(9, Math.hypot(currentUo, currentVo) * 85));

      for (let r = 1; r <= 5; r++) {
        for (let c = 1; c <= 7; c++) {
          const x = (c / 8) * size.width;
          const y = (r / 6) * size.height;
          // Wind arrow (muted cyan)
          const wx2 = x + Math.sin(windRad) * wLen;
          const wy2 = y - Math.cos(windRad) * wLen;
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(wx2, wy2);
          ctx.stroke();

          // Ocean current vector (amber)
          const cx2 = x + Math.cos(cAngle) * cLen;
          const cy2 = y + Math.sin(cAngle) * cLen;
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.5)';
          ctx.beginPath();
          ctx.moveTo(x + 4, y + 6);
          ctx.lineTo(cx2 + 4, cy2 + 6);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 8. USNIC Tabular Icebergs & Safety Buffers
    if (layers.tabularBergs && aoi.region === 'Antarctic') {
      for (const berg of USNIC_TABULAR_BERGS) {
        const x = lonToX(berg.lon);
        const y = latToY(berg.lat);
        if (x < -40 || x > size.width + 40 || y < -40 || y > size.height + 40) continue;

        // Safety exclusion ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.12)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(251, 113, 133, 0.72)';
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Iceberg polygon glyph
        ctx.beginPath();
        ctx.moveTo(x, y - 5.5);
        ctx.lineTo(x + 6, y + 3.5);
        ctx.lineTo(x - 6, y + 3.5);
        ctx.closePath();
        ctx.fillStyle = '#F8FAFC';
        ctx.fill();
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.font = '600 10px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#FDA4AF';
        ctx.fillText(berg.id, x + 10, y + 3);
        ctx.restore();
      }
    }

    // 9. 20 Candidate Bright SAR Iceberg Targets inside active clip
    if (layers.sarTargets && sarClip) {
      ctx.save();
      for (const t of sarClip.targets) {
        const x = lonToX(t.lon);
        const y = latToY(t.lat);
        if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#F59E0B';
        ctx.fill();
        ctx.strokeStyle = '#070B12';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 10. Planned Safe Polar Route Corridor
    if (layers.routePath && routePlan && routePlan.reachable && routePlan.waypoints.length > 1) {
      ctx.save();
      // Subtle glow underlay
      ctx.beginPath();
      routePlan.waypoints.forEach((wp, i) => {
        const x = lonToX(wp.lon);
        const y = latToY(wp.lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Primary navigable track
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Waypoint ticks every few nodes
      routePlan.waypoints.forEach((wp, i) => {
        if (i === 0 || i === routePlan.waypoints.length - 1 || i % 5 === 0) {
          const x = lonToX(wp.lon);
          const y = latToY(wp.lat);
          ctx.beginPath();
          ctx.arc(x, y, i === 0 || i === routePlan.waypoints.length - 1 ? 5 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle =
            i === 0 ? '#10B981' : i === routePlan.waypoints.length - 1 ? '#F59E0B' : '#E0F2FE';
          ctx.fill();
          ctx.strokeStyle = '#070B12';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      });
      ctx.restore();
    }

    // 11. Polar Research Stations
    if (layers.stations) {
      const hem = aoi.region === 'Arctic' ? 'north' : 'south';
      const visibleStations = POLAR_STATIONS.filter((s) => s.hemisphere === hem);
      for (const st of visibleStations) {
        const x = lonToX(st.lon);
        const y = latToY(st.lat);
        if (x < -20 || x > size.width + 20 || y < -20 || y > size.height + 20) continue;

        ctx.save();
        ctx.fillStyle = '#0EA5E9';
        ctx.strokeStyle = '#E8F0FA';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.rect(x - 4, y - 4, 8, 8);
        ctx.fill();
        ctx.stroke();

        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        const alignRight = x > size.width - 130;
        ctx.textAlign = alignRight ? 'right' : 'left';
        const labelX = alignRight ? x - 9 : x + 9;
        const labelY = y + 4;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(7, 11, 18, 0.9)';
        ctx.strokeText(st.name, labelX, labelY);
        ctx.fillStyle = '#E8F0FA';
        ctx.fillText(st.name, labelX, labelY);
        ctx.restore();
      }
    }

    ctx.restore();
  }, [
    size,
    viewBox,
    aoi,
    layers,
    gibsTileImg,
    dayOffset,
    sarClip,
    sarOffscreen,
    scenes,
    selectedSceneId,
    routePlan,
    windSpeedMs,
    windDirDeg,
    currentUo,
    currentVo,
    lonToX,
    latToY,
  ]);

  const zoomBy = (factor: number) => {
    setViewBox((prev) => {
      const cLon = (prev.minLon + prev.maxLon) * 0.5;
      const cLat = (prev.minLat + prev.maxLat) * 0.5;
      const halfLon = Math.max(2.5, Math.min(55, (prev.maxLon - prev.minLon) * 0.5 * factor));
      const halfLat = Math.max(1.2, Math.min(18, (prev.maxLat - prev.minLat) * 0.5 * factor));
      return {
        minLon: cLon - halfLon,
        maxLon: cLon + halfLon,
        minLat: cLat - halfLat,
        maxLat: cLat + halfLat,
      };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startBox: viewBox,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const lon = xToLon(px);
    const lat = yToLat(py);
    const proj = projectPolar(lon, lat, aoi.region === 'Arctic' ? 'north' : 'south');
    const sic = sampleSicField(lon, lat, dayOffset, aoi.region);

    setCursorInfo({
      lon: Number(lon.toFixed(2)),
      lat: Number(lat.toFixed(2)),
      xKm: Math.round(proj.x / 1000),
      yKm: Math.round(proj.y / 1000),
      sicPct: Math.round(sic * 100),
    });

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      const dLon = -(dx / size.width) * (dragRef.current.startBox.maxLon - dragRef.current.startBox.minLon);
      const dLat = (dy / size.height) * (dragRef.current.startBox.maxLat - dragRef.current.startBox.minLat);
      setViewBox({
        minLon: dragRef.current.startBox.minLon + dLon,
        maxLon: dragRef.current.startBox.maxLon + dLon,
        minLat: dragRef.current.startBox.minLat + dLat,
        maxLat: dragRef.current.startBox.maxLat + dLat,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasDrag = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasDrag) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const lon = xToLon(e.clientX - rect.left);
    const lat = yToLat(e.clientY - rect.top);

    if (pickDestinationMode) {
      onPickDestination(Number(lon.toFixed(3)), Number(lat.toFixed(3)));
      return;
    }

    // Check if user clicked inside a Sentinel-1 scene footprint
    for (const scene of scenes) {
      const lons = scene.footprint.map((p) => p[0]);
      const lats = scene.footprint.map((p) => p[1]);
      if (
        lon >= Math.min(...lons) &&
        lon <= Math.max(...lons) &&
        lat >= Math.min(...lats) &&
        lat <= Math.max(...lats)
      ) {
        onSelectScene(scene.id);
        break;
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    zoomBy(e.deltaY > 0 ? 1.15 : 0.86);
  };

  return (
    <div
      ref={containerRef}
      data-testid="polar-map-stage"
      className="relative flex-1 overflow-hidden bg-[#071322]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setCursorInfo(null);
        }}
        onWheel={handleWheel}
        className={`block h-full w-full ${
          pickDestinationMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Top-left Projection & Mode Context Strip */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-3 rounded-md border border-[#1D2A3D] bg-[#070B12]/90 px-3 py-1.5 font-mono text-xs text-[#9CB0C9]">
        <span className="font-semibold text-[#E8F0FA]">{aoi.crs}</span>
        <span aria-hidden="true">·</span>
        <span>{aoi.name}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">Day {dayOffset >= 0 ? `+${dayOffset}` : dayOffset}</span>
        {pickDestinationMode && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-amber-400">Click ocean to set destination</span>
          </>
        )}
      </div>

      {/* Top-right Map Viewport Controls */}
      <div className="absolute top-3 right-3 flex items-center gap-1 rounded-md border border-[#1D2A3D] bg-[#070B12]/90 p-1">
        <button
          type="button"
          onClick={() => zoomBy(0.78)}
          aria-label="Zoom in map"
          className="inline-flex h-8 w-8 items-center justify-center rounded text-[#9CB0C9] hover:bg-[#142033] hover:text-white"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.28)}
          aria-label="Zoom out map"
          className="inline-flex h-8 w-8 items-center justify-center rounded text-[#9CB0C9] hover:bg-[#142033] hover:text-white"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setViewBox(getAoiZoomBox(aoi))}
          aria-label="Focus active AOI"
          title="Focus active AOI"
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-[#9CB0C9] hover:bg-[#142033] hover:text-white"
        >
          <LocateFixed className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">AOI</span>
        </button>
        <button
          type="button"
          onClick={() => setViewBox(getInitialViewBox(aoi))}
          aria-label="Reset map view"
          title="Reset corridor view"
          className="inline-flex h-8 w-8 items-center justify-center rounded text-[#9CB0C9] hover:bg-[#142033] hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Bottom Non-Overlapping HUD Bar: Compact Legend + Live Crosshair */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-col gap-1 rounded-md border border-[#1D2A3D] bg-[#070B12]/92 px-2.5 py-1.5 text-[10px] text-[#9CB0C9]">
          <div className="flex items-center justify-between gap-3">
            <span className="font-medium text-[#C8D8EC]">SIC (G02202)</span>
            <span className="font-mono text-[#7C93B0]">15% MIZ · 40% Pack</span>
          </div>
          <div className="h-1.5 w-44 rounded-xs bg-gradient-to-r from-[#091A2E] via-[#2684BE] to-[#E8F7FE]" />
          <div className="flex justify-between font-mono text-[9px] tabular-nums text-[#7C93B0]">
            <span>0%</span>
            <span>15%</span>
            <span>40%</span>
            <span>70%</span>
            <span>100%</span>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-md border border-[#1D2A3D] bg-[#070B12]/92 px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-[#9CB0C9]">
          <Crosshair className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          {cursorInfo ? (
            <span className="whitespace-nowrap">
              {Math.abs(cursorInfo.lat).toFixed(2)}°{cursorInfo.lat < 0 ? 'S' : 'N'},{' '}
              {Math.abs(cursorInfo.lon).toFixed(2)}°{cursorInfo.lon >= 0 ? 'E' : 'W'} · X:{' '}
              {cursorInfo.xKm} km · Y: {cursorInfo.yKm} km · SIC {cursorInfo.sicPct}%
            </span>
          ) : (
            <span className="whitespace-nowrap">Hover map for EPSG & SIC readout</span>
          )}
        </div>
      </div>
    </div>
  );
}

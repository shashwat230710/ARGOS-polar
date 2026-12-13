export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export interface CanvasRenderProfile {
  tier: ViewportTier;
  isMobile: boolean;
  isSoftwareGl: boolean;
  pixelRatio: number;
  terrainStride: number;
  textureScale: number;
  waterSegmentsX: number;
  waterSegmentsZ: number;
  globeSegmentsW: number;
  globeSegmentsH: number;
  polylineToleranceM: number;
  iceShelfToleranceM: number;
  tubeRadialSegments: number;
  maxTubeSegments: number;
  useLightweightSecondaryLines: boolean;
  raycastThrottleMs: number;
  olUpdateWhileInteracting: boolean;
  olRenderBuffer: number;
}

export interface ProfileInput {
  viewportWidth: number;
  devicePixelRatio?: number;
  isSoftwareGl?: boolean;
  zoom2d?: number;
  cameraRadius3d?: number;
}

export interface SimplificationStats {
  originalVertices: number;
  simplifiedVertices: number;
  reductionPct: number;
  iceShelfFeatures: number;
  totalFeatures: number;
}

export function classifyViewportTier(viewportWidth: number): ViewportTier {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 768) return 'mobile';
  if (viewportWidth <= 1024) return 'tablet';
  return 'desktop';
}

/**
 * Computes deterministic 2D & 3D canvas rendering budgets tuned for mobile viewports,
 * zoom level, and software WebGL fallback while preserving visual fidelity.
 */
export function getCanvasRenderProfile(input: ProfileInput): CanvasRenderProfile {
  const width = Number.isFinite(input.viewportWidth) ? input.viewportWidth : 1280;
  const dpr = Math.max(1, Number.isFinite(input.devicePixelRatio) ? Number(input.devicePixelRatio) : 1);
  const isSoftwareGl = Boolean(input.isSoftwareGl);
  const tier = classifyViewportTier(width);
  const isMobile = tier === 'mobile';

  // Zoom factor: higher zoom2d (1..7) or smaller cameraRadius3d (45..260) means closer inspection -> tighter tolerance
  let zoomScale = 1.0;
  if (typeof input.zoom2d === 'number' && Number.isFinite(input.zoom2d)) {
    const zClamped = Math.max(1, Math.min(7, input.zoom2d));
    // Zoom 2 -> ~1.35x tolerance, Zoom 4 -> ~0.55x, Zoom 6 -> ~0.22x
    zoomScale = Math.pow(2, 2.4 - zClamped);
  } else if (typeof input.cameraRadius3d === 'number' && Number.isFinite(input.cameraRadius3d)) {
    const rClamped = Math.max(45, Math.min(280, input.cameraRadius3d));
    zoomScale = rClamped / 150;
  }
  zoomScale = Math.max(0.18, Math.min(2.6, zoomScale));

  const basePolylineTol = isMobile ? 9500 : tier === 'tablet' ? 5200 : 2400;
  const baseShelfTol = isMobile ? 13500 : tier === 'tablet' ? 7500 : 3200;

  const pixelRatio = isSoftwareGl
    ? 1
    : isMobile
    ? Math.min(dpr, 1.35)
    : tier === 'tablet'
    ? Math.min(dpr, 1.6)
    : Math.min(dpr, 2);

  return {
    tier,
    isMobile,
    isSoftwareGl,
    pixelRatio: Number(pixelRatio.toFixed(2)),
    terrainStride: isMobile ? 2 : 1,
    textureScale: isMobile ? 2 : tier === 'tablet' ? 3 : 4,
    waterSegmentsX: isMobile ? 24 : 48,
    waterSegmentsZ: isMobile ? 20 : 40,
    globeSegmentsW: isMobile ? 40 : 72,
    globeSegmentsH: isMobile ? 30 : 54,
    polylineToleranceM: Math.round(basePolylineTol * zoomScale),
    iceShelfToleranceM: Math.round(baseShelfTol * zoomScale),
    tubeRadialSegments: isMobile ? 5 : 8,
    maxTubeSegments: isMobile ? 64 : 180,
    useLightweightSecondaryLines: isMobile,
    raycastThrottleMs: isMobile ? 55 : 24,
    olUpdateWhileInteracting: !isMobile,
    olRenderBuffer: isMobile ? 48 : 100,
  };
}

function sqSegDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  let dx = bx - ax;
  let dy = by - ay;
  if (dx !== 0 || dy !== 0) {
    const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      ax = bx;
      ay = by;
    } else if (t > 0) {
      ax += dx * t;
      ay += dy * t;
    }
  }
  dx = px - ax;
  dy = py - ay;
  return dx * dx + dy * dy;
}

/**
 * Iterative Ramer-Douglas-Peucker polyline simplification for [x, y] coordinate arrays.
 * Preserves first and last vertices exactly and guarantees >= 2 points when input has >= 2.
 */
export function simplifyPolyline2D(
  coords: ReadonlyArray<ReadonlyArray<number>>,
  tolerance: number,
  maxPoints?: number
): Array<[number, number]> {
  if (!coords || coords.length === 0) return [];
  if (coords.length <= 2 || !Number.isFinite(tolerance) || tolerance <= 0) {
    return coords.map((pt) => [pt[0], pt[1]]);
  }

  const n = coords.length;
  const sqTol = tolerance * tolerance;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  // Iterative stack to avoid call-stack overflow on dense 10k+ vertex polylines
  const stack: number[] = [0, n - 1];
  while (stack.length > 0) {
    const end = stack.pop()!;
    const start = stack.pop()!;
    const ax = coords[start][0];
    const ay = coords[start][1];
    const bx = coords[end][0];
    const by = coords[end][1];

    let maxSqDist = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = sqSegDist2D(coords[i][0], coords[i][1], ax, ay, bx, by);
      if (d > maxSqDist) {
        maxSqDist = d;
        maxIdx = i;
      }
    }

    if (maxSqDist > sqTol && maxIdx !== -1) {
      keep[maxIdx] = 1;
      if (maxIdx - start > 1) {
        stack.push(start, maxIdx);
      }
      if (end - maxIdx > 1) {
        stack.push(maxIdx, end);
      }
    }
  }

  let out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push([coords[i][0], coords[i][1]]);
  }

  // Optional hard vertex cap for extreme mobile polylines (uniformly preserving endpoints)
  if (typeof maxPoints === 'number' && maxPoints >= 2 && out.length > maxPoints) {
    const capped: Array<[number, number]> = [out[0]];
    const step = (out.length - 1) / (maxPoints - 1);
    for (let k = 1; k < maxPoints - 1; k++) {
      capped.push(out[Math.round(k * step)]);
    }
    capped.push(out[out.length - 1]);
    out = capped;
  }

  return out;
}

/**
 * Simplifies a closed polygon ring (e.g., an Antarctic floating ice shelf boundary).
 * Preserves topological closure (first === last) and guarantees at least 4 coordinates
 * so polygons never degenerate into lines or vanish.
 */
export function simplifyPolygonRing2D(
  ring: ReadonlyArray<ReadonlyArray<number>>,
  tolerance: number
): Array<[number, number]> {
  if (!ring || ring.length < 4) {
    return ring ? ring.map((pt) => [pt[0], pt[1]]) : [];
  }
  if (!Number.isFinite(tolerance) || tolerance <= 0) {
    return ring.map((pt) => [pt[0], pt[1]]);
  }

  const first = ring[0];
  const last = ring[ring.length - 1];
  const isClosed = first[0] === last[0] && first[1] === last[1];
  const openRing = isClosed ? ring.slice(0, ring.length - 1) : ring.slice();
  if (openRing.length <= 3) {
    const out = openRing.map((pt) => [pt[0], pt[1]] as [number, number]);
    out.push([out[0][0], out[0][1]]);
    return out;
  }

  // Split ring at the point farthest from openRing[0] so closed-loop RDP stays symmetric
  let farIdx = Math.floor(openRing.length / 2);
  let maxDistSq = -1;
  for (let i = 1; i < openRing.length; i++) {
    const dx = openRing[i][0] - openRing[0][0];
    const dy = openRing[i][1] - openRing[0][1];
    const d2 = dx * dx + dy * dy;
    if (d2 > maxDistSq) {
      maxDistSq = d2;
      farIdx = i;
    }
  }

  const halfA = simplifyPolyline2D(openRing.slice(0, farIdx + 1), tolerance);
  const halfBInput: ReadonlyArray<ReadonlyArray<number>> = [...openRing.slice(farIdx), openRing[0]];
  const halfB = simplifyPolyline2D(halfBInput, tolerance);

  const merged: Array<[number, number]> = [...halfA, ...halfB.slice(1)];

  // Ensure non-degenerate closed polygon (at least 3 unique vertices + closing vertex = 4)
  if (merged.length < 4) {
    const p0 = openRing[0];
    const p1 = openRing[Math.floor(openRing.length / 3)];
    const p2 = openRing[Math.floor((openRing.length * 2) / 3)];
    return [
      [p0[0], p0[1]],
      [p1[0], p1[1]],
      [p2[0], p2[1]],
      [p0[0], p0[1]],
    ];
  }

  const lastPt = merged[merged.length - 1];
  if (lastPt[0] !== merged[0][0] || lastPt[1] !== merged[0][1]) {
    merged.push([merged[0][0], merged[0][1]]);
  }
  return merged;
}

export interface GeoJsonFeatureLike {
  type: 'Feature';
  properties?: Record<string, unknown> | null;
  geometry?: {
    type: string;
    coordinates: any;
  } | null;
}

export interface GeoJsonCollectionLike {
  type: 'FeatureCollection';
  features: GeoJsonFeatureLike[];
}

/**
 * Simplifies high-density Antarctic ice shelves and continental coastlines in a GeoJSON FeatureCollection.
 * Ice shelves receive iceShelfToleranceM (preserving shelf silhouette at mobile zoom);
 * land polygons use 0.85x tolerance to keep coastlines razor crisp.
 */
export function simplifyGeoJsonIceShelves(
  geojson: GeoJsonCollectionLike,
  iceShelfToleranceM: number
): { featureCollection: GeoJsonCollectionLike; stats: SimplificationStats } {
  let originalVertices = 0;
  let simplifiedVertices = 0;
  let iceShelfFeatures = 0;

  const features = (geojson?.features || []).map((feat) => {
    const geom = feat?.geometry;
    if (!geom || !geom.coordinates) return feat;
    const isIceShelf = feat?.properties?.kind === 'iceshelf';
    if (isIceShelf) iceShelfFeatures++;
    const tol = isIceShelf ? iceShelfToleranceM : iceShelfToleranceM * 0.85;

    if (geom.type === 'Polygon') {
      const rings = (geom.coordinates as number[][][]).map((ring) => {
        originalVertices += ring.length;
        const next = simplifyPolygonRing2D(ring, tol);
        simplifiedVertices += next.length;
        return next;
      });
      return {
        ...feat,
        geometry: { ...geom, coordinates: rings },
      };
    }

    if (geom.type === 'MultiPolygon') {
      const polys = (geom.coordinates as number[][][][]).map((poly) =>
        poly.map((ring) => {
          originalVertices += ring.length;
          const next = simplifyPolygonRing2D(ring, tol);
          simplifiedVertices += next.length;
          return next;
        })
      );
      return {
        ...feat,
        geometry: { ...geom, coordinates: polys },
      };
    }

    if (geom.type === 'LineString') {
      const pts = geom.coordinates as number[][];
      originalVertices += pts.length;
      const next = simplifyPolyline2D(pts, tol);
      simplifiedVertices += next.length;
      return {
        ...feat,
        geometry: { ...geom, coordinates: next },
      };
    }

    return feat;
  });

  const reductionPct =
    originalVertices > 0
      ? Number((((originalVertices - simplifiedVertices) / originalVertices) * 100).toFixed(1))
      : 0;

  return {
    featureCollection: {
      type: 'FeatureCollection',
      features,
    },
    stats: {
      originalVertices,
      simplifiedVertices,
      reductionPct,
      iceShelfFeatures,
      totalFeatures: features.length,
    },
  };
}

/**
 * Paints ice-shelf rims, continental coastlines, and topographic contours directly into
 * a raw RGBA Uint8ClampedArray buffer (eliminating thousands of per-cell Canvas2D fillRect calls).
 */
export function paintCoastlineAndContoursToBuffer(
  buf: Uint8ClampedArray,
  W: number,
  H: number,
  surfData: ArrayLike<number>,
  elevData: ArrayLike<number>
): { rimPixels: number; contourPixels: number } {
  let rimPixels = 0;
  let contourPixels = 0;
  const levels = [1000, 2000, 2800];

  for (let r = 1; r < H - 1; r++) {
    const rowOff = r * W;
    const downOff = (r + 1) * W;
    for (let c = 1; c < W - 1; c++) {
      const idx = rowOff + c;
      const sType = Math.round(surfData[idx] || 0);
      if (sType < 1) continue;

      const sRight = Math.round(surfData[idx + 1] || 0);
      const sDown = Math.round(surfData[downOff + c] || 0);
      const p = idx * 4;

      if (sRight === 0 || sDown === 0) {
        // Ice shelf cyan rim vs continental slate coastline blended directly into RGBA buffer
        const alpha = sType === 3 ? 0.9 : 0.85;
        const rr = sType === 3 ? 56 : 148;
        const gg = sType === 3 ? 189 : 163;
        const bb = sType === 3 ? 248 : 184;
        buf[p] = Math.round(buf[p] * (1 - alpha) + rr * alpha);
        buf[p + 1] = Math.round(buf[p + 1] * (1 - alpha) + gg * alpha);
        buf[p + 2] = Math.round(buf[p + 2] * (1 - alpha) + bb * alpha);
        rimPixels++;
        continue;
      }

      if (sType === 2) {
        const e0 = elevData[idx] || 0;
        const eR = elevData[idx + 1] || 0;
        const eD = elevData[downOff + c] || 0;
        for (let k = 0; k < 3; k++) {
          const level = levels[k];
          if (
            (e0 < level && eR >= level) ||
            (e0 >= level && eR < level) ||
            (e0 < level && eD >= level)
          ) {
            const a = 0.42;
            buf[p] = Math.round(buf[p] * (1 - a) + 71 * a);
            buf[p + 1] = Math.round(buf[p + 1] * (1 - a) + 85 * a);
            buf[p + 2] = Math.round(buf[p + 2] * (1 - a) + 105 * a);
            contourPixels++;
            break;
          }
        }
      }
    }
  }

  return { rimPixels, contourPixels };
}

/**
 * Computes mobile-friendly zoom bucket so 2D OpenLayers geometry re-simplification
 * only runs when crossing meaningful zoom thresholds (avoiding thrashing during pinch-zoom).
 */
export function getZoomSimplificationBucket(zoom2d: number): number {
  if (!Number.isFinite(zoom2d)) return 2;
  if (zoom2d < 2.4) return 1.5;
  if (zoom2d < 3.8) return 3.0;
  if (zoom2d < 5.2) return 4.5;
  return 6.0;
}

/**
 * Recursively disposes geometries and materials in a Three.js Object3D tree
 * to prevent WebGL VRAM leaks when rebuilding dynamic overlays on mobile GPUs.
 */
export function disposeObject3DTree(root: any): { geometriesDisposed: number; materialsDisposed: number } {
  let geometriesDisposed = 0;
  let materialsDisposed = 0;
  if (!root) return { geometriesDisposed, materialsDisposed };

  const disposeNode = (node: any) => {
    if (!node) return;
    if (Array.isArray(node.children)) {
      for (let i = node.children.length - 1; i >= 0; i--) {
        disposeNode(node.children[i]);
      }
    }
    if (node.geometry && typeof node.geometry.dispose === 'function') {
      node.geometry.dispose();
      geometriesDisposed++;
    }
    if (node.material) {
      if (Array.isArray(node.material)) {
        for (const m of node.material) {
          if (m && typeof m.dispose === 'function') {
            m.dispose();
            materialsDisposed++;
          }
        }
      } else if (typeof node.material.dispose === 'function') {
        node.material.dispose();
        materialsDisposed++;
      }
    }
  };

  disposeNode(root);
  return { geometriesDisposed, materialsDisposed };
}

import * as THREE from 'three';

export interface PolarIcebreakerParts {
  group: THREE.Group;
  radarBar: THREE.Mesh;
  radarCone: THREE.Mesh;
  wakeGroup: THREE.Group;
}

/**
 * Create a deterministic procedural surface roughness/grain CanvasTexture
 * (zero external network fetches, zero 404 risk).
 */
export function createProceduralIceRoughnessTexture(size = 128): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = Math.sin(x * 0.28 + y * 0.14) * 0.5 + 0.5;
      const n2 = Math.cos(x * 0.62 - y * 0.44) * 0.5 + 0.5;
      const ridge = Math.abs(Math.sin((x * 0.16 + y * 0.22) * Math.PI * 0.5));
      const v = Math.round(95 + (n1 * 0.4 + n2 * 0.35 + ridge * 0.25) * 145);
      img.data[idx] = v;
      img.data[idx + 1] = v;
      img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  // Roughness / bump data textures remain linear (NoColorSpace)
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Create a soft radial contact shadow CanvasTexture for grounded 3D models.
 */
export function createRadialContactShadowTexture(size = 96): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, size * 0.06, half, half, half);
  grad.addColorStop(0, 'rgba(2, 6, 18, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 6, 18, 0.34)');
  grad.addColorStop(1, 'rgba(2, 6, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Assemble a 10-part composite PBR Polar Research Icebreaker (`THREE.Group`),
 * pivoted at bottom-center with varied roughness/metalness across hull, deck,
 * glazed bridge, funnels, lifeboats, helideck, and radar mast.
 */
export function buildPolarIcebreakerModel(options: {
  inspectObj?: unknown;
  contactShadowTex?: THREE.Texture | null;
  castShadow?: boolean;
}): PolarIcebreakerParts {
  const { inspectObj, contactShadowTex = null, castShadow = false } = options;
  const group = new THREE.Group();
  group.name = 'PolarResearchIcebreaker';

  // 1. Primary Silhouette: Beveled Polar Icebreaker Hull (ExtrudeGeometry)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.55, -3.7);
  hullShape.lineTo(1.55, -3.7);
  hullShape.lineTo(1.75, 1.85);
  hullShape.lineTo(0.82, 4.45);
  hullShape.lineTo(0, 5.55); // Tapered icebreaking bow
  hullShape.lineTo(-0.82, 4.45);
  hullShape.lineTo(-1.75, 1.85);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 1.55,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.14,
    bevelSegments: 2,
  });
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.translate(0, 0.18, 0);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xa3e635,
    emissive: 0x4d7c0f,
    emissiveIntensity: 0.55,
    roughness: 0.34,
    metalness: 0.42,
  });
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = castShadow;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);

  // 2. Waterline Reinforced Ice-Belt Skirt (contrasting matte dark steel, roughness +0.34 delta)
  const skirtGeo = new THREE.BoxGeometry(3.45, 0.42, 7.6);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.25,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.position.set(0, 0.35, -0.1);
  group.add(skirtMesh);

  // 3. Brushed Metallic Foredeck & Aft Helideck Plate (high metalness, low roughness)
  const deckGeo = new THREE.BoxGeometry(2.85, 0.18, 3.25);
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.28,
    metalness: 0.82,
  });
  const helideck = new THREE.Mesh(deckGeo, deckMat);
  helideck.position.set(0, 1.92, -2.05);
  group.add(helideck);

  // 4. Helideck Circle Ring Accent
  const heliRingGeo = new THREE.RingGeometry(0.75, 0.96, 20);
  heliRingGeo.rotateX(-Math.PI / 2);
  const heliRingMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    side: THREE.DoubleSide,
  });
  const heliRing = new THREE.Mesh(heliRingGeo, heliRingMat);
  heliRing.position.set(0, 2.04, -2.05);
  group.add(heliRing);

  // 5. Lower Polar Accommodation Superstructure (matte arctic white)
  const lowerBridgeGeo = new THREE.BoxGeometry(2.55, 1.45, 2.95);
  const superMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.24,
    roughness: 0.62,
    metalness: 0.08,
  });
  const lowerBridge = new THREE.Mesh(lowerBridgeGeo, superMat);
  lowerBridge.position.set(0, 2.55, 0.55);
  lowerBridge.castShadow = castShadow;
  group.add(lowerBridge);

  // 6. Upper Command Bridge & Wing Deck
  const upperBridgeGeo = new THREE.BoxGeometry(2.85, 0.95, 1.55);
  const upperBridgeMat = new THREE.MeshStandardMaterial({
    color: 0xecfccb,
    emissive: 0x84cc16,
    emissiveIntensity: 0.35,
    roughness: 0.45,
    metalness: 0.18,
  });
  const upperBridge = new THREE.Mesh(upperBridgeGeo, upperBridgeMat);
  upperBridge.position.set(0, 3.68, 0.95);
  group.add(upperBridge);

  // 7. Panoramic Tinted Bridge Glazing (glossy reflective glass contrast)
  const glassGeo = new THREE.BoxGeometry(2.68, 0.42, 0.92);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.55,
    roughness: 0.08,
    metalness: 0.9,
  });
  const bridgeGlass = new THREE.Mesh(glassGeo, glassMat);
  bridgeGlass.position.set(0, 3.74, 1.38);
  group.add(bridgeGlass);

  // 8. Twin Inclined Polar Exhaust Funnels (brushed metallic stacks)
  const funnelGeo = new THREE.CylinderGeometry(0.24, 0.32, 1.35, 10);
  const funnelMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.36,
    metalness: 0.58,
  });
  const funnelPort = new THREE.Mesh(funnelGeo, funnelMat);
  funnelPort.position.set(-0.62, 3.82, -0.35);
  funnelPort.rotation.x = -0.18;
  const funnelStbd = new THREE.Mesh(funnelGeo, funnelMat);
  funnelStbd.position.set(0.62, 3.82, -0.35);
  funnelStbd.rotation.x = -0.18;
  group.add(funnelPort, funnelStbd);

  // 9. Twin High-Visibility Enclosed Lifeboats on Port & Starboard Davits
  const boatGeo = new THREE.CapsuleGeometry(0.22, 0.62, 4, 8);
  boatGeo.rotateX(Math.PI / 2);
  const boatMat = new THREE.MeshStandardMaterial({
    color: 0xfb923c,
    roughness: 0.32,
    metalness: 0.15,
  });
  const boatPort = new THREE.Mesh(boatGeo, boatMat);
  boatPort.position.set(-1.42, 2.38, 0.45);
  const boatStbd = new THREE.Mesh(boatGeo, boatMat);
  boatStbd.position.set(1.42, 2.38, 0.45);
  group.add(boatPort, boatStbd);

  // 10. Integrated Radar Mast, Spinning X-Band Bar, Beacon & Locator Beam
  const mastGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.45, 10);
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.25,
    metalness: 0.78,
  });
  const mast = new THREE.Mesh(mastGeo, mastMat);
  mast.position.set(0, 5.2, 0.85);
  group.add(mast);

  const radarBarGeo = new THREE.BoxGeometry(2.5, 0.2, 0.32);
  const radarBarMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
  const radarBar = new THREE.Mesh(radarBarGeo, radarBarMat);
  radarBar.position.set(0, 5.75, 0.85);
  group.add(radarBar);

  const beaconGeo = new THREE.SphereGeometry(0.55, 14, 14);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.set(0, 6.55, 0.85);
  group.add(beacon);

  // Translucent locator spire for globe-level legibility
  const beamGeo = new THREE.CylinderGeometry(0.14, 0.55, 10.5, 10);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xa3e635,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 6.8, 0.4);
  group.add(beam);

  // Forward radar sweep sector cone
  const radarConeGeo = new THREE.CircleGeometry(10.5, 24, Math.PI * 0.34, Math.PI * 0.32);
  radarConeGeo.rotateX(-Math.PI / 2);
  const radarConeMat = new THREE.MeshBasicMaterial({
    color: 0xa3e635,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const radarCone = new THREE.Mesh(radarConeGeo, radarConeMat);
  radarCone.position.set(0, 0.14, 4.4);
  group.add(radarCone);

  // Kelvin V-wave & stern foam wake
  const wakeGroup = new THREE.Group();
  const wakeWingMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const wakeGeo = new THREE.BoxGeometry(0.35, 0.12, 8.0);
  const wakePort = new THREE.Mesh(wakeGeo, wakeWingMat);
  wakePort.position.set(-2.75, 0.12, -6.3);
  wakePort.rotation.y = 0.28;
  const wakeStbd = new THREE.Mesh(wakeGeo, wakeWingMat);
  wakeStbd.position.set(2.75, 0.12, -6.3);
  wakeStbd.rotation.y = -0.28;

  const sternTrailGeo = new THREE.BoxGeometry(1.5, 0.1, 9.2);
  const sternTrailMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const sternTrail = new THREE.Mesh(sternTrailGeo, sternTrailMat);
  sternTrail.position.set(0, 0.1, -8.0);
  wakeGroup.add(wakePort, wakeStbd, sternTrail);
  group.add(wakeGroup);

  // Soft radial contact shadow beneath hull
  if (contactShadowTex) {
    const shadowGeo = new THREE.PlaneGeometry(7.2, 12.5);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.position.set(0, 0.04, 0.3);
    group.add(shadowPlane);
  }

  if (inspectObj) {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.inspect = inspectObj;
      }
    });
  }

  return { group, radarBar, radarCone, wakeGroup };
}

/**
 * Assemble a 6-part composite Antarctic Research Station complex (`THREE.Group`)
 * with elevated stilts, aerodynamic beveled habitat, geodesic radome, solar panel,
 * beacon spire, and contact shadow (bottom-center pivot).
 */
export function buildAntarcticStationModel(options: {
  colorHex: number;
  isPrimary: boolean;
  inspectObj?: unknown;
  contactShadowTex?: THREE.Texture | null;
}): THREE.Group {
  const { colorHex, isPrimary, inspectObj, contactShadowTex = null } = options;
  const group = new THREE.Group();
  group.name = 'AntarcticResearchStation';
  const s = isPrimary ? 1.0 : 0.76;

  // 1. Soft radial contact shadow pad flush on terrain
  if (contactShadowTex) {
    const shGeo = new THREE.PlaneGeometry(5.2 * s, 5.2 * s);
    shGeo.rotateX(-Math.PI / 2);
    const shMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const shMesh = new THREE.Mesh(shGeo, shMat);
    shMesh.position.set(0, 0.05, 0);
    group.add(shMesh);
  }

  // 2. Elevated Steel Snow-Stilts Platform
  const platformGeo = new THREE.BoxGeometry(2.6 * s, 0.28 * s, 1.8 * s);
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.32,
    metalness: 0.82,
  });
  const platform = new THREE.Mesh(platformGeo, steelMat);
  platform.position.set(0, 0.65 * s, 0);
  group.add(platform);

  const stiltGeo = new THREE.CylinderGeometry(0.08 * s, 0.1 * s, 0.65 * s, 6);
  const stiltOffsets: Array<[number, number]> = [
    [-1.05 * s, -0.68 * s],
    [1.05 * s, -0.68 * s],
    [-1.05 * s, 0.68 * s],
    [1.05 * s, 0.68 * s],
  ];
  for (const [sx, sz] of stiltOffsets) {
    const stilt = new THREE.Mesh(stiltGeo, steelMat);
    stilt.position.set(sx, 0.32 * s, sz);
    group.add(stilt);
  }

  // 3. Main Insulated Polar Habitat Module (beveled aerodynamic hull, matte composite)
  const habShape = new THREE.Shape();
  habShape.moveTo(-1.15 * s, 0);
  habShape.lineTo(1.15 * s, 0);
  habShape.lineTo(0.95 * s, 0.92 * s);
  habShape.lineTo(-0.95 * s, 0.92 * s);
  habShape.closePath();

  const habGeo = new THREE.ExtrudeGeometry(habShape, {
    depth: 1.45 * s,
    bevelEnabled: true,
    bevelThickness: 0.08 * s,
    bevelSize: 0.08 * s,
    bevelSegments: 2,
  });
  habGeo.translate(0, 0.78 * s, -0.72 * s);
  const habMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: colorHex,
    emissiveIntensity: 0.18,
    roughness: 0.68,
    metalness: 0.12,
  });
  const habMesh = new THREE.Mesh(habGeo, habMat);
  group.add(habMesh);

  // 4. Geodesic Satellite Radome
  const radomeGeo = new THREE.IcosahedronGeometry(0.62 * s, 1);
  const radomeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.24,
    metalness: 0.15,
  });
  const radome = new THREE.Mesh(radomeGeo, radomeMat);
  radome.position.set(-0.55 * s, 2.02 * s, 0);
  group.add(radome);

  // 5. Tilted Photovoltaic Solar Array Wing (glossy dark silicon)
  const solarGeo = new THREE.BoxGeometry(1.1 * s, 0.06 * s, 0.75 * s);
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.88,
  });
  const solar = new THREE.Mesh(solarGeo, solarMat);
  solar.position.set(1.55 * s, 0.95 * s, 0.45 * s);
  solar.rotation.x = 0.48;
  group.add(solar);

  // 6. Communications Mast + High-Visibility Beacon Crown
  const mastH = (isPrimary ? 4.4 : 3.0) * s;
  const mastGeo = new THREE.CylinderGeometry(0.14 * s, 0.22 * s, mastH, 10);
  const mastMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.6,
    roughness: 0.3,
    metalness: 0.55,
  });
  const mast = new THREE.Mesh(mastGeo, mastMat);
  mast.position.set(0.55 * s, 1.55 * s + mastH / 2, -0.15 * s);
  group.add(mast);

  const crownGeo = new THREE.OctahedronGeometry(isPrimary ? 0.65 : 0.48, 1);
  const crownMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.9,
    roughness: 0.18,
    metalness: 0.25,
  });
  const crown = new THREE.Mesh(crownGeo, crownMat);
  crown.position.set(0.55 * s, 1.75 * s + mastH, -0.15 * s);
  group.add(crown);

  if (inspectObj) {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.inspect = inspectObj;
      }
    });
  }

  return group;
}

/**
 * Assemble a 4-part composite Sculpted Tabular Iceberg (`THREE.Group`) with
 * faceted crystalline cliff walls, stepped firn snow cap, submerged turquoise
 * keel shelf, and waterline contact halo (bottom-center pivot).
 */
export function buildTabularIcebergModel(options: {
  length: number;
  width: number;
  height: number;
  seed?: number;
  iceRoughnessTex?: THREE.Texture | null;
  inspectObj?: unknown;
}): THREE.Group {
  const { length, width, height, seed = 1, iceRoughnessTex = null, inspectObj } = options;
  const group = new THREE.Group();
  group.name = 'SculptedTabularIceberg';

  const halfL = length * 0.5;
  const halfW = width * 0.5;

  // Deterministic multi-faceted tabular footprint polygon
  const shape = new THREE.Shape();
  const vertices: Array<[number, number]> = [
    [-halfL * 0.92, -halfW * 0.68],
    [-halfL * 0.25, -halfW * 1.02],
    [halfL * 0.58, -halfW * 0.88],
    [halfL * 1.0, -halfW * 0.15],
    [halfL * 0.82, halfW * 0.74],
    [halfL * 0.12, halfW * 0.98],
    [-halfL * 0.72, halfW * 0.82],
    [-halfL * 1.04, halfW * 0.12],
  ];
  vertices.forEach(([vx, vz], idx) => {
    const jitter = 1 + Math.sin(seed * 3.7 + idx * 1.9) * 0.08;
    if (idx === 0) shape.moveTo(vx * jitter, vz * jitter);
    else shape.lineTo(vx * jitter, vz * jitter);
  });
  shape.closePath();

  // 1. Primary Crystalline Tabular Cliff Body (low roughness, subtle clearcoat sheen)
  const cliffGeo = new THREE.ExtrudeGeometry(shape, {
    depth: height * 0.86,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.1,
    bevelSegments: 2,
  });
  cliffGeo.rotateX(-Math.PI / 2);
  cliffGeo.translate(0, 0.12, 0);

  const cliffMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.18,
    roughness: 0.24,
    metalness: 0.08,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    roughnessMap: iceRoughnessTex || null,
  });
  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  group.add(cliffMesh);

  // 2. Windswept Matte Firn Snow-Cap Plateau (strong roughness contrast: 0.86 vs 0.24)
  const capGeo = new THREE.ExtrudeGeometry(shape, {
    depth: height * 0.22,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 1,
  });
  capGeo.rotateX(-Math.PI / 2);
  capGeo.scale(0.88, 1, 0.88);
  capGeo.translate(0, height * 0.88, 0);

  const capMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.88,
    metalness: 0.0,
  });
  const capMesh = new THREE.Mesh(capGeo, capMat);
  group.add(capMesh);

  // 3. Secondary Stepped Fracture Terrace
  const shelfGeo = new THREE.BoxGeometry(length * 0.42, height * 0.44, width * 0.36);
  const shelfMesh = new THREE.Mesh(shelfGeo, cliffMat);
  shelfMesh.position.set(halfL * 0.62, height * 0.24, halfW * 0.42);
  shelfMesh.rotation.y = 0.35;
  group.add(shelfMesh);

  // 4. Translucent Submerged Turquoise Keel Apron (visible glacial waterline glow)
  const keelGeo = new THREE.CylinderGeometry(
    Math.max(halfL, halfW) * 1.06,
    Math.max(halfL, halfW) * 1.24,
    0.2,
    12
  );
  const keelMat = new THREE.MeshStandardMaterial({
    color: 0x06b6d4,
    emissive: 0x0891b2,
    emissiveIntensity: 0.42,
    roughness: 0.18,
    metalness: 0.1,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const keelMesh = new THREE.Mesh(keelGeo, keelMat);
  keelMesh.position.set(0, 0.08, 0);
  group.add(keelMesh);

  group.rotation.y = (seed * 0.65) % (Math.PI * 2);

  if (inspectObj) {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData.inspect = inspectObj;
      }
    });
  }

  return group;
}

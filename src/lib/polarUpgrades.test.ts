import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  extractMapsGroundingLinks,
  validateAnimateImagePayload,
  formatGeminiUpstreamError,
} from './geminiServerHelpers.ts';
import {
  buildPolarIcebreakerModel,
  buildAntarcticStationModel,
  buildTabularIcebergModel,
} from './polar3dModels.ts';

test('extractMapsGroundingLinks deduplicates URIs and preserves review snippets', () => {
  const chunks = [
    {
      maps: {
        title: 'Port of Cape Town',
        uri: 'https://maps.google.com/?cid=12345',
        placeId: 'ChIJ123',
        placeAnswerSources: {
          reviewSnippets: [
            { content: 'Primary Antarctic research resupply hub.' },
            'Deep-water polar berth access.',
          ],
        },
      },
    },
    {
      maps: {
        title: 'Port of Cape Town Duplicate',
        uri: 'https://maps.google.com/?cid=12345',
      },
    },
    {
      web: { uri: 'https://example.com', title: 'Ignored Web Chunk' },
    },
  ];

  const links = extractMapsGroundingLinks(chunks);
  assert.equal(links.length, 1);
  assert.equal(links[0].title, 'Port of Cape Town');
  assert.equal(links[0].uri, 'https://maps.google.com/?cid=12345');
  assert.deepEqual(links[0].reviewSnippets, [
    'Primary Antarctic research resupply hub.',
    'Deep-water polar berth access.',
  ]);
});

test('validateAnimateImagePayload enforces 16:9 / 9:16 aspect ratios and valid image MIME types', () => {
  const okLandscape = validateAnimateImagePayload({
    imageBase64: 'data:image/jpeg;base64,AAAA',
    aspectRatio: '16:9',
    prompt: 'Pan slowly over Prydz Bay sea ice',
  });
  assert.equal(okLandscape.ok, true);
  assert.equal(okLandscape.mimeType, 'image/jpeg');
  assert.equal(okLandscape.aspectRatio, '16:9');
  assert.equal(okLandscape.base64Data, 'AAAA');

  const okPortrait = validateAnimateImagePayload({
    imageBase64: 'BBBB',
    mimeType: 'image/png',
    aspectRatio: '9:16',
  });
  assert.equal(okPortrait.ok, true);
  assert.equal(okPortrait.aspectRatio, '9:16');
  assert.ok((okPortrait.prompt?.length ?? 0) > 10);

  const badAspect = validateAnimateImagePayload({
    imageBase64: 'BBBB',
    mimeType: 'image/png',
    aspectRatio: '4:3',
  });
  assert.equal(badAspect.ok, false);

  const badMime = validateAnimateImagePayload({
    imageBase64: 'BBBB',
    mimeType: 'image/gif',
    aspectRatio: '16:9',
  });
  assert.equal(badMime.ok, false);
});

test('formatGeminiUpstreamError maps quota/billing and auth errors cleanly', () => {
  const quotaErr = formatGeminiUpstreamError(new Error('429 RESOURCE_EXHAUSTED'), 'gemini-omni-1.2-flash');
  assert.equal(quotaErr.status, 429);
  assert.match(quotaErr.message, /Settings > Secrets/);

  const authErr = formatGeminiUpstreamError(new Error('PERMISSION_DENIED'), 'gemini-4-hydrogen');
  assert.equal(authErr.status, 403);
  assert.match(authErr.message, /Settings > Secrets/);
});

test('Composite 3D procedural models assemble multi-part groups with varied PBR roughness', () => {
  const inspect = { title: 'Test' };
  const ship = buildPolarIcebreakerModel({ inspectObj: inspect });
  let shipMeshes = 0;
  const shipRoughnessValues = new Set<number>();
  ship.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      shipMeshes++;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (typeof mat.roughness === 'number') shipRoughnessValues.add(mat.roughness);
    }
  });
  assert.ok(shipMeshes >= 10, `Expected >= 10 icebreaker meshes, got ${shipMeshes}`);
  assert.ok(shipRoughnessValues.size >= 4, 'Expected distinct PBR roughness values across ship parts');

  const station = buildAntarcticStationModel({ colorHex: 0xf43f5e, isPrimary: true, inspectObj: inspect });
  let stationMeshes = 0;
  station.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) stationMeshes++;
  });
  assert.ok(stationMeshes >= 8, `Expected >= 8 station meshes, got ${stationMeshes}`);

  const berg = buildTabularIcebergModel({ length: 2.8, width: 1.9, height: 1.5, seed: 3, inspectObj: inspect });
  let bergMeshes = 0;
  const bergRoughnesses: number[] = [];
  berg.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      bergMeshes++;
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (typeof mat.roughness === 'number') bergRoughnesses.push(mat.roughness);
    }
  });
  assert.ok(bergMeshes >= 4, `Expected >= 4 iceberg meshes, got ${bergMeshes}`);
  const roughnessSpan = Math.max(...bergRoughnesses) - Math.min(...bergRoughnesses);
  assert.ok(roughnessSpan >= 0.5, `Expected roughness contrast >= 0.5, got ${roughnessSpan}`);
});

export interface MapsGroundingLink {
  title: string;
  uri: string;
  placeId?: string;
  reviewSnippets: string[];
}

export interface AnimateImageValidation {
  ok: boolean;
  error?: string;
  mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  aspectRatio?: '16:9' | '9:16';
  prompt?: string;
  base64Data?: string;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_ASPECT_RATIOS = new Set(['16:9', '9:16']);

/**
 * Extract Google Maps grounding links and review snippets from a Gemini
 * GenerateContentResponse groundingMetadata payload.
 */
export function extractMapsGroundingLinks(groundingChunks: unknown): MapsGroundingLink[] {
  if (!Array.isArray(groundingChunks)) return [];
  const seen = new Set<string>();
  const links: MapsGroundingLink[] = [];

  for (const chunk of groundingChunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const maps = (chunk as Record<string, unknown>).maps as Record<string, unknown> | undefined;
    if (!maps || typeof maps !== 'object') continue;
    const uri = typeof maps.uri === 'string' ? maps.uri.trim() : '';
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);

    const title =
      typeof maps.title === 'string' && maps.title.trim().length > 0
        ? maps.title.trim()
        : 'View on Google Maps';
    const placeId = typeof maps.placeId === 'string' ? maps.placeId : undefined;

    const reviewSnippets: string[] = [];
    const sources = maps.placeAnswerSources as Record<string, unknown> | undefined;
    const rawSnippets = sources?.reviewSnippets;
    if (Array.isArray(rawSnippets)) {
      for (const snip of rawSnippets) {
        if (typeof snip === 'string' && snip.trim()) {
          reviewSnippets.push(snip.trim());
        } else if (snip && typeof snip === 'object') {
          const obj = snip as Record<string, unknown>;
          const text =
            (typeof obj.content === 'string' && obj.content) ||
            (typeof obj.text === 'string' && obj.text) ||
            (typeof obj.reviewText === 'string' && obj.reviewText) ||
            '';
          if (text.trim()) reviewSnippets.push(text.trim());
        }
      }
    }

    links.push({ title, uri, placeId, reviewSnippets });
  }

  return links;
}

/**
 * Sanitize and validate incoming image-to-video animation request payloads.
 */
export function validateAnimateImagePayload(body: unknown): AnimateImageValidation {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const b = body as Record<string, unknown>;
  const rawImage = typeof b.imageBase64 === 'string' ? b.imageBase64.trim() : '';
  const rawMime = typeof b.mimeType === 'string' ? b.mimeType.trim().toLowerCase() : 'image/png';
  const rawAspect = typeof b.aspectRatio === 'string' ? b.aspectRatio.trim() : '16:9';
  const rawPrompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';

  if (!rawImage) {
    return { ok: false, error: 'Please upload a photo before generating a video.' };
  }

  // Strip optional data URL prefix if client sent one
  let mimeType = rawMime;
  let base64Data = rawImage;
  const dataUrlMatch = rawImage.match(/^data:([^;]+);base64,(.+)$/i);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase();
    base64Data = dataUrlMatch[2];
  }

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return { ok: false, error: 'Unsupported image format. Please upload PNG, JPEG, or WebP.' };
  }

  if (!ALLOWED_ASPECT_RATIOS.has(rawAspect)) {
    return { ok: false, error: 'Aspect ratio must be 16:9 (landscape) or 9:16 (portrait).' };
  }

  // Rough size guard (~12MB binary ≈ 16MB base64)
  if (base64Data.length > 16_500_000) {
    return { ok: false, error: 'Image is too large. Please use a photo smaller than 12 MB.' };
  }

  const prompt =
    rawPrompt.length > 0
      ? rawPrompt.slice(0, 800)
      : 'Slow cinematic aerial drift across the Antarctic sea-ice horizon with crisp glacial light and gentle ocean swells.';

  return {
    ok: true,
    mimeType: mimeType as 'image/png' | 'image/jpeg' | 'image/webp',
    aspectRatio: rawAspect as '16:9' | '9:16',
    prompt,
    base64Data,
  };
}

/**
 * Format an upstream Gemini API error into a clear, user-actionable HTTP status & message.
 */
export function formatGeminiUpstreamError(err: unknown, modelName: string): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini error');
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403') || lower.includes('api key not valid')) {
    return {
      status: 403,
      message: `Gemini API access denied for ${modelName}. Please verify or select a valid API key in Settings > Secrets.`,
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota') || lower.includes('billing')) {
    return {
      status: 429,
      message: `${modelName} quota or billing requirement reached. Select a billing-enabled Gemini API key in Settings > Secrets to continue.`,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model ${modelName} is currently unavailable for the configured API key.`,
    };
  }
  return {
    status: 502,
    message: `Gemini request failed (${modelName}): ${raw.slice(0, 260)}`,
  };
}

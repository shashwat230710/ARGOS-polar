import React, { useCallback, useRef, useState } from "react";
import {
  Camera,
  Download,
  Film,
  ImagePlus,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface PolarVideoStudioDrawerProps {
  open: boolean;
  onClose: () => void;
}

const MOTION_PRESETS = [
  {
    id: "aerial_glide",
    label: "Aerial Icebreaker Glide",
    prompt:
      "Smooth low-altitude drone glide over the Antarctic sea-ice pack, crisp glacial sunlight glinting off tabular ice ridges, subtle ocean swell motion along open water leads.",
  },
  {
    id: "katabatic_drift",
    label: "Katabatic Snow Drift",
    prompt:
      "Cinematic slow camera push-in with fine katabatic spindrift blowing gently across polar sea ice under dramatic twilight clouds.",
  },
  {
    id: "orbital_timelapse",
    label: "Orbital Sea-Ice Timelapse",
    prompt:
      "High-altitude satellite timelapse smoothly panning across drifting Antarctic pack ice and coastal polynyas with crisp scientific lighting.",
  },
  {
    id: "bridge_horizon",
    label: "Bridge Horizon Swell",
    prompt:
      "Steady maritime camera perspective gliding forward across dark Southern Ocean swells toward tabular icebergs on the horizon.",
  },
];

export default function PolarVideoStudioDrawer({ open, onClose }: PolarVideoStudioDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>("image/png");
  const [imageName, setImageName] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("16:9");
  const [prompt, setPrompt] = useState<string>(MOTION_PRESETS[0].prompt);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<{
    videoDataUrl: string;
    aspectRatio: string;
    model: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const loadFile = useCallback((file: File | null | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    const validTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!validTypes.includes(file.type)) {
      setErrorMsg("Unsupported file format. Please upload a PNG, JPEG, or WebP photo.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setErrorMsg("Image exceeds 12 MB limit. Please select a smaller file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImagePreviewUrl(reader.result);
        setImageMime(file.type);
        setImageName(file.name);
        setVideoResult(null);
      }
    };
    reader.onerror = () => setErrorMsg("Failed to read the selected image file.");
    reader.readAsDataURL(file);
  }, []);

  const captureLiveMapCanvas = useCallback(() => {
    setErrorMsg(null);
    const canvases = Array.from(document.querySelectorAll("canvas"));
    const target = canvases.find((c) => c.width >= 200 && c.height >= 150);
    if (!target) {
      setErrorMsg("No active map or radar canvas is currently visible to capture. Upload an image instead.");
      return;
    }
    try {
      const dataUrl = target.toDataURL("image/png");
      if (!dataUrl || dataUrl.length < 100) {
        setErrorMsg("Canvas snapshot returned blank pixels (WebGL buffer). Upload a PNG/JPEG file instead.");
        return;
      }
      setImagePreviewUrl(dataUrl);
      setImageMime("image/png");
      setImageName(`argos_polar_capture_${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.png`);
      setVideoResult(null);
    } catch {
      setErrorMsg("Unable to capture this canvas due to browser security restrictions. Please upload a local photo.");
    }
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!imagePreviewUrl) {
      setErrorMsg("Please upload a photo or capture a map frame first.");
      return;
    }
    setIsGenerating(true);
    setErrorMsg(null);
    setVideoResult(null);

    try {
      const res = await fetch("/api/gemini/animate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: imagePreviewUrl,
          mimeType: imageMime,
          aspectRatio,
          prompt: prompt.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || `Video generation failed (HTTP ${res.status}).`);
        return;
      }
      setVideoResult({
        videoDataUrl: data.videoDataUrl,
        aspectRatio: data.aspectRatio,
        model: data.model,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Network error while generating animated video clip."
      );
    } finally {
      setIsGenerating(false);
    }
  }, [imagePreviewUrl, imageMime, aspectRatio, prompt]);

  if (!open) return null;

  return (
    <div className="pvs-backdrop" role="dialog" aria-modal="true" aria-label="Polar Photo to Video Studio" data-testid="polar-video-studio">
      <div className="pvs-modal">
        <header className="pvs-header">
          <div className="pvs-header-left">
            <div className="pvs-icon-badge">
              <Film size={18} />
            </div>
            <div>
              <h3>Polar Photo → Video Studio</h3>
              <p>Animate expedition imagery or SAR frames into 16:9 landscape or 9:16 portrait video clips</p>
            </div>
          </div>
          <button
            type="button"
            className="pvs-close-btn"
            onClick={onClose}
            aria-label="Close Video Studio"
          >
            <X size={18} />
          </button>
        </header>

        <div className="pvs-body">
          {/* Left Column: Upload & Controls */}
          <div className="pvs-controls-col">
            <div
              className={`pvs-dropzone ${dragOver ? "drag-over" : ""} ${imagePreviewUrl ? "has-image" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                loadFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => !imagePreviewUrl && fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => loadFile(e.target.files?.[0])}
                data-testid="video-studio-file-input"
              />
              {imagePreviewUrl ? (
                <div className="pvs-preview-wrap">
                  <img src={imagePreviewUrl} alt="Source frame for animation" className="pvs-preview-img" />
                  <div className="pvs-preview-bar">
                    <span className="pvs-file-label">{imageName || "Selected Image"}</span>
                    <div className="pvs-preview-actions">
                      <button
                        type="button"
                        className="pvs-mini-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        className="pvs-mini-btn pvs-mini-btn-danger"
                        onClick={(e) => {
                          e.stopPropagation();
                          setImagePreviewUrl(null);
                          setImageName("");
                          setVideoResult(null);
                        }}
                        aria-label="Remove uploaded image"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pvs-drop-empty">
                  <ImagePlus size={26} />
                  <strong>Drop a polar photo or click to upload</strong>
                  <span>PNG, JPEG, or WebP up to 12 MB</span>
                </div>
              )}
            </div>

            <div className="pvs-quick-capture-row">
              <button
                type="button"
                className="pvs-secondary-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus size={14} /> Upload Photo
              </button>
              <button
                type="button"
                className="pvs-secondary-btn"
                onClick={captureLiveMapCanvas}
              >
                <Camera size={14} /> Capture Active Map Frame
              </button>
            </div>

            <div className="pvs-field">
              <label className="pvs-label">Output Aspect Ratio</label>
              <div className="pvs-ratio-grid" role="radiogroup" aria-label="Video aspect ratio">
                <button
                  type="button"
                  role="radio"
                  aria-checked={aspectRatio === "16:9"}
                  className={`pvs-ratio-btn ${aspectRatio === "16:9" ? "active" : ""}`}
                  onClick={() => setAspectRatio("16:9")}
                  data-testid="aspect-16-9"
                >
                  <Monitor size={15} />
                  <div>
                    <strong>16:9 Landscape</strong>
                    <span>Briefings &amp; widescreen</span>
                  </div>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={aspectRatio === "9:16"}
                  className={`pvs-ratio-btn ${aspectRatio === "9:16" ? "active" : ""}`}
                  onClick={() => setAspectRatio("9:16")}
                  data-testid="aspect-9-16"
                >
                  <Smartphone size={15} />
                  <div>
                    <strong>9:16 Portrait</strong>
                    <span>Mobile field dispatch</span>
                  </div>
                </button>
              </div>
            </div>

            <div className="pvs-field">
              <label className="pvs-label" htmlFor="pvs-motion-prompt">
                Motion Direction Prompt
              </label>
              <div className="pvs-preset-row">
                {MOTION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`pvs-preset-chip ${prompt === preset.prompt ? "active" : ""}`}
                    onClick={() => setPrompt(preset.prompt)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <textarea
                id="pvs-motion-prompt"
                className="pvs-textarea"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe camera movement, ocean swell, wind, or lighting..."
              />
            </div>

            <button
              type="button"
              className="pvs-generate-btn"
              onClick={handleGenerate}
              disabled={isGenerating || !imagePreviewUrl}
              data-testid="video-studio-generate"
            >
              {isGenerating ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Generating Video Clip (may take 30–90s)…</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  <span>Animate into {aspectRatio} Video</span>
                </>
              )}
            </button>

            {errorMsg && (
              <div className="pvs-error" role="alert">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Right Column: Playback Stage */}
          <div className="pvs-stage-col">
            <div className={`pvs-stage-frame ${aspectRatio === "9:16" ? "portrait" : "landscape"}`}>
              {isGenerating ? (
                <div className="pvs-stage-placeholder">
                  <Loader2 size={28} className="spin" />
                  <strong>Synthesizing Motion Frames</strong>
                  <span>Rendering {aspectRatio} clip with Gemini Omni Video…</span>
                </div>
              ) : videoResult ? (
                <video
                  src={videoResult.videoDataUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="pvs-video-player"
                />
              ) : (
                <div className="pvs-stage-placeholder">
                  <Film size={28} />
                  <strong>Video Output Preview</strong>
                  <span>
                    Upload a polar photograph or capture the active ARGOS canvas, select{" "}
                    <strong>16:9</strong> or <strong>9:16</strong>, and click Animate.
                  </span>
                </div>
              )}
            </div>

            {videoResult && (
              <div className="pvs-download-bar">
                <span className="pvs-download-meta">
                  {videoResult.aspectRatio} · MP4 Ready
                </span>
                <a
                  href={videoResult.videoDataUrl}
                  download={`argos_polar_clip_${videoResult.aspectRatio.replace(":", "x")}.mp4`}
                  className="pvs-download-btn"
                >
                  <Download size={14} /> Download MP4
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

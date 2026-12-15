import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import type { CropRect } from "./biometricAnalyzer";

export interface BgRemovalProgress {
  stage: "loading" | "processing" | "done";
  progress: number; // 0..100
  engine: "multiclass" | "fast";
  message: string;
}

const MEDIAPIPE_WASM_URL = "/mediapipe/wasm";
const MULTICLASS_SEGMENTER_MODEL =
  "/mediapipe/selfie_multiclass_256x256.tflite";
const FAST_SEGMENTER_MODEL = "/mediapipe/selfie_segmenter.tflite";

let multiclassPromise: Promise<ImageSegmenter> | null = null;
let fastPromise: Promise<ImageSegmenter> | null = null;

async function getMulticlassSegmenter(): Promise<ImageSegmenter> {
  if (!multiclassPromise) {
    multiclassPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: MULTICLASS_SEGMENTER_MODEL,
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
  }
  return multiclassPromise;
}

async function getFastSegmenter(): Promise<ImageSegmenter> {
  if (!fastPromise) {
    fastPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FAST_SEGMENTER_MODEL,
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
  }
  return fastPromise;
}

/**
 * Generates a high-quality alpha mask canvas where alpha = foreground (person) confidence (0..255).
 * Uses Google MediaPipe Multiclass Selfie Segmenter (explicitly separates background from
 * hair, face-skin, body-skin, clothes, and accessories) with a face-protection guard
 * so faces are never accidentally erased on webcams or mobile cameras.
 */
export async function generatePortraitAlphaMask(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  preferredEngine: "multiclass" | "fast" = "multiclass",
  onProgress?: (p: BgRemovalProgress) => void,
  cropRectHint?: CropRect | null
): Promise<{ maskCanvas: HTMLCanvasElement; engine: "multiclass" | "fast" }> {
  const srcW =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalWidth
      : sourceImage.width;
  const srcH =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalHeight
      : sourceImage.height;

  // Work at clean 1024px max dimension for sharp edges + fast local execution
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const workW = Math.max(1, Math.round(srcW * scale));
  const workH = Math.max(1, Math.round(srcH * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = workW;
  workCanvas.height = workH;
  const wCtx = workCanvas.getContext("2d")!;
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = "high";
  wCtx.drawImage(sourceImage, 0, 0, workW, workH);

  let usedEngine: "multiclass" | "fast" = preferredEngine;
  let fgConfidence: Float32Array | null = null;

  if (preferredEngine === "multiclass") {
    try {
      onProgress?.({
        stage: "loading",
        progress: 30,
        engine: "multiclass",
        message: "Porträt-KI (Haare, Gesicht & Schultern) wird geladen...",
      });
      const segmenter = await getMulticlassSegmenter();
      onProgress?.({
        stage: "processing",
        progress: 75,
        engine: "multiclass",
        message: "Hintergrund wird präzise entfernt...",
      });

      const result = segmenter.segment(workCanvas);
      const masks = result.confidenceMasks;
      if (masks && masks.length >= 2) {
        // Class 0 is background; foreground = 1 - backgroundConfidence
        const bgFloat = masks[0].getAsFloat32Array();
        fgConfidence = new Float32Array(bgFloat.length);
        for (let i = 0; i < bgFloat.length; i++) {
          fgConfidence[i] = 1 - bgFloat[i];
        }
      }
      masks?.forEach((m) => m.close());
      result.close();
    } catch (err) {
      console.warn("Multiclass segmenter failed, falling back to fast:", err);
      multiclassPromise = null;
      usedEngine = "fast";
    }
  }

  if (!fgConfidence) {
    usedEngine = "fast";
    onProgress?.({
      stage: "loading",
      progress: 45,
      engine: "fast",
      message: "Schnelle Hintergrund-Freistellung läuft...",
    });
    const segmenter = await getFastSegmenter();
    const result = segmenter.segment(workCanvas);
    const masks = result.confidenceMasks;
    if (!masks || masks.length === 0) {
      result.close();
      throw new Error("Segmentierung lieferte keine Maske");
    }
    const rawFg = masks[0].getAsFloat32Array();
    fgConfidence = new Float32Array(rawFg);
    masks.forEach((m) => m.close());
    result.close();
  }

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = workW;
  maskCanvas.height = workH;
  const mCtx = maskCanvas.getContext("2d")!;
  const imgData = mCtx.createImageData(workW, workH);

  // Smooth alpha ramp: eliminates background haze while keeping soft hair transitions
  for (let i = 0, p = 0; p < fgConfidence.length; i += 4, p++) {
    const conf = fgConfidence[p];
    const norm = Math.max(0, Math.min(1, (conf - 0.32) / 0.42));
    // Smoothstep curve for natural edges
    const smooth = norm * norm * (3 - 2 * norm);
    imgData.data[i] = 255;
    imgData.data[i + 1] = 255;
    imgData.data[i + 2] = 255;
    imgData.data[i + 3] = Math.round(smooth * 255);
  }
  mCtx.putImageData(imgData, 0, 0);

  // Face-protection guard: guarantee the inner core of the detected face is never erased
  if (cropRectHint && srcW > 0 && srcH > 0) {
    const faceCx = ((cropRectHint.sx + cropRectHint.sw * 0.5) / srcW) * workW;
    const faceCy = ((cropRectHint.sy + cropRectHint.sh * 0.46) / srcH) * workH;
    const faceRx = (cropRectHint.sw * 0.22 / srcW) * workW;
    const faceRy = (cropRectHint.sh * 0.24 / srcH) * workH;

    if (faceRx > 8 && faceRy > 8) {
      const grad = mCtx.createRadialGradient(
        faceCx,
        faceCy,
        Math.min(faceRx, faceRy) * 0.65,
        faceCx,
        faceCy,
        Math.max(faceRx, faceRy)
      );
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      mCtx.save();
      mCtx.fillStyle = grad;
      mCtx.beginPath();
      mCtx.ellipse(faceCx, faceCy, faceRx, faceRy, 0, 0, Math.PI * 2);
      mCtx.fill();
      mCtx.restore();
    }
  }

  onProgress?.({
    stage: "done",
    progress: 100,
    engine: usedEngine,
    message: "Hintergrund erfolgreich entfernt",
  });

  return { maskCanvas, engine: usedEngine };
}

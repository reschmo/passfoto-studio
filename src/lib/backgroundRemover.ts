import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";
import type { CropRect, FaceGeometry } from "./biometricAnalyzer";

export interface BgRemovalProgress {
  stage: "loading" | "processing" | "done";
  progress: number; // 0..100
  engine: "multiclass" | "fast";
  message: string;
}

export interface PortraitMaskResult {
  maskCanvas: HTMLCanvasElement;
  engine: "multiclass" | "fast";
  /** True top-of-hair Y coordinate in source image pixels (if detected cleanly) */
  detectedCrownY: number | null;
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
 * Generates a high-resolution alpha mask canvas mapped 1:1 to sourceImage.
 * When cropRectHint is provided, runs segmentation on a tight padded ROI around
 * head & shoulders so MediaPipe's 256x256 model devotes 3-4x more resolution
 * to hair and shoulder edges, and detects the true top of the hair (crownY).
 */
export async function generatePortraitAlphaMask(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  preferredEngine: "multiclass" | "fast" = "multiclass",
  onProgress?: (p: BgRemovalProgress) => void,
  cropRectHint?: CropRect | null,
  geometryHint?: FaceGeometry | null
): Promise<PortraitMaskResult> {
  const srcW =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalWidth
      : sourceImage.width;
  const srcH =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalHeight
      : sourceImage.height;

  // Full mask output canvas (capped at 1280px max dim, mapped to srcW x srcH during export)
  const maxDim = 1280;
  const fullScale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const fullW = Math.max(1, Math.round(srcW * fullScale));
  const fullH = Math.max(1, Math.round(srcH * fullScale));

  // Compute tight ROI around head & shoulders (if cropRectHint exists) for 3-4x sharper segmentation
  let roiX = 0;
  let roiY = 0;
  let roiW = srcW;
  let roiH = srcH;

  if (cropRectHint && cropRectHint.sw > 40 && cropRectHint.sh > 40) {
    const padX = cropRectHint.sw * 0.45;
    const padY = cropRectHint.sh * 0.35;
    roiX = Math.max(0, Math.floor(cropRectHint.sx - padX));
    roiY = Math.max(0, Math.floor(cropRectHint.sy - padY));
    const roiRight = Math.min(
      srcW,
      Math.ceil(cropRectHint.sx + cropRectHint.sw + padX)
    );
    const roiBottom = Math.min(
      srcH,
      Math.ceil(cropRectHint.sy + cropRectHint.sh + padY)
    );
    roiW = Math.max(64, roiRight - roiX);
    roiH = Math.max(64, roiBottom - roiY);
  }

  // Draw ROI onto a clean 768px work canvas for MediaPipe segmentation
  const roiMaxDim = 768;
  const roiScale = Math.min(1, roiMaxDim / Math.max(roiW, roiH));
  const workW = Math.max(64, Math.round(roiW * roiScale));
  const workH = Math.max(64, Math.round(roiH * roiScale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = workW;
  workCanvas.height = workH;
  const wCtx = workCanvas.getContext("2d")!;
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = "high";
  wCtx.drawImage(sourceImage, roiX, roiY, roiW, roiH, 0, 0, workW, workH);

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
        message: "Hintergrund & Haare werden präzise freigestellt...",
      });

      const result = segmenter.segment(workCanvas);
      const masks = result.confidenceMasks;
      if (masks && masks.length >= 2) {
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

  // Build crisp ROI alpha canvas
  const roiMaskCanvas = document.createElement("canvas");
  roiMaskCanvas.width = workW;
  roiMaskCanvas.height = workH;
  const rCtx = roiMaskCanvas.getContext("2d")!;
  const imgData = rCtx.createImageData(workW, workH);

  for (let i = 0, p = 0; p < fgConfidence.length; i += 4, p++) {
    const conf = fgConfidence[p];
    const norm = Math.max(0, Math.min(1, (conf - 0.34) / 0.38));
    const smooth = norm * norm * (3 - 2 * norm);
    imgData.data[i] = 255;
    imgData.data[i + 1] = 255;
    imgData.data[i + 2] = 255;
    imgData.data[i + 3] = Math.round(smooth * 255);
  }
  rCtx.putImageData(imgData, 0, 0);

  // Detect true top of head/hair (crownY) from the ROI mask along the face center band
  let detectedCrownY: number | null = null;
  if (geometryHint) {
    const centerInWorkX = Math.round(
      ((geometryHint.centerX - roiX) / roiW) * workW
    );
    const bandHalfW = Math.max(
      4,
      Math.round(((geometryHint.faceWidth * 0.28) / roiW) * workW)
    );
    const xStart = Math.max(0, centerInWorkX - bandHalfW);
    const xEnd = Math.min(workW - 1, centerInWorkX + bandHalfW);
    const foreheadInWorkY = Math.min(
      workH - 1,
      Math.max(0, Math.round(((geometryHint.foreheadY - roiY) / roiH) * workH))
    );
    const maxHeadHeightPx = (geometryHint.chinY - geometryHint.foreheadY) * 0.9;
    const minValidWorkY = Math.max(
      0,
      Math.round(
        ((geometryHint.foreheadY - maxHeadHeightPx - roiY) / roiH) * workH
      )
    );

    // Scan top-down from minValidWorkY to foreheadInWorkY for the first solid hair row
    for (let y = minValidWorkY; y <= foreheadInWorkY; y++) {
      let fgPixels = 0;
      for (let x = xStart; x <= xEnd; x++) {
        if (fgConfidence[y * workW + x] >= 0.55) {
          fgPixels++;
        }
      }
      if (fgPixels >= Math.max(3, (xEnd - xStart + 1) * 0.25)) {
        const crownInSrc = roiY + (y / workH) * roiH;
        // Sanity check: crown must sit above forehead
        if (crownInSrc < geometryHint.foreheadY - 4) {
          detectedCrownY = crownInSrc;
        }
        break;
      }
    }
  }

  // Place ROI mask back into full-frame coordinate space (fullW x fullH)
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = fullW;
  maskCanvas.height = fullH;
  const mCtx = maskCanvas.getContext("2d")!;
  mCtx.imageSmoothingEnabled = true;
  mCtx.imageSmoothingQuality = "high";
  mCtx.drawImage(
    roiMaskCanvas,
    0,
    0,
    workW,
    workH,
    (roiX / srcW) * fullW,
    (roiY / srcH) * fullH,
    (roiW / srcW) * fullW,
    (roiH / srcH) * fullH
  );

  // Face-protection guard: guarantee the core face oval is never accidentally erased
  if (geometryHint && srcW > 0 && srcH > 0) {
    const faceCx = (geometryHint.centerX / srcW) * fullW;
    const faceCy =
      (((geometryHint.foreheadY + geometryHint.chinY) / 2) / srcH) * fullH;
    const faceRx = ((geometryHint.faceWidth * 0.42) / srcW) * fullW;
    const faceRy =
      (((geometryHint.chinY - geometryHint.foreheadY) * 0.46) / srcH) * fullH;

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

  return { maskCanvas, engine: usedEngine, detectedCrownY };
}

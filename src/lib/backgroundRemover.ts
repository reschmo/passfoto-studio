import { FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";

export interface BgRemovalProgress {
  stage: "loading" | "processing" | "done";
  progress: number; // 0..100
  engine: "modnet" | "mediapipe";
  message: string;
}

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm";
const SELFIE_SEGMENTER_MODEL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite";

let modnetPromise: Promise<{
  model: any;
  processor: any;
  RawImage: any;
}> | null = null;

let mpSegmenterPromise: Promise<ImageSegmenter> | null = null;

async function getModnet(onProgress?: (p: BgRemovalProgress) => void) {
  if (!modnetPromise) {
    modnetPromise = (async () => {
      onProgress?.({
        stage: "loading",
        progress: 10,
        engine: "modnet",
        message: "KI-Porträtmodell (MODNet) wird geladen...",
      });

      const { AutoModel, AutoProcessor, RawImage, env } = await import(
        "@huggingface/transformers"
      );

      // Ensure browser cache is used and local FS checks are disabled
      env.allowLocalModels = false;
      env.useBrowserCache = true;

      const hasWebGPU =
        typeof navigator !== "undefined" && "gpu" in navigator;

      const model = await AutoModel.from_pretrained("Xenova/modnet", {
        dtype: "fp32",
        device: hasWebGPU ? "webgpu" : "wasm",
        progress_callback: (info: {
          status?: string;
          progress?: number;
        }) => {
          if (info.status === "progress" && typeof info.progress === "number") {
            onProgress?.({
              stage: "loading",
              progress: Math.min(85, Math.round(10 + info.progress * 0.75)),
              engine: "modnet",
              message: `KI-Modell wird geladen (${Math.round(info.progress)}%)...`,
            });
          }
        },
      });

      const processor = await AutoProcessor.from_pretrained("Xenova/modnet");
      return { model, processor, RawImage };
    })();
  }
  return modnetPromise;
}

async function getMediaPipeSegmenter(): Promise<ImageSegmenter> {
  if (!mpSegmenterPromise) {
    mpSegmenterPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await ImageSegmenter.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: SELFIE_SEGMENTER_MODEL,
          delegate: "CPU",
        },
        runningMode: "IMAGE",
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
  }
  return mpSegmenterPromise;
}

/**
 * Generates an alpha mask canvas (same width/height as sourceCanvas)
 * where alpha channel = foreground confidence (0..255).
 */
export async function generatePortraitAlphaMask(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  preferredEngine: "modnet" | "mediapipe" = "modnet",
  onProgress?: (p: BgRemovalProgress) => void
): Promise<{ maskCanvas: HTMLCanvasElement; engine: "modnet" | "mediapipe" }> {
  const srcW =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalWidth
      : sourceImage.width;
  const srcH =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalHeight
      : sourceImage.height;

  // Prepare an input canvas capped at 1280px max dimension for fast, sharp matting
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const workW = Math.max(1, Math.round(srcW * scale));
  const workH = Math.max(1, Math.round(srcH * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = workW;
  workCanvas.height = workH;
  const wCtx = workCanvas.getContext("2d")!;
  wCtx.drawImage(sourceImage, 0, 0, workW, workH);

  if (preferredEngine === "modnet") {
    try {
      const { model, processor, RawImage } = await getModnet(onProgress);
      onProgress?.({
        stage: "processing",
        progress: 88,
        engine: "modnet",
        message: "Haare & Konturen werden präzise freigestellt...",
      });

      const rawImg = RawImage.fromCanvas(workCanvas);
      const { pixel_values } = await processor(rawImg);
      const { output } = await model({ input: pixel_values });

      const maskRaw = await RawImage.fromTensor(
        output[0].mul(255).to("uint8")
      ).resize(workW, workH);

      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = workW;
      maskCanvas.height = workH;
      const mCtx = maskCanvas.getContext("2d")!;
      const imgData = mCtx.createImageData(workW, workH);
      const maskData: Uint8Array = maskRaw.data;
      const channels = maskRaw.channels || 1;

      for (let i = 0, p = 0; i < imgData.data.length; i += 4, p += channels) {
        const val = maskData[p];
        // Slight contrast boost on matte to keep solid interior and crisp hair edges
        const boosted =
          val < 18 ? 0 : val > 235 ? 255 : Math.min(255, Math.max(0, val));
        imgData.data[i] = 255;
        imgData.data[i + 1] = 255;
        imgData.data[i + 2] = 255;
        imgData.data[i + 3] = boosted;
      }
      mCtx.putImageData(imgData, 0, 0);

      onProgress?.({
        stage: "done",
        progress: 100,
        engine: "modnet",
        message: "Hintergrund erfolgreich entfernt",
      });

      return { maskCanvas, engine: "modnet" };
    } catch (err) {
      console.warn("MODNet failed, falling back to MediaPipe Segmenter:", err);
      // Reset cached promise if load failed so retry works later
      modnetPromise = null;
    }
  }

  // Fallback: MediaPipe Selfie Segmenter (ultra-fast ~250 KB)
  onProgress?.({
    stage: "loading",
    progress: 50,
    engine: "mediapipe",
    message: "Schnelle KI-Segmentierung läuft...",
  });

  const segmenter = await getMediaPipeSegmenter();
  const result = segmenter.segment(workCanvas);
  const confidenceMask = result.confidenceMasks?.[0];
  if (!confidenceMask) {
    throw new Error("Segmentierung lieferte keine Maske");
  }

  const floatMask = confidenceMask.getAsFloat32Array();
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = workW;
  maskCanvas.height = workH;
  const mCtx = maskCanvas.getContext("2d")!;
  const imgData = mCtx.createImageData(workW, workH);

  for (let i = 0, p = 0; p < floatMask.length; i += 4, p++) {
    const conf = floatMask[p];
    // Smooth sigmoid-like threshold around 0.45
    const alpha = Math.round(
      Math.max(0, Math.min(1, (conf - 0.25) / 0.55)) * 255
    );
    imgData.data[i] = 255;
    imgData.data[i + 1] = 255;
    imgData.data[i + 2] = 255;
    imgData.data[i + 3] = alpha;
  }
  mCtx.putImageData(imgData, 0, 0);
  confidenceMask.close();
  result.close();

  onProgress?.({
    stage: "done",
    progress: 100,
    engine: "mediapipe",
    message: "Hintergrund erfolgreich entfernt",
  });

  return { maskCanvas, engine: "mediapipe" };
}

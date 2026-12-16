import type { BiometricSpec } from "./biometricSpecs";
import type { CropRect } from "./biometricAnalyzer";

export type BackgroundMode =
  | "original"
  | "transparent"
  | "white"
  | "lightgray"
  | "custom";

export interface EditorAdjustments {
  bgMode: BackgroundMode;
  customBgColor: string;
  zoom: number; // 1.0 = auto biometric crop
  offsetX: number; // -0.5 .. 0.5 relative to crop width
  offsetY: number; // -0.5 .. 0.5 relative to crop height
  rotationDeg: number; // -10 .. +10
  brightness: number; // -30 .. +30
  contrast: number; // -30 .. +30
  edgeSoftness: number; // 0 .. 3 px
  autoEnhance: boolean; // studio auto-light + subtle portrait sharpening
  flipHorizontal: boolean; // 1-click Left/Right mirror toggle
}

export const DEFAULT_ADJUSTMENTS: EditorAdjustments = {
  bgMode: "lightgray",
  customBgColor: "#DCE8F5",
  zoom: 1.0,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  brightness: 0,
  contrast: 0,
  edgeSoftness: 0.5,
  autoEnhance: false,
  flipHorizontal: false,
};

/**
 * Automatically rotates a tilted portrait around the eye center so both eyes sit 100% horizontal.
 * Fills outer rotated corners seamlessly so no black/white triangles ever appear.
 */
export function straightenSourceCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  pivotX: number,
  pivotY: number,
  angleDeg: number
): HTMLCanvasElement {
  const w =
    source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const h =
    source instanceof HTMLImageElement ? source.naturalHeight : source.height;

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Draw subtle overscaled backdrop so rotated corners never leave empty wedges
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1.22, 1.22);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  ctx.restore();

  // Draw exact rotated full-resolution portrait around eye midpoint
  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.translate(-pivotX, -pivotY);
  ctx.drawImage(source, 0, 0, w, h);
  ctx.restore();

  return canvas;
}

/**
 * Applies natural studio auto-exposure (gentle shadow lift + contrast balance)
 * and subtle 3x3 unsharp-mask sharpening ONLY to foreground pixels (alpha > 160).
 */
function enhanceForegroundPortrait(fgCanvas: HTMLCanvasElement) {
  const w = fgCanvas.width;
  const h = fgCanvas.height;
  if (w < 16 || h < 16) return;

  const ctx = fgCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // 1. Sample foreground luminance histogram (ignoring transparent background)
  const hist = new Uint32Array(256);
  let fgCount = 0;
  for (let i = 0; i < data.length; i += 16) {
    if (data[i + 3] > 180) {
      const luma = Math.round(
        0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      );
      hist[luma]++;
      fgCount++;
    }
  }
  if (fgCount < 100) return;

  let acc = 0;
  let p5 = 0;
  let p95 = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= fgCount * 0.05 && p5 === 0) p5 = v;
    if (acc >= fgCount * 0.95) {
      p95 = v;
      break;
    }
  }

  // Gentle auto-levels: lift dark/dull webcams without clipping skin highlights
  const range = Math.max(40, p95 - p5);
  const targetLow = Math.max(8, Math.min(p5, 22));
  const targetHigh = Math.min(244, Math.max(p95, 212));
  const rawGain = (targetHigh - targetLow) / range;
  const gain = Math.min(1.22, Math.max(0.95, rawGain));
  const offset = targetLow - p5 * gain;

  const adjusted = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 0) {
      adjusted[i] = data[i] * gain + offset;
      adjusted[i + 1] = data[i + 1] * gain + offset;
      adjusted[i + 2] = data[i + 2] * gain + offset;
    }
    adjusted[i + 3] = data[i + 3];
  }

  // 2. Subtle 3x3 Unsharp Mask on interior foreground pixels (crisp eyes & hair)
  const amount = 0.28;
  const stride = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * stride + x * 4;
      if (adjusted[idx + 3] < 200) {
        data[idx] = adjusted[idx];
        data[idx + 1] = adjusted[idx + 1];
        data[idx + 2] = adjusted[idx + 2];
        continue;
      }
      for (let c = 0; c < 3; c++) {
        const center = adjusted[idx + c];
        const blur =
          (adjusted[idx - stride + c] +
            adjusted[idx + stride + c] +
            adjusted[idx - 4 + c] +
            adjusted[idx + 4 + c] +
            center * 4) /
          8;
        data[idx + c] = center + (center - blur) * amount;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Computes the effective background hex color or null for transparent/original.
 */
export function resolveBackgroundColor(
  mode: BackgroundMode,
  customHex: string
): string | null {
  switch (mode) {
    case "white":
      return "#FFFFFF";
    case "lightgray":
      return "#F0F2F5";
    case "custom":
      return customHex || "#FFFFFF";
    case "transparent":
    case "original":
    default:
      return null;
  }
}

/**
 * Renders the processed passport photo onto a target canvas.
 */
export function renderPassportPhotoCanvas(params: {
  sourceImage: HTMLImageElement | HTMLCanvasElement;
  alphaMaskCanvas: HTMLCanvasElement | null;
  spec: BiometricSpec;
  cropRect: CropRect | null;
  adjustments: EditorAdjustments;
  targetWidth?: number;
  targetHeight?: number;
  watermarkText?: string;
}): HTMLCanvasElement {
  const {
    sourceImage,
    alphaMaskCanvas,
    spec,
    cropRect,
    adjustments,
    targetWidth = spec.exportWidthPx,
    targetHeight = spec.exportHeightPx,
    watermarkText,
  } = params;

  const srcW =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalWidth
      : sourceImage.width;
  const srcH =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalHeight
      : sourceImage.height;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = targetWidth;
  outCanvas.height = targetHeight;
  const ctx = outCanvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // 1. Determine base crop rectangle
  let baseCrop: { sx: number; sy: number; sw: number; sh: number };
  if (cropRect) {
    baseCrop = { ...cropRect };
  } else {
    // Fallback center crop matching aspect ratio
    const targetAspect = spec.widthMm / spec.heightMm;
    const srcAspect = srcW / srcH;
    if (srcAspect > targetAspect) {
      const sh = srcH;
      const sw = sh * targetAspect;
      baseCrop = { sx: (srcW - sw) / 2, sy: 0, sw, sh };
    } else {
      const sw = srcW;
      const sh = sw / targetAspect;
      baseCrop = { sx: 0, sy: (srcH - sh) / 2, sw, sh };
    }
  }

  // Apply zoom & pan adjustments
  const effectiveSw = baseCrop.sw / adjustments.zoom;
  const effectiveSh = baseCrop.sh / adjustments.zoom;
  const centerX =
    baseCrop.sx + baseCrop.sw / 2 - adjustments.offsetX * baseCrop.sw;
  const centerY =
    baseCrop.sy + baseCrop.sh / 2 - adjustments.offsetY * baseCrop.sh;

  // Prepare foreground image (optionally masked by alphaMaskCanvas)
  const fgCanvas = document.createElement("canvas");
  fgCanvas.width = targetWidth;
  fgCanvas.height = targetHeight;
  const fgCtx = fgCanvas.getContext("2d")!;
  fgCtx.imageSmoothingEnabled = true;
  fgCtx.imageSmoothingQuality = "high";

  // Helper to draw transformed source (or downscaled mask mapped to source dimensions)
  const drawTransformed = (
    targetCtx: CanvasRenderingContext2D,
    img: CanvasImageSource,
    imgW: number,
    imgH: number,
    destLogicalW = imgW,
    destLogicalH = imgH
  ) => {
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = "high";
    targetCtx.translate(targetWidth / 2, targetHeight / 2);
    if (adjustments.flipHorizontal) {
      targetCtx.scale(-1, 1);
    }
    if (adjustments.rotationDeg !== 0) {
      targetCtx.rotate((adjustments.rotationDeg * Math.PI) / 180);
    }
    const scaleX = targetWidth / effectiveSw;
    const scaleY = targetHeight / effectiveSh;
    targetCtx.drawImage(
      img,
      0,
      0,
      imgW,
      imgH,
      -centerX * scaleX,
      -centerY * scaleY,
      destLogicalW * scaleX,
      destLogicalH * scaleY
    );
    targetCtx.restore();
  };

  // Only apply canvas filter when brightness/contrast actually differ (preserves native color fidelity)
  if (adjustments.brightness !== 0 || adjustments.contrast !== 0) {
    const bVal = 100 + adjustments.brightness;
    const cVal = 100 + adjustments.contrast;
    fgCtx.filter = `brightness(${bVal}%) contrast(${cVal}%)`;
  }
  drawTransformed(fgCtx, sourceImage, srcW, srcH);
  fgCtx.filter = "none";

  const useMask =
    adjustments.bgMode !== "original" && alphaMaskCanvas !== null;

  if (useMask && alphaMaskCanvas) {
    // Draw transformed alpha mask
    const maskTransformed = document.createElement("canvas");
    maskTransformed.width = targetWidth;
    maskTransformed.height = targetHeight;
    const mCtx = maskTransformed.getContext("2d")!;
    if (adjustments.edgeSoftness > 0) {
      mCtx.filter = `blur(${adjustments.edgeSoftness}px)`;
    }
    drawTransformed(
      mCtx,
      alphaMaskCanvas,
      alphaMaskCanvas.width,
      alphaMaskCanvas.height,
      srcW,
      srcH
    );
    mCtx.filter = "none";

    // Apply mask via destination-in compositing
    fgCtx.globalCompositeOperation = "destination-in";
    fgCtx.drawImage(maskTransformed, 0, 0);
    fgCtx.globalCompositeOperation = "source-over";
  }

  // Apply gentle studio auto-exposure & sharpening to foreground portrait
  if (adjustments.autoEnhance) {
    enhanceForegroundPortrait(fgCanvas);
  }

  // 2. Paint background on outCanvas (if not transparent)
  const bgColor = resolveBackgroundColor(
    adjustments.bgMode,
    adjustments.customBgColor
  );
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  } else if (adjustments.bgMode === "original") {
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
  }

  // 3. Draw foreground portrait on top
  ctx.drawImage(fgCanvas, 0, 0);

  // 4. Optional watermark (used when paywall preview is active)
  if (watermarkText) {
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = "#0f172a";
    ctx.font = `bold ${Math.round(targetWidth * 0.08)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.translate(targetWidth / 2, targetHeight / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.fillText(watermarkText, 0, -targetHeight * 0.18);
    ctx.fillText(watermarkText, 0, targetHeight * 0.18);
    ctx.restore();
  }

  return outCanvas;
}

/**
 * Generates a 10 x 15 cm (15 x 10 cm landscape) 300 DPI print sheet
 * containing up to 6 passport photos (35 x 45 mm) or 4 US-Visa photos (51 x 51 mm)
 * with clean cutting marks for home printing or dm/Rossmann photo kiosks.
 */
export function renderPrintSheetCanvas(
  singlePhotoCanvas: HTMLCanvasElement,
  spec: BiometricSpec
): HTMLCanvasElement {
  // 15 x 10 cm landscape @ 600 DPI = 3543 x 2362 px (full 827x1063 px per 35x45mm photo!)
  const DPI = 600;
  const MM_TO_PX = DPI / 25.4;
  const sheetW = Math.round(150 * MM_TO_PX); // 3543 px
  const sheetH = Math.round(100 * MM_TO_PX); // 2362 px

  const photoW = Math.round(spec.widthMm * MM_TO_PX);
  const photoH = Math.round(spec.heightMm * MM_TO_PX);

  const sheet = document.createElement("canvas");
  sheet.width = sheetW;
  sheet.height = sheetH;
  const ctx = sheet.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, sheetW, sheetH);

  // Determine grid (cols x rows) that fits on 150 x 100 mm with clean cutting gap
  const gap = Math.round(2.5 * MM_TO_PX);
  const cols = Math.max(1, Math.floor((sheetW - gap) / (photoW + gap)));
  const rows = Math.max(1, Math.floor((sheetH - gap) / (photoH + gap)));

  const totalGridW = cols * photoW + (cols - 1) * gap;
  const totalGridH = rows * photoH + (rows - 1) * gap;
  const startX = Math.round((sheetW - totalGridW) / 2);
  const startY = Math.round((sheetH - totalGridH) / 2) - 24;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = startX + c * (photoW + gap);
      const y = startY + r * (photoH + gap);

      ctx.drawImage(singlePhotoCanvas, x, y, photoW, photoH);

      // Subtle border & corner cut marks
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, photoW, photoH);

      // Corner ticks outside photo for clean scissor cutting
      const tick = 24;
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 3;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x - tick, y);
      ctx.lineTo(x - 2, y);
      ctx.moveTo(x, y - tick);
      ctx.lineTo(x, y - 2);
      // Top-right
      ctx.moveTo(x + photoW + 2, y);
      ctx.lineTo(x + photoW + tick, y);
      ctx.moveTo(x + photoW, y - tick);
      ctx.lineTo(x + photoW, y - 2);
      // Bottom-left
      ctx.moveTo(x - tick, y + photoH);
      ctx.lineTo(x - 2, y + photoH);
      ctx.moveTo(x, y + photoH + 2);
      ctx.lineTo(x, y + photoH + tick);
      // Bottom-right
      ctx.moveTo(x + photoW + 2, y + photoH);
      ctx.lineTo(x + photoW + tick, y + photoH);
      ctx.moveTo(x + photoW, y + photoH + 2);
      ctx.lineTo(x + photoW, y + photoH + tick);
      ctx.stroke();
    }
  }

  // Helpful footer info on the print margin
  ctx.fillStyle = "#64748B";
  ctx.font = "36px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    `Passfoto-Studio • ${spec.countryFlag} ${spec.documentName} (${spec.widthMm}×${spec.heightMm} mm) • Druckformat 10×15 cm (600 DPI HD)`,
    sheetW / 2,
    sheetH - 34
  );

  return sheet;
}

/**
 * Sets JFIF DPI metadata (APP0 marker) on a JPEG DataURL/Blob so print kiosks
 * and photo labs recognize exact physical dimensions (e.g., 1200 DPI or 600 DPI).
 */
export async function canvasToDpiBlob(
  canvas: HTMLCanvasElement,
  mimeType: "image/jpeg" | "image/png",
  dpi: number
): Promise<Blob> {
  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))),
      mimeType,
      0.98
    );
  });

  if (mimeType === "image/jpeg") {
    const buffer = await rawBlob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // Check JPEG SOI + JFIF APP0 header
    if (
      bytes.length > 18 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff &&
      bytes[3] === 0xe0
    ) {
      // units = 1 (dots per inch)
      bytes[13] = 1;
      bytes[14] = (dpi >> 8) & 0xff;
      bytes[15] = dpi & 0xff;
      bytes[16] = (dpi >> 8) & 0xff;
      bytes[17] = dpi & 0xff;
      return new Blob([bytes], { type: "image/jpeg" });
    }
  }

  return rawBlob;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

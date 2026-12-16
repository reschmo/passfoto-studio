"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Loader2,
  Printer,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import {
  BiometricAnalysisResult,
  computePassportCrop,
  CropRect,
} from "@/lib/biometricAnalyzer";
import {
  BgRemovalProgress,
  generatePortraitAlphaMask,
} from "@/lib/backgroundRemover";
import {
  BackgroundMode,
  DEFAULT_ADJUSTMENTS,
  EditorAdjustments,
  renderPassportPhotoCanvas,
  renderPrintSheetCanvas,
} from "@/lib/photoExport";

interface PhotoEditorProps {
  sourceImage: HTMLImageElement | HTMLCanvasElement;
  spec: BiometricSpec;
  analysis: BiometricAnalysisResult | null;
  initialMaskCanvas?: HTMLCanvasElement | null;
  initialCropRect?: CropRect | null;
  straightenedByDeg?: number;
  onRetake: () => void;
  onExportReady: (
    singleCanvas: HTMLCanvasElement,
    printSheetCanvas: HTMLCanvasElement,
    bgMode: BackgroundMode,
    mode: "digital" | "print"
  ) => void;
}

const CUSTOM_COLOR_PRESETS = [
  { label: "Business-Blau", hex: "#DCE8F5" },
  { label: "Studio-Grau", hex: "#E2E8F0" },
  { label: "Himmelblau", hex: "#BFDBFE" },
  { label: "Warm-Creme", hex: "#F5F0E8" },
  { label: "Dunkelblau", hex: "#1E3A5F" },
];

export default function PhotoEditor({
  sourceImage,
  spec,
  analysis,
  initialMaskCanvas = null,
  initialCropRect = null,
  straightenedByDeg = 0,
  onRetake,
  onExportReady,
}: PhotoEditorProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const autoStartedRef = useRef<boolean>(Boolean(initialMaskCanvas));

  // Print ordering is temporarily disabled by default until a print shop is connected
  const printOrderEnabled =
    process.env.NEXT_PUBLIC_ENABLE_PRINT_ORDER === "true";

  // Default to official biometric standard background (White for US Visa, Light Gray for DACH)
  const defaultBgMode: BackgroundMode =
    spec.id === "de-visum-usa" ? "white" : "lightgray";

  const [adjustments, setAdjustments] = useState<EditorAdjustments>(() => ({
    ...DEFAULT_ADJUSTMENTS,
    bgMode: defaultBgMode,
  }));
  const [alphaMaskCanvas, setAlphaMaskCanvas] =
    useState<HTMLCanvasElement | null>(initialMaskCanvas);
  const [refinedCropRect, setRefinedCropRect] = useState<CropRect | null>(
    initialCropRect
  );
  const [aiEngine, setAiEngine] = useState<"multiclass" | "fast">("multiclass");
  const [usedEngine, setUsedEngine] = useState<"multiclass" | "fast" | null>(
    initialMaskCanvas ? "multiclass" : null
  );
  const [bgLoading, setBgLoading] = useState(false);
  const [bgProgress, setBgProgress] = useState<BgRemovalProgress | null>(null);
  const [bgError, setBgError] = useState<string>("");
  const [showOverlay, setShowOverlay] = useState(true);
  const [showBefore, setShowBefore] = useState(false);
  const [customPanelOpen, setCustomPanelOpen] = useState(true);
  const [showCheckDetails, setShowCheckDetails] = useState(false);

  const activeCropRect = refinedCropRect || analysis?.cropRect || null;

  const runBackgroundRemoval = useCallback(
    async (engine: "multiclass" | "fast") => {
      setBgLoading(true);
      setBgError("");
      try {
        const res = await generatePortraitAlphaMask(
          sourceImage,
          engine,
          (prog) => setBgProgress(prog),
          analysis?.cropRect,
          analysis?.geometry
        );
        setAlphaMaskCanvas(res.maskCanvas);
        setUsedEngine(res.engine);

        // Refine passport crop using the real detected top of the hair (crownY)
        if (res.detectedCrownY !== null && analysis?.geometry) {
          const srcW =
            sourceImage instanceof HTMLImageElement
              ? sourceImage.naturalWidth
              : sourceImage.width;
          const srcH =
            sourceImage instanceof HTMLImageElement
              ? sourceImage.naturalHeight
              : sourceImage.height;
          setRefinedCropRect(
            computePassportCrop(
              spec,
              res.detectedCrownY,
              analysis.geometry.chinY,
              analysis.geometry.centerX,
              srcW,
              srcH
            )
          );
        }
      } catch (err: any) {
        console.error(err);
        setBgError(
          "Hintergrundentfernung konnte nicht ausgeführt werden. Bitte erneut versuchen oder Schnell-Modus wählen."
        );
      } finally {
        setBgLoading(false);
      }
    },
    [sourceImage, analysis?.cropRect, analysis?.geometry, spec]
  );

  // Sync precomputed mask & crop whenever sourceImage changes
  useEffect(() => {
    if (initialMaskCanvas) {
      autoStartedRef.current = true;
      setAlphaMaskCanvas(initialMaskCanvas);
      setRefinedCropRect(initialCropRect);
      setUsedEngine("multiclass");
    } else {
      autoStartedRef.current = false;
      setAlphaMaskCanvas(null);
      setRefinedCropRect(initialCropRect);
    }
  }, [sourceImage, initialMaskCanvas, initialCropRect]);

  useEffect(() => {
    if (
      !autoStartedRef.current &&
      adjustments.bgMode !== "original" &&
      !alphaMaskCanvas &&
      !bgLoading
    ) {
      autoStartedRef.current = true;
      runBackgroundRemoval(aiEngine);
    }
  }, [adjustments.bgMode, alphaMaskCanvas, bgLoading, aiEngine, runBackgroundRemoval]);

  const handleSelectBgMode = async (mode: BackgroundMode) => {
    if (mode === "custom") {
      if (adjustments.bgMode === "custom") {
        setCustomPanelOpen((open) => !open);
        return;
      }
      setCustomPanelOpen(true);
    }
    setAdjustments((prev) => ({ ...prev, bgMode: mode }));
    if (mode !== "original" && !alphaMaskCanvas && !bgLoading) {
      await runBackgroundRemoval(aiEngine);
    }
  };

  // Non-passive wheel listener on preview box for smooth mouse-wheel zooming
  useEffect(() => {
    const el = previewBoxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.05 : 0.05;
      setAdjustments((prev) => ({
        ...prev,
        zoom: Math.min(1.75, Math.max(0.65, Number((prev.zoom + delta).toFixed(2)))),
      }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchStartDistRef.current = Math.hypot(
        pts[0].x - pts[1].x,
        pts[0].y - pts[1].y
      );
      pinchStartZoomRef.current = adjustments.zoom;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prevPt = pointersRef.current.get(e.pointerId);
    if (!prevPt) return;

    const dx = e.clientX - prevPt.x;
    const dy = e.clientY - prevPt.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartDistRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const scale = dist / pinchStartDistRef.current;
      const nextZoom = Math.min(
        1.75,
        Math.max(0.65, Number((pinchStartZoomRef.current * scale).toFixed(2)))
      );
      setAdjustments((p) => ({ ...p, zoom: nextZoom }));
      return;
    }

    if (pointersRef.current.size === 1 && previewBoxRef.current) {
      const rect = previewBoxRef.current.getBoundingClientRect();
      const signedDx = adjustments.flipHorizontal ? -dx : dx;
      const normDx = signedDx / Math.max(1, rect.width) / adjustments.zoom;
      const normDy = dy / Math.max(1, rect.height) / adjustments.zoom;
      setAdjustments((p) => ({
        ...p,
        offsetX: Math.min(0.4, Math.max(-0.4, p.offsetX + normDx)),
        offsetY: Math.min(0.4, Math.max(-0.4, p.offsetY + normDy)),
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartDistRef.current = null;
    }
  };

  // Re-render live preview canvas
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target) return;

    const previewW = 827;
    const previewH = Math.round((spec.heightMm / spec.widthMm) * previewW);

    const rendered = renderPassportPhotoCanvas({
      sourceImage,
      alphaMaskCanvas: showBefore ? null : alphaMaskCanvas,
      spec,
      cropRect: activeCropRect,
      adjustments: showBefore
        ? { ...DEFAULT_ADJUSTMENTS, bgMode: "original", autoEnhance: false }
        : adjustments,
      targetWidth: previewW,
      targetHeight: previewH,
    });

    target.width = previewW;
    target.height = previewH;
    const ctx = target.getContext("2d")!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, previewW, previewH);
    ctx.drawImage(rendered, 0, 0);
  }, [sourceImage, alphaMaskCanvas, spec, activeCropRect, adjustments, showBefore]);

  const handleProceed = (mode: "digital" | "print") => {
    const singleCanvas = renderPassportPhotoCanvas({
      sourceImage,
      alphaMaskCanvas,
      spec,
      cropRect: activeCropRect,
      adjustments,
    });
    const printSheetCanvas = renderPrintSheetCanvas(singleCanvas, spec);
    onExportReady(singleCanvas, printSheetCanvas, adjustments.bgMode, mode);
  };

  const isFramingAligned =
    Math.abs(adjustments.offsetX) <= 0.08 &&
    Math.abs(adjustments.offsetY) <= 0.08 &&
    adjustments.zoom >= 0.85 &&
    adjustments.zoom <= 1.25;
  const overlayColor = isFramingAligned ? "#16a34a" : "#d97706";

  const aspectRatioCss = `${spec.widthMm} / ${spec.heightMm}`;

  const srcW =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalWidth
      : sourceImage.width;
  const srcH =
    sourceImage instanceof HTMLImageElement
      ? sourceImage.naturalHeight
      : sourceImage.height;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Live Photo Preview */}
      <div className="flex flex-col items-center lg:col-span-5">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Vorschau • {spec.widthMm} × {spec.heightMm} mm
              </span>
              <span className="text-[10px] font-medium text-slate-400">
                Originalquelle: {srcW} × {srcH} px
              </span>
              {straightenedByDeg > 0 && (
                <span className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-[#269866]">
                  <RotateCw className="h-2.5 w-2.5" />
                  Kopf automatisch um {straightenedByDeg}° begradigt
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setAdjustments((p) => ({
                    ...p,
                    flipHorizontal: !p.flipHorizontal,
                  }))
                }
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                  adjustments.flipHorizontal
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
                title="Links / Rechts spiegeln"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span>Spiegeln</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBefore((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  showBefore
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {showBefore ? "Bearbeitet" : "Vorher"}
              </button>
              <button
                type="button"
                onClick={() => setShowOverlay((v) => !v)}
                className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                {showOverlay ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" /> Schablone aus
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" /> Schablone an
                  </>
                )}
              </button>
            </div>
          </div>

          <div
            ref={previewBoxRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative mx-auto w-full cursor-grab touch-none select-none overflow-hidden rounded-xl border border-slate-300 shadow-inner active:cursor-grabbing ${
              adjustments.bgMode === "transparent" && !showBefore
                ? "bg-checkerboard"
                : ""
            }`}
            style={{ aspectRatio: aspectRatioCss }}
          >
            <canvas
              ref={previewCanvasRef}
              className="pointer-events-none h-full w-full object-contain"
            />

            {/* Biometric verification overlay */}
            {showOverlay && (
              <svg
                viewBox="0 0 100 128"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <rect
                  x="0"
                  y={spec.eyeLineMinRatio * 128}
                  width="100"
                  height={(spec.eyeLineMaxRatio - spec.eyeLineMinRatio) * 128}
                  fill={
                    isFramingAligned
                      ? "rgba(34, 197, 94, 0.14)"
                      : "rgba(245, 158, 11, 0.14)"
                  }
                />
                <line
                  x1="0"
                  y1={spec.targetEyeLineRatio * 128}
                  x2="100"
                  y2={spec.targetEyeLineRatio * 128}
                  stroke={overlayColor}
                  strokeWidth="0.7"
                  strokeDasharray="2 2"
                />
                <line
                  x1="50"
                  y1="4"
                  x2="50"
                  y2="124"
                  stroke={overlayColor}
                  strokeWidth="0.55"
                  strokeDasharray="2 2"
                />
                <ellipse
                  cx="50"
                  cy={
                    (spec.targetEyeLineRatio +
                      spec.targetFaceHeightRatio * 0.08) *
                    128
                  }
                  rx="27"
                  ry={(spec.targetFaceHeightRatio * 128) / 2}
                  fill="none"
                  stroke={overlayColor}
                  strokeWidth="0.95"
                  strokeDasharray={isFramingAligned ? "none" : "3 2"}
                />
              </svg>
            )}

            {/* Loading overlay during AI matting */}
            {bgLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/65 p-4 text-center text-white backdrop-blur-xs">
                <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
                <p className="mt-2 text-xs font-semibold">
                  {bgProgress?.message || "Hintergrund wird entfernt..."}
                </p>
                {bgProgress && (
                  <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-slate-700">
                    <div
                      className="h-full bg-blue-400 transition-all duration-300"
                      style={{ width: `${bgProgress.progress}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Direct Touch/Mouse Hint & Zoom Controls */}
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Ziehen = Verschieben • Rad/Pinch = Zoom</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setAdjustments((p) => ({
                    ...p,
                    zoom: Math.max(0.65, Number((p.zoom - 0.08).toFixed(2))),
                  }))
                }
                className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                title="Rauszoomen"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[38px] text-center font-semibold text-slate-700">
                {Math.round(adjustments.zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  setAdjustments((p) => ({
                    ...p,
                    zoom: Math.min(1.75, Number((p.zoom + 0.08).toFixed(2))),
                  }))
                }
                className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                title="Reinzoomen"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onRetake}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Neues Foto
            </button>

            <button
              type="button"
              onClick={() =>
                setAdjustments((prev) => ({
                  ...DEFAULT_ADJUSTMENTS,
                  bgMode: prev.bgMode,
                  customBgColor: prev.customBgColor,
                }))
              }
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Ausschnitt zurücksetzen
            </button>
          </div>
        </div>
      </div>

      {/* Right: Background Options, Biometric Report & Split CTAs */}
      <div className="flex flex-col gap-5 lg:col-span-7">
        {/* 1. Background Controls */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <Eraser className="h-4 w-4 text-blue-600" />
                Hintergrund wählen & anpassen
              </h3>
              <p className="text-xs text-slate-500">
                Standardmäßig biometrisches Hellgrau – oder frei wählbar.
              </p>
            </div>

            {usedEngine && (
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                KI:{" "}
                {usedEngine === "multiclass"
                  ? "Porträt-Präzision"
                  : "Schnell-Modus"}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => handleSelectBgMode("lightgray")}
              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                adjustments.bgMode === "lightgray"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full border border-slate-300 bg-[#F0F2F5]" />
                Hellgrau
              </span>
              <span className="mt-0.5 block font-normal text-slate-500">
                Biometrie-Standard
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectBgMode("white")}
              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                adjustments.bgMode === "white"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full border border-slate-300 bg-white" />
                Reinweiß
              </span>
              <span className="mt-0.5 block font-normal text-slate-500">
                Klassisch / US-Visum
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectBgMode("original")}
              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                adjustments.bgMode === "original"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              Original behalten
              <span className="mt-0.5 block font-normal text-slate-500">
                Unverändert
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectBgMode("transparent")}
              className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                adjustments.bgMode === "transparent"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span className="bg-checkerboard h-3 w-3 rounded-full border border-slate-300" />
                Transparent
              </span>
              <span className="mt-0.5 block font-normal text-slate-500">
                PNG ohne Hintergrund
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectBgMode("custom")}
              className={`col-span-2 flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition sm:col-span-2 ${
                adjustments.bgMode === "custom"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-3 w-3 rounded-full border border-slate-300"
                    style={{ backgroundColor: adjustments.customBgColor }}
                  />
                  Eigene Hintergrundfarbe wählen
                </span>
                <span className="mt-0.5 block font-normal text-slate-500">
                  Für Bewerbungen, Ausweise & individuelle Wünsche
                </span>
              </div>
              {adjustments.bgMode === "custom" && customPanelOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-blue-600" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
              )}
            </button>
          </div>

          {adjustments.bgMode === "custom" && customPanelOpen && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
              {CUSTOM_COLOR_PRESETS.map((p) => (
                <button
                  key={p.hex}
                  type="button"
                  onClick={() =>
                    setAdjustments((prev) => ({
                      ...prev,
                      customBgColor: p.hex,
                    }))
                  }
                  className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    adjustments.customBgColor === p.hex
                      ? "border-blue-600 bg-white shadow-xs"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-slate-300"
                    style={{ backgroundColor: p.hex }}
                  />
                  {p.label}
                </button>
              ))}
              <label className="ml-auto flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700">
                <span>Farbton:</span>
                <input
                  type="color"
                  value={adjustments.customBgColor}
                  onChange={(e) =>
                    setAdjustments((prev) => ({
                      ...prev,
                      customBgColor: e.target.value,
                    }))
                  }
                  className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={adjustments.autoEnhance}
                onChange={(e) =>
                  setAdjustments((p) => ({
                    ...p,
                    autoEnhance: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 accent-blue-600"
              />
              <span>Studio-Licht & Schärfe</span>
            </label>

            {adjustments.bgMode !== "original" && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={bgLoading}
                  onClick={() => {
                    setAiEngine("multiclass");
                    runBackgroundRemoval("multiclass");
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-medium ${
                    aiEngine === "multiclass"
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  <Sparkles className="mr-1 inline h-3 w-3" />
                  Präzision (Haare)
                </button>
                <button
                  type="button"
                  disabled={bgLoading}
                  onClick={() => {
                    setAiEngine("fast");
                    runBackgroundRemoval("fast");
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-medium ${
                    aiEngine === "fast"
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  Schnell
                </button>
              </div>
            )}
          </div>

          {bgError && (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {bgError}
            </p>
          )}
        </div>

        {/* 2. Compact 1-Line Biometric Summary (expandable on click so it never wastes space) */}
        {analysis && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setShowCheckDetails((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left text-xs"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={`h-4 w-4 shrink-0 ${
                    analysis.overallPass ? "text-emerald-600" : "text-amber-600"
                  }`}
                />
                <span className="font-bold text-slate-800">
                  Biometrie-Check ({analysis.checks.filter((c) => c.passed).length}/
                  {analysis.checks.length} OK)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    analysis.overallPass
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {analysis.overallPass ? "Pass-konform ✓" : "Hinweise"}
                </span>
              </div>
              <span className="flex items-center gap-1 font-medium text-slate-500">
                {showCheckDetails ? (
                  <>
                    Weniger <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Details <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </span>
            </button>

            {showCheckDetails && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
                {analysis.checks.map((c) => (
                  <span
                    key={c.id}
                    title={c.hint}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                      c.passed
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : c.status === "error"
                        ? "border-red-200 bg-red-50 text-red-800"
                        : "border-amber-200 bg-amber-50 text-amber-900"
                    }`}
                  >
                    {c.passed ? (
                      <Check className="h-3 w-3 stroke-[2.5]" />
                    ) : c.status === "error" ? (
                      <XCircle className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {c.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. Split Primary CTAs */}
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleProceed("digital")}
            disabled={bgLoading}
            className="flex items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-4 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
          >
            <Download className="h-5 w-5" />
            Digital herunterladen
          </button>

          {printOrderEnabled ? (
            <button
              type="button"
              onClick={() => handleProceed("print")}
              disabled={bgLoading}
              className="flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-4 text-sm font-bold text-white shadow-lg transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Printer className="h-5 w-5" />
              Gedruckt per Post bestellen
            </button>
          ) : (
            <button
              type="button"
              disabled
              aria-disabled="true"
              title="Druck- & Postversand ist derzeit noch nicht freigeschaltet"
              className="flex cursor-not-allowed flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 px-5 py-3 text-slate-400 select-none"
            >
              <span className="flex items-center gap-2 text-sm font-bold">
                <Printer className="h-4 w-4" />
                Gedruckt per Post
              </span>
              <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Demnächst verfügbar
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

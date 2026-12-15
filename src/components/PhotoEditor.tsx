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
  Loader2,
  Printer,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import type { BiometricAnalysisResult } from "@/lib/biometricAnalyzer";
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
  onRetake: () => void;
  onExportReady: (
    singleCanvas: HTMLCanvasElement,
    printSheetCanvas: HTMLCanvasElement,
    bgMode: BackgroundMode,
    initialTab: "digital" | "print"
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
  onRetake,
  onExportReady,
}: PhotoEditorProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const [adjustments, setAdjustments] = useState<EditorAdjustments>(() => ({
    ...DEFAULT_ADJUSTMENTS,
    bgMode: "original",
  }));
  const [alphaMaskCanvas, setAlphaMaskCanvas] =
    useState<HTMLCanvasElement | null>(null);
  const [aiEngine, setAiEngine] = useState<"modnet" | "mediapipe">("modnet");
  const [usedEngine, setUsedEngine] = useState<"modnet" | "mediapipe" | null>(
    null
  );
  const [bgLoading, setBgLoading] = useState(false);
  const [bgProgress, setBgProgress] = useState<BgRemovalProgress | null>(null);
  const [bgError, setBgError] = useState<string>("");
  const [showOverlay, setShowOverlay] = useState(true);
  const [showBefore, setShowBefore] = useState(false);
  const [showFineTune, setShowFineTune] = useState(false);
  const [customPanelOpen, setCustomPanelOpen] = useState(true);

  // Trigger AI background removal when needed
  const runBackgroundRemoval = useCallback(
    async (engine: "modnet" | "mediapipe") => {
      setBgLoading(true);
      setBgError("");
      try {
        const res = await generatePortraitAlphaMask(
          sourceImage,
          engine,
          (prog) => setBgProgress(prog)
        );
        setAlphaMaskCanvas(res.maskCanvas);
        setUsedEngine(res.engine);
      } catch (err: any) {
        console.error(err);
        setBgError(
          "Hintergrundentfernung konnte nicht ausgeführt werden. Bitte erneut versuchen oder Schnell-Modus wählen."
        );
      } finally {
        setBgLoading(false);
      }
    },
    [sourceImage]
  );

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
      const normDx = dx / Math.max(1, rect.width) / adjustments.zoom;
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

  // Re-render live preview canvas whenever adjustments, mask, or spec change
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target) return;

    const previewW = 420;
    const previewH = Math.round((spec.heightMm / spec.widthMm) * previewW);

    const rendered = renderPassportPhotoCanvas({
      sourceImage,
      alphaMaskCanvas: showBefore ? null : alphaMaskCanvas,
      spec,
      cropRect: analysis?.cropRect || null,
      adjustments: showBefore
        ? { ...DEFAULT_ADJUSTMENTS, bgMode: "original" }
        : adjustments,
      targetWidth: previewW,
      targetHeight: previewH,
    });

    target.width = previewW;
    target.height = previewH;
    const ctx = target.getContext("2d")!;
    ctx.clearRect(0, 0, previewW, previewH);
    ctx.drawImage(rendered, 0, 0);
  }, [sourceImage, alphaMaskCanvas, spec, analysis, adjustments, showBefore]);

  const handleProceed = (initialTab: "digital" | "print") => {
    const singleCanvas = renderPassportPhotoCanvas({
      sourceImage,
      alphaMaskCanvas,
      spec,
      cropRect: analysis?.cropRect || null,
      adjustments,
    });
    const printSheetCanvas = renderPrintSheetCanvas(singleCanvas, spec);
    onExportReady(singleCanvas, printSheetCanvas, adjustments.bgMode, initialTab);
  };

  const isFramingAligned =
    Math.abs(adjustments.offsetX) <= 0.08 &&
    Math.abs(adjustments.offsetY) <= 0.08 &&
    adjustments.zoom >= 0.85 &&
    adjustments.zoom <= 1.25;
  const overlayColor = isFramingAligned ? "#16a34a" : "#d97706";

  const aspectRatioCss = `${spec.widthMm} / ${spec.heightMm}`;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Live Photo Preview */}
      <div className="flex flex-col items-center lg:col-span-5">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Vorschau • {spec.widthMm} × {spec.heightMm} mm
            </span>
            <div className="flex items-center gap-1.5">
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
              adjustments.bgMode === "transparent" ? "bg-checkerboard" : ""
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
                {/* Eye line band */}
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
                {/* Center vertical axis */}
                <line
                  x1="50"
                  y1="4"
                  x2="50"
                  y2="124"
                  stroke={overlayColor}
                  strokeWidth="0.55"
                  strokeDasharray="2 2"
                />
                {/* Face oval guide */}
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

          {/* Quick Zoom & Touch/Mouse Hint */}
          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Ziehen = Verschieben • Mausrad/Pinch = Zoom</span>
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
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Right: Background Options, Fine-Tuning & Biometric Report */}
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
                Lasse dein Original oder stelle es lokal per Browser-KI frei.
              </p>
            </div>

            {usedEngine && (
              <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                KI:{" "}
                {usedEngine === "modnet"
                  ? "MODNet Porträt"
                  : "MediaPipe Schnell"}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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

          {adjustments.bgMode !== "original" && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="text-slate-500">
                KI-Modell für Freistellung:
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={bgLoading}
                  onClick={() => {
                    setAiEngine("modnet");
                    runBackgroundRemoval("modnet");
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-medium ${
                    aiEngine === "modnet"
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
                    setAiEngine("mediapipe");
                    runBackgroundRemoval("mediapipe");
                  }}
                  className={`rounded-lg border px-2.5 py-1 font-medium ${
                    aiEngine === "mediapipe"
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600"
                  }`}
                >
                  Schnell-Modus
                </button>
              </div>
            </div>
          )}

          {bgError && (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              {bgError}
            </p>
          )}
        </div>

        {/* 2. Fine-Tuning Accordion */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <button
            type="button"
            onClick={() => setShowFineTune((v) => !v)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Sliders className="h-4 w-4 text-slate-600" />
              Feinjustierung (Zoom, Position, Drehung, Helligkeit)
            </span>
            <span className="text-xs font-semibold text-blue-600">
              {showFineTune ? "Einklappen" : "Anpassen"}
            </span>
          </button>

          {showFineTune && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Zoom</span>
                  <span>{Math.round(adjustments.zoom * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.45}
                  step={0.01}
                  value={adjustments.zoom}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      zoom: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Drehung</span>
                  <span>{adjustments.rotationDeg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={-8}
                  max={8}
                  step={0.5}
                  value={adjustments.rotationDeg}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      rotationDeg: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Links / Rechts</span>
                  <span>{Math.round(adjustments.offsetX * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={-0.25}
                  max={0.25}
                  step={0.01}
                  value={adjustments.offsetX}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      offsetX: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Hoch / Runter</span>
                  <span>{Math.round(adjustments.offsetY * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={-0.25}
                  max={0.25}
                  step={0.01}
                  value={adjustments.offsetY}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      offsetY: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Helligkeit</span>
                  <span>{adjustments.brightness}</span>
                </div>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={1}
                  value={adjustments.brightness}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      brightness: parseInt(e.target.value, 10),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="text-xs text-slate-600">
                <div className="mb-1 flex justify-between font-medium">
                  <span>Kantenweichheit</span>
                  <span>{adjustments.edgeSoftness} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.5}
                  value={adjustments.edgeSoftness}
                  onChange={(e) =>
                    setAdjustments((p) => ({
                      ...p,
                      edgeSoftness: parseFloat(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </label>
            </div>
          )}
        </div>

        {/* 3. Biometric Compliance Summary */}
        {analysis && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                Biometrie-Prüfung ({spec.countryName})
              </h3>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  analysis.overallPass
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {analysis.overallPass
                  ? "Bereit & Pass-konform ✓"
                  : `Hinweise beachten (${analysis.score}%)`}
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {analysis.checks.map((c) => (
                <div
                  key={c.id}
                  title={c.hint}
                  className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
                    c.passed
                      ? "border-slate-200/80 bg-white text-slate-800"
                      : c.status === "error"
                      ? "border-red-200 bg-red-50/70 text-red-900"
                      : "border-amber-200 bg-amber-50/70 text-amber-900"
                  }`}
                >
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      c.passed
                        ? "bg-emerald-100 text-emerald-600"
                        : c.status === "error"
                        ? "bg-red-100 text-red-600"
                        : "bg-amber-100 text-amber-600"
                    }`}
                  >
                    {c.passed ? (
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    ) : c.status === "error" ? (
                      <XCircle className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold leading-tight">{c.label}</div>
                    {!c.passed && (
                      <div className="mt-0.5 text-[11px] opacity-85">
                        {c.hint}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Split Primary CTAs: Digital Download vs. Physical Print */}
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleProceed("digital")}
            disabled={bgLoading}
            className="flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-5 py-4 text-sm font-bold text-white shadow-lg transition hover:bg-slate-800 disabled:opacity-60"
          >
            <Download className="h-5 w-5" />
            Digital herunterladen
          </button>

          <button
            type="button"
            onClick={() => handleProceed("print")}
            disabled={bgLoading}
            className="flex items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-4 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
          >
            <Printer className="h-5 w-5" />
            Gedruckt per Post bestellen
          </button>
        </div>
      </div>
    </div>
  );
}

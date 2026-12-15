"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Sliders,
  Sparkles,
  XCircle,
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
    bgMode: BackgroundMode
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
  const [showFineTune, setShowFineTune] = useState(false);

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
    setAdjustments((prev) => ({ ...prev, bgMode: mode }));
    if (mode !== "original" && !alphaMaskCanvas && !bgLoading) {
      await runBackgroundRemoval(aiEngine);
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
      alphaMaskCanvas,
      spec,
      cropRect: analysis?.cropRect || null,
      adjustments,
      targetWidth: previewW,
      targetHeight: previewH,
    });

    target.width = previewW;
    target.height = previewH;
    const ctx = target.getContext("2d")!;
    ctx.clearRect(0, 0, previewW, previewH);
    ctx.drawImage(rendered, 0, 0);
  }, [sourceImage, alphaMaskCanvas, spec, analysis, adjustments]);

  const handleProceed = () => {
    const singleCanvas = renderPassportPhotoCanvas({
      sourceImage,
      alphaMaskCanvas,
      spec,
      cropRect: analysis?.cropRect || null,
      adjustments,
    });
    const printSheetCanvas = renderPrintSheetCanvas(singleCanvas, spec);
    onExportReady(singleCanvas, printSheetCanvas, adjustments.bgMode);
  };

  const aspectRatioCss = `${spec.widthMm} / ${spec.heightMm}`;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left: Live Photo Preview */}
      <div className="flex flex-col items-center lg:col-span-5">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Vorschau • {spec.widthMm} × {spec.heightMm} mm
            </span>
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

          <div
            className={`relative mx-auto w-full overflow-hidden rounded-xl border border-slate-300 shadow-inner ${
              adjustments.bgMode === "transparent" ? "bg-checkerboard" : ""
            }`}
            style={{ aspectRatio: aspectRatioCss }}
          >
            <canvas
              ref={previewCanvasRef}
              className="h-full w-full object-contain"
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
                  fill="rgba(34, 197, 94, 0.12)"
                />
                <line
                  x1="0"
                  y1={spec.targetEyeLineRatio * 128}
                  x2="100"
                  y2={spec.targetEyeLineRatio * 128}
                  stroke="#16a34a"
                  strokeWidth="0.6"
                  strokeDasharray="2 2"
                />
                {/* Center vertical axis */}
                <line
                  x1="50"
                  y1="4"
                  x2="50"
                  y2="124"
                  stroke="#16a34a"
                  strokeWidth="0.5"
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
                  stroke="#16a34a"
                  strokeWidth="0.8"
                  strokeDasharray="3 2"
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

          <div className="mt-3 flex items-center justify-between gap-2">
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
              className={`col-span-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition sm:col-span-2 ${
                adjustments.bgMode === "custom"
                  ? "border-blue-600 bg-blue-50 text-blue-800 ring-1 ring-blue-600"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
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
            </button>
          </div>

          {adjustments.bgMode === "custom" && (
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
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Biometrie-Prüfbericht ({spec.countryName})
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  analysis.overallPass
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {analysis.overallPass
                  ? "Pass-konform ✓"
                  : `Hinweise beachten (${analysis.score}%)`}
              </span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {analysis.checks.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
                    c.passed
                      ? "border-emerald-100 bg-emerald-50/70 text-emerald-900"
                      : c.status === "error"
                      ? "border-red-100 bg-red-50/70 text-red-900"
                      : "border-amber-100 bg-amber-50/70 text-amber-900"
                  }`}
                >
                  {c.passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : c.status === "error" ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <div className="font-semibold">{c.label}</div>
                    <div className="text-[11px] opacity-85">{c.hint}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Primary CTA: Export / Print Order */}
        <button
          type="button"
          onClick={handleProceed}
          disabled={bgLoading}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-6 py-4 text-base font-bold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
        >
          <Download className="h-5 w-5" />
          Weiter zu Download oder Druck-Versand
        </button>
      </div>
    </div>
  );
}

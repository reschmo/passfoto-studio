"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileCheck2,
  HelpCircle,
  Info,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  BIOMETRIC_SPECS,
  COUNTRIES,
  CountryCode,
  getSpecsByCountry,
} from "@/lib/biometricSpecs";
import {
  BiometricAnalysisResult,
  CropRect,
} from "@/lib/biometricAnalyzer";
import type { BackgroundMode } from "@/lib/photoExport";
import CameraCapture from "@/components/CameraCapture";
import PhotoEditor from "@/components/PhotoEditor";
import PhotoProcessingScreen, {
  ProcessedPhotoBundle,
} from "@/components/PhotoProcessingScreen";
import DemoModal from "@/components/DemoModal";
import ExportAndOrderModal from "@/components/ExportAndOrderModal";

type StudioStep = "select" | "capture" | "verify" | "edit";
type CaptureMode = "camera" | "upload";

export default function HomePage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const homeFileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeHomeCamRef = useRef<HTMLInputElement | null>(null);

  const [selectedCountry, setSelectedCountry] = useState<CountryCode>("DE");
  const [selectedSpecId, setSelectedSpecId] =
    useState<string>("de-fuehrerschein");
  const [step, setStep] = useState<StudioStep>("select");
  const [captureMode, setCaptureMode] = useState<CaptureMode>("camera");

  // Always jump cleanly to top when changing studio step (especially important on mobile)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);

  const [rawSourceImage, setRawSourceImage] = useState<
    HTMLImageElement | HTMLCanvasElement | null
  >(null);
  const [sourceImage, setSourceImage] = useState<
    HTMLImageElement | HTMLCanvasElement | null
  >(null);
  const [analysis, setAnalysis] = useState<BiometricAnalysisResult | null>(
    null
  );
  const [precomputedMask, setPrecomputedMask] =
    useState<HTMLCanvasElement | null>(null);
  const [precomputedCrop, setPrecomputedCrop] = useState<CropRect | null>(null);
  const [straightenedDeg, setStraightenedDeg] = useState<number>(0);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  const [uploadChecking, setUploadChecking] = useState(false);
  const [uploadError, setUploadError] = useState<string>("");

  const [demoOpen, setDemoOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportInitialTab, setExportInitialTab] = useState<"digital" | "print">(
    "digital"
  );
  const [exportSingleCanvas, setExportSingleCanvas] =
    useState<HTMLCanvasElement | null>(null);
  const [exportSheetCanvas, setExportSheetCanvas] =
    useState<HTMLCanvasElement | null>(null);
  const [exportBgMode, setExportBgMode] =
    useState<BackgroundMode>("original");

  const countrySpecs = getSpecsByCountry(selectedCountry);
  const activeSpec =
    BIOMETRIC_SPECS.find((s) => s.id === selectedSpecId) || countrySpecs[0];

  const handleSelectCountry = (code: CountryCode) => {
    setSelectedCountry(code);
    const first = getSpecsByCountry(code)[0];
    if (first) setSelectedSpecId(first.id);
  };

  const handleCameraCapture = useCallback((capturedCanvas: HTMLCanvasElement) => {
    setRawSourceImage(capturedCanvas);
    setStep("verify");
  }, []);

  const handleProcessingReady = useCallback((bundle: ProcessedPhotoBundle) => {
    setSourceImage(bundle.workingImage);
    setAnalysis(bundle.analysis);
    setPrecomputedMask(bundle.alphaMaskCanvas);
    setPrecomputedCrop(bundle.refinedCropRect);
    setStraightenedDeg(bundle.straightenedByDeg);
    setStep("edit");
  }, []);

  const handleFileUpload = async (file: File) => {
    setUploadError("");
    setUploadChecking(true);

    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Bildformat wird nicht unterstützt."));
        };
        el.src = url;
      });

      setRawSourceImage(img);
      setStep("verify");
    } catch (err: any) {
      setUploadError(err?.message || "Foto konnte nicht geladen werden.");
    } finally {
      setUploadChecking(false);
    }
  };

  const [demoLoading, setDemoLoading] = useState(false);

  const handleUseDemo = async () => {
    setDemoLoading(true);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Demo-Foto konnte nicht geladen werden."));
        el.src = "/demo-portrait.jpg";
      });

      setRawSourceImage(img);
      setStep("verify");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-100">
      {/* Top Navbar (non-sticky so mobile screens keep maximum vertical space) */}
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setStep("select")}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                Passfoto-Studio
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                DE • AT • CH Biometrie-Generator
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              100 % Lokal im Browser
            </span>
            <button
              type="button"
              onClick={() => setDemoOpen(true)}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <HelpCircle className="h-4 w-4 text-blue-600" />
              <span>Demo & Anleitung</span>
            </button>
          </div>
        </div>
      </header>

      {/* Progress Stepper */}
      <div className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold sm:gap-3">
          {[
            { id: "select", num: 1, label: "Land & Dokument" },
            { id: "capture", num: 2, label: "Foto / Upload" },
            { id: "verify", num: 3, label: "Fotoprüfung" },
            { id: "edit", num: 4, label: "Hintergrund & Export" },
          ].map((s, idx) => {
            const order = ["select", "capture", "verify", "edit"];
            const currentIdx = order.indexOf(step);
            const isCurrent = step === s.id;
            const isDone = idx < currentIdx;
            const isDisabled =
              (s.id === "verify" && !rawSourceImage) ||
              (s.id === "edit" && !sourceImage);
            return (
              <React.Fragment key={s.id}>
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    if (s.id === "select") setStep("select");
                    if (s.id === "capture") setStep("capture");
                    if (s.id === "verify" && rawSourceImage) setStep("verify");
                    if (s.id === "edit" && sourceImage) setStep("edit");
                  }}
                  className={`flex items-center gap-2 rounded-full px-3 py-1.5 transition ${
                    isCurrent
                      ? "bg-blue-600 text-white shadow-sm"
                      : isDone
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-200/70 text-slate-500"
                  }`}
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px] font-bold">
                    {isDone ? "✓" : s.num}
                  </span>
                  <span>{s.label}</span>
                </button>
                {idx < 3 && (
                  <div className="hidden h-px w-6 bg-slate-300 sm:block" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* Main Workspace */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {/* STEP 1: COUNTRY & DOCUMENT SELECTION */}
        {step === "select" && (
          <div className="space-y-6">
            <div className="text-center">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Biometrische Passbilder sofort online erstellen
              </h1>
              <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-600">
                Mit Live-Kamera-Führung auf Handy & PC, automatischer
                Hintergrundentfernung und exakten Maßen für Deutschland,
                Österreich und die Schweiz.
              </p>
            </div>

            {/* Country Selector */}
            <div className="mx-auto flex max-w-md justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
              {COUNTRIES.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => handleSelectCountry(c.code)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
                    selectedCountry === c.code
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span className="text-base">{c.flag}</span>
                  <span>{c.name}</span>
                </button>
              ))}
            </div>

            {/* Document Cards */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {countrySpecs.map((spec) => {
                const isSelected = activeSpec.id === spec.id;
                return (
                  <button
                    key={spec.id}
                    type="button"
                    onClick={() => setSelectedSpecId(spec.id)}
                    className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-600/20"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs"
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {spec.documentName}
                        </span>
                        <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                          {spec.widthMm} × {spec.heightMm} mm
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {spec.subtitle}
                      </p>
                    </div>

                    {spec.legalNotice?.level === "warning" && (
                      <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-amber-100/80 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                        E-Passfoto-Pflicht (DE Mai 2025) beachten
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Spec Details & Legal Notice */}
            <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-7">
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <FileCheck2 className="h-5 w-5 text-blue-600" />
                  Anforderungen: {activeSpec.countryFlag}{" "}
                  {activeSpec.documentName}
                </h2>
                <ul className="space-y-1.5">
                  {activeSpec.rulesSummary.map((rule, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-xs text-slate-700"
                    >
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>

                {activeSpec.legalNotice && (
                  <div
                    className={`mt-3 rounded-xl border p-3 text-xs ${
                      activeSpec.legalNotice.level === "warning"
                        ? "border-amber-200 bg-amber-50 text-amber-950"
                        : "border-blue-200 bg-blue-50 text-blue-950"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      {activeSpec.legalNotice.level === "warning" ? (
                        <AlertTriangle className="h-4 w-4 text-amber-600" />
                      ) : (
                        <Info className="h-4 w-4 text-blue-600" />
                      )}
                      {activeSpec.legalNotice.title}
                    </div>
                    <p className="mt-1 leading-relaxed opacity-90">
                      {activeSpec.legalNotice.message}
                    </p>
                  </div>
                )}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFileUpload(f);
                }}
                className={`flex flex-col justify-center gap-2.5 rounded-2xl border-2 border-dashed p-4 transition lg:col-span-5 ${
                  isDraggingOver
                    ? "border-blue-500 bg-blue-50/70"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <input
                  ref={homeFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />
                <input
                  ref={nativeHomeCamRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />

                <p className="hidden text-center text-xs font-medium text-slate-500 sm:block">
                  Foto hierher ziehen oder Option wählen:
                </p>

                <button
                  type="button"
                  onClick={() => {
                    setCaptureMode("camera");
                    setStep("capture");
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 px-5 py-3.5 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700"
                >
                  <Camera className="h-5 w-5" />
                  Foto mit Kamera machen
                </button>

                <button
                  type="button"
                  onClick={() => nativeHomeCamRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 sm:hidden"
                >
                  <Smartphone className="h-4 w-4" />
                  Original Handy-Kamera (Max. 12MP+ Schärfe)
                </button>

                <button
                  type="button"
                  onClick={() => homeFileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-900 shadow-2xs transition hover:bg-slate-50"
                >
                  <Upload className="h-4 w-4" />
                  Foto direkt hochladen
                </button>

                <button
                  type="button"
                  disabled={demoLoading}
                  onClick={handleUseDemo}
                  className="flex w-full items-center justify-center gap-1.5 rounded-full bg-slate-200/70 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60"
                >
                  {demoLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  )}
                  {demoLoading
                    ? "Demo-Foto wird geladen..."
                    : "Ohne Kamera testen (Demo-Foto)"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: CAMERA OR UPLOAD */}
        {step === "capture" && (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {activeSpec.countryFlag} {activeSpec.documentName} (
                  {activeSpec.widthMm} × {activeSpec.heightMm} mm)
                </h2>
                <p className="text-xs text-slate-500">
                  Wähle zwischen Live-Kamera-Assistent oder Datei-Upload.
                </p>
              </div>

              <div className="flex rounded-xl border border-slate-200 bg-white p-1">
                <button
                  type="button"
                  onClick={() => setCaptureMode("camera")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    captureMode === "camera"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  Kamera
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureMode("upload")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    captureMode === "upload"
                      ? "bg-blue-600 text-white"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Foto hochladen
                </button>
              </div>
            </div>

            {captureMode === "camera" ? (
              <CameraCapture
                spec={activeSpec}
                onCapture={handleCameraCapture}
                onNativePhotoFile={handleFileUpload}
                onCancel={() => setCaptureMode("upload")}
              />
            ) : (
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-8 text-center shadow-sm">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f);
                  }}
                />

                {uploadChecking ? (
                  <div className="flex flex-col items-center gap-3 py-8">
                    <Loader2 className="h-10 w-10 animate-spin text-blue-600" />
                    <p className="text-sm font-semibold text-slate-800">
                      Foto wird auf Pass-Konformität geprüft...
                    </p>
                    <p className="text-xs text-slate-500">
                      Gesicht, Kopfhaltung, Auflösung und Biometrie werden
                      lokal analysiert.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 py-4">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                      <Upload className="h-7 w-7" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Foto vom Handy oder Computer auswählen
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Wir prüfen automatisch, ob das Bild für dein Passfoto
                        geeignet ist, und schneiden es exakt zu.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700"
                    >
                      Bilddatei auswählen (JPG, PNG, WEBP)
                    </button>
                    {uploadError && (
                      <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
                        {uploadError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* STEP 3: GREEN BIOMETRIC LASER SCAN, AUTO-STRAIGHTEN & AUTO-CUTOUT */}
        {step === "verify" && rawSourceImage && (
          <PhotoProcessingScreen
            rawSourceImage={rawSourceImage}
            spec={activeSpec}
            onReady={handleProcessingReady}
            onRetake={() => setStep("capture")}
          />
        )}

        {/* STEP 4: BACKGROUND EDITOR & EXPORT */}
        {step === "edit" && sourceImage && (
          <PhotoEditor
            sourceImage={sourceImage}
            spec={activeSpec}
            analysis={analysis}
            initialMaskCanvas={precomputedMask}
            initialCropRect={precomputedCrop}
            straightenedByDeg={straightenedDeg}
            onRetake={() => setStep("capture")}
            onExportReady={(single, sheet, bgMode, initialTab) => {
              setExportSingleCanvas(single);
              setExportSheetCanvas(sheet);
              setExportBgMode(bgMode);
              setExportInitialTab(initialTab);
              setExportOpen(true);
            }}
          />
        )}
      </main>

      {/* Modals */}
      <DemoModal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        onUseDemoPhoto={handleUseDemo}
      />

      <ExportAndOrderModal
        open={exportOpen}
        mode={exportInitialTab}
        onClose={() => setExportOpen(false)}
        spec={activeSpec}
        singleCanvas={exportSingleCanvas}
        printSheetCanvas={exportSheetCanvas}
        bgMode={exportBgMode}
      />
    </div>
  );
}
